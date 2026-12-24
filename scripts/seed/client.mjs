// Admin GraphQL over two transports with one contract: request(query, variables) -> data.
// Secrets travel only in the request and are kept out of every error.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STORE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const MAX_DELAY_MS = 10_000;
const MAX_RETRIES = 5;
const CLI = fileURLToPath(new URL('../../node_modules/@shopify/cli/bin/run.js', import.meta.url));

/** What the seed needs to be allowed to do, by either transport. */
export const SEED_SCOPES = [
  'read_products', 'write_products', 'write_inventory', 'read_locations',
  'read_metaobject_definitions', 'write_metaobject_definitions', 'read_metaobjects', 'write_metaobjects',
  'read_online_store_navigation', 'write_online_store_navigation', 'read_publications', 'write_publications',
];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const backoff = (attempt, retryAfter) => Math.min(retryAfter || 1000 * 2 ** attempt, MAX_DELAY_MS);
const isThrottled = (errors) => errors.some((error) => error.extensions?.code === 'THROTTLED');
const messages = (errors) => errors.map((error) => error.message).join('; ');

export class AdminApiError extends Error {
  constructor(message, { status, errors = [], userErrors = [] } = {}) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.errors = errors;
    this.userErrors = userErrors;
  }
}

function assertStore(store) {
  if (!STORE.test(store ?? '')) throw new Error('The store must be a domain like your-store.myshopify.com');
}

function assertApiVersion(apiVersion) {
  if (!/^\d{4}-\d{2}$/.test(apiVersion)) throw new Error('The API version must look like 2026-10');
}

/** Returns data, or throws when a mutation reports userErrors. */
function checkUserErrors(data, { status, redact = (text) => text } = {}) {
  const userErrors = Object.values(data).flatMap((payload) => payload?.userErrors ?? []);
  if (userErrors.length) {
    const message = userErrors.map(({ field, message: text }) => (field?.length ? `${field.join('.')}: ${text}` : text)).join('; ');
    throw new AdminApiError(redact(message), { status, userErrors });
  }
  return data;
}

/**
 * Client credentials grant, for apps made in the Dev Dashboard: the token lasts 24 hours,
 * so a scheduled job asks for a new one on every run.
 */
export async function fetchAccessToken({ store, clientId, clientSecret, fetch = globalThis.fetch }) {
  assertStore(store);
  const response = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  const body = response.ok ? await response.json().catch(() => null) : null;
  if (!body?.access_token) {
    throw new AdminApiError(`The access token request failed with HTTP ${response.status}`, { status: response.status });
  }
  return body.access_token;
}

export function createAdminClient({
  store,
  token,
  apiVersion,
  fetch = globalThis.fetch,
  sleep = wait,
  maxRetries = MAX_RETRIES,
}) {
  assertStore(store);
  if (!token) throw new Error('An Admin API access token is required');
  // A badly pasted value (a line break, a space) would be quoted back by fetch's own header error.
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('The Admin API access token contains whitespace or control characters');
  assertApiVersion(apiVersion);
  const url = `https://${store}/admin/api/${apiVersion}/graphql.json`;
  const redact = (text) => String(text).replaceAll(token, '[redacted]');

  async function request(query, variables = {}) {
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      });
      // The response body of a failed request is not quoted: it is not ours to vouch for.
      const body = response.ok ? await response.json().catch(() => null) : null;
      const errors = body?.errors ?? [];
      const throttled = response.status === 429 || isThrottled(errors);

      if (throttled && attempt < maxRetries) {
        const retryAfter = Number(response.headers.get('Retry-After')) * 1000;
        await sleep(backoff(attempt, retryAfter));
        continue;
      }
      if (errors.length) {
        throw new AdminApiError(redact(messages(errors)), { status: response.status, errors: JSON.parse(redact(JSON.stringify(errors))) });
      }
      if (!response.ok || !body?.data) {
        throw new AdminApiError(`The Admin API answered HTTP ${response.status}`, { status: response.status });
      }
      return checkUserErrors(body.data, { status: response.status, redact });
    }
  }

  return { request };
}

// ---------------------------------------------------------------- Shopify CLI

/** Runs the project's own Shopify CLI: no shell, so nothing is interpreted on the way. */
function runCli({ args, env }) {
  return new Promise((resolve, reject) => {
    const options = { env, maxBuffer: 64 * 1024 * 1024, timeout: 5 * 60_000 };
    execFile(process.execPath, [CLI, ...args], options, (error, stdout, stderr) => {
      // A numeric code is the CLI's own exit status; anything else means it did not finish.
      if (error && typeof error.code !== 'number') reject(error);
      else resolve({ code: error?.code ?? 0, stdout, stderr });
    });
  });
}

/** The CLI's JSON, without anything it may print before or after it. */
function parseOutput(stdout) {
  const start = stdout.search(/^\{/m);
  const end = stdout.lastIndexOf('\n}');
  for (const text of [stdout, stdout.slice(start, end + 2), stdout.slice(start)]) {
    try {
      return JSON.parse(text);
    } catch {
      // try the next cut
    }
  }
  return null;
}

/** The CLI reads SHOPIFY_FLAG_* as flags, so none is inherited: one could permit mutations. */
function cliEnv() {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('SHOPIFY_FLAG_'));
  return { ...Object.fromEntries(inherited), SHOPIFY_CLI_NO_ANALYTICS: '1', SHOPIFY_FLAG_NO_INPUT: '1' };
}

/**
 * Sends operations through `shopify store execute`, which signs them with the authorisation
 * that `shopify store auth` keeps in the CLI's own storage. No token passes through here.
 */
export function createCliClient({ store, apiVersion, run = runCli, sleep = wait, maxRetries = MAX_RETRIES }) {
  assertStore(store);
  assertApiVersion(apiVersion);
  const authorise = `npx shopify store auth --store ${store} --scopes ${SEED_SCOPES.join(',')}`;
  const failure = (message, details) => new AdminApiError(`${message}\nTo authorise the Shopify CLI for this store, run:\n  ${authorise}`, details);

  async function execute(query, variables) {
    const directory = await mkdtemp(path.join(tmpdir(), 'seed-'));
    try {
      const queryFile = path.join(directory, 'operation.graphql');
      const variableFile = path.join(directory, 'variables.json');
      await writeFile(queryFile, query);
      await writeFile(variableFile, JSON.stringify(variables));
      const args = ['store', 'execute', '--json', '--store', store, '--version', apiVersion, '--query-file', queryFile, '--variable-file', variableFile];
      if (/^\s*mutation\b/.test(query)) args.push('--allow-mutations');
      return await run({ args, env: cliEnv() });
    } catch (error) {
      throw failure(`The Shopify CLI could not be run: ${error.message}`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  async function request(query, variables = {}) {
    for (let attempt = 0; ; attempt += 1) {
      const { code, stdout } = await execute(query, variables);
      const output = parseOutput(stdout);
      if (code === 0 && output?.data) return checkUserErrors(output.data);

      const errors = output?.error?.details?.errors;
      if (Array.isArray(errors) && errors.length) {
        if (isThrottled(errors) && attempt < maxRetries) {
          await sleep(backoff(attempt));
          continue;
        }
        const denied = errors.some((error) => error.extensions?.code === 'ACCESS_DENIED');
        if (denied) throw failure(messages(errors), { errors });
        throw new AdminApiError(messages(errors), { errors });
      }
      const said = [output?.error?.message, output?.error?.tryMessage].filter(Boolean).join(' ');
      throw failure(said || `shopify store execute exited with ${code} and printed no usable JSON`);
    }
  }

  return { request };
}
