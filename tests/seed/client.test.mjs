import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AdminApiError, createAdminClient, fetchAccessToken } from '../../scripts/seed/client.mjs';

const TOKEN = 'fake-token-for-tests';
const STORE = 'demo-store.myshopify.com';

const reply = (body, { status = 200, headers = {} } = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

function setup(...replies) {
  const calls = [];
  const waits = [];
  const client = createAdminClient({
    store: STORE,
    token: TOKEN,
    apiVersion: '2026-10',
    sleep: async (ms) => waits.push(ms),
    fetch: async (url, init) => {
      calls.push({ url, init });
      return (replies.length > 1 ? replies.shift() : replies[0]).clone();
    },
  });
  return { client, calls, waits };
}

const throttled = { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] };

test('posts to the versioned endpoint with the token only in its header', async () => {
  const { client, calls } = setup(reply({ data: { shop: { id: '1' } } }));
  assert.deepEqual(await client.request('query { shop { id } }', { a: 1 }), { shop: { id: '1' } });
  const [{ url, init }] = calls;
  assert.equal(url, 'https://demo-store.myshopify.com/admin/api/2026-10/graphql.json');
  assert.equal(init.headers['X-Shopify-Access-Token'], TOKEN);
  assert.equal(init.redirect, 'error');
  assert.deepEqual(JSON.parse(init.body), { query: 'query { shop { id } }', variables: { a: 1 } });
  assert.ok(!url.includes(TOKEN) && !init.body.includes(TOKEN));
});

test('refuses anything but a myshopify.com domain', () => {
  for (const store of ['example.com', 'https://x.myshopify.com', 'x.myshopify.com.evil.test', 'x.myshopify.com/path', '']) {
    assert.throws(() => createAdminClient({ store, token: TOKEN, apiVersion: '2026-10' }), /myshopify\.com/);
  }
});

test('an HTTP error carries the status and never the token', async () => {
  const { client } = setup(reply(`Invalid token ${TOKEN}`, { status: 401 }));
  await assert.rejects(client.request('query { shop { id } }'), (error) => {
    assert.ok(error instanceof AdminApiError);
    assert.equal(error.status, 401);
    assert.ok(!`${error.message}${error.stack}${JSON.stringify(error)}`.includes(TOKEN));
    return true;
  });
});

test('GraphQL errors are thrown, with the token redacted', async () => {
  const { client } = setup(reply({ errors: [{ message: `Bad field for ${TOKEN}` }] }));
  await assert.rejects(client.request('x'), { name: 'AdminApiError', message: 'Bad field for [redacted]' });
});

test('userErrors are thrown with their field paths', async () => {
  const { client } = setup(reply({ data: { productSet: { userErrors: [{ field: ['input', 'title'], message: 'is blank' }] } } }));
  await assert.rejects(client.request('x'), (error) => {
    assert.equal(error.message, 'input.title: is blank');
    assert.deepEqual(error.userErrors, [{ field: ['input', 'title'], message: 'is blank' }]);
    return true;
  });
});

test('throttled requests are retried with growing delays', async () => {
  const { client, calls, waits } = setup(reply(throttled), reply('', { status: 429, headers: { 'Retry-After': '3' } }), reply(throttled), reply({ data: { ok: true } }));
  assert.deepEqual(await client.request('x'), { ok: true });
  assert.equal(calls.length, 4);
  assert.deepEqual(waits, [1000, 3000, 4000]);
});

test('retries stop after a cap and the delay is capped', async () => {
  const { client, calls, waits } = setup(reply(throttled));
  await assert.rejects(client.request('x'), /Throttled/);
  assert.equal(calls.length, 6);
  assert.ok(Math.max(...waits) <= 10_000);
});

test('other failures are not retried', async () => {
  const { client, calls } = setup(reply('oops', { status: 500 }));
  await assert.rejects(client.request('x'), /HTTP 500/);
  assert.equal(calls.length, 1);
});

test('client credentials are exchanged for a token', async () => {
  let call;
  const token = await fetchAccessToken({
    store: STORE,
    clientId: 'id',
    clientSecret: 'fake-secret',
    fetch: async (url, init) => {
      call = { url, init };
      return reply({ access_token: 'short-lived', expires_in: 86399 });
    },
  });
  assert.equal(token, 'short-lived');
  assert.equal(call.url, 'https://demo-store.myshopify.com/admin/oauth/access_token');
  assert.equal(call.init.body.toString(), 'grant_type=client_credentials&client_id=id&client_secret=fake-secret');
});

test('a refused exchange does not echo the secret', async () => {
  await assert.rejects(
    fetchAccessToken({ store: STORE, clientId: 'id', clientSecret: 'fake-secret', fetch: async () => reply('bad fake-secret', { status: 400 }) }),
    (error) => error.status === 400 && !error.message.includes('fake-secret'),
  );
});

test('a malformed token is refused without being quoted', () => {
  for (const token of ['two\nlines', 'has space', 'tab\tbed']) {
    assert.throws(
      () => createAdminClient({ store: 'x.myshopify.com', token, apiVersion: '2026-10' }),
      (error) => /access token/.test(error.message) && !error.message.includes(token),
    );
  }
});
