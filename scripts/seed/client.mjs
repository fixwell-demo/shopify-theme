// Minimal Admin GraphQL client. Secrets travel only in the request and are kept out of every error.

const STORE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const MAX_DELAY_MS = 10_000;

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
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxRetries = 5,
}) {
  assertStore(store);
  if (!token) throw new Error('An Admin API access token is required');
  // A badly pasted value (a line break, a space) would be quoted back by fetch's own header error.
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('The Admin API access token contains whitespace or control characters');
  if (!/^\d{4}-\d{2}$/.test(apiVersion)) throw new Error('The API version must look like 2026-10');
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
      const throttled = response.status === 429 || errors.some((error) => error.extensions?.code === 'THROTTLED');

      if (throttled && attempt < maxRetries) {
        const retryAfter = Number(response.headers.get('Retry-After')) * 1000;
        await sleep(Math.min(retryAfter || 1000 * 2 ** attempt, MAX_DELAY_MS));
        continue;
      }
      if (errors.length) {
        throw new AdminApiError(redact(errors.map((error) => error.message).join('; ')), { status: response.status, errors: JSON.parse(redact(JSON.stringify(errors))) });
      }
      if (!response.ok || !body?.data) {
        throw new AdminApiError(`The Admin API answered HTTP ${response.status}`, { status: response.status });
      }
      const userErrors = Object.values(body.data).flatMap((payload) => payload?.userErrors ?? []);
      if (userErrors.length) {
        const message = userErrors.map(({ field, message: text }) => (field?.length ? `${field.join('.')}: ${text}` : text)).join('; ');
        throw new AdminApiError(redact(message), { status: response.status, userErrors });
      }
      return body.data;
    }
  }

  return { request };
}
