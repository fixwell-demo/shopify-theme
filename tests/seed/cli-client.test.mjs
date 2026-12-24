import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AdminApiError, createCliClient, SEED_SCOPES } from '../../scripts/seed/client.mjs';
import { main, runSeed } from '../../scripts/seed/seed.mjs';
import { fakeStore } from './fake-store.mjs';
import { sampleCatalog } from './fixtures.mjs';

const STORE = 'demo-store.myshopify.com';

const flag = (args, name) => args[args.indexOf(name) + 1];
const ok = (data) => ({ code: 0, stdout: JSON.stringify({ data, extensions: {} }, null, 2), stderr: '{"type":"progress"}\n' });
const failed = (error, code = 1) => ({ code, stdout: JSON.stringify({ error: { type: 'abort', ...error } }), stderr: '' });
const graphqlFailure = (errors) => failed({ message: 'GraphQL operation failed.', details: { errors } });

/** Records what reached the CLI, reading the temp files while they still exist. */
function setup(...replies) {
  const calls = [];
  const waits = [];
  const run = async ({ args, env }) => {
    const files = [flag(args, '--query-file'), flag(args, '--variable-file')];
    calls.push({ args, env, files, query: readFileSync(files[0], 'utf8'), variables: JSON.parse(readFileSync(files[1], 'utf8')) });
    const next = replies.length > 1 ? replies.shift() : replies[0];
    if (next instanceof Error) throw next;
    return next;
  };
  const client = createCliClient({ store: STORE, apiVersion: '2026-10', run, sleep: async (ms) => waits.push(ms) });
  return { client, calls, waits };
}

const assertRemoved = (calls) => {
  for (const { files } of calls) for (const file of files) assert.ok(!existsSync(path.dirname(file)), `${file} was left behind`);
};

test('a query goes to the CLI through files, without permission to mutate', async () => {
  const { client, calls } = setup(ok({ shop: { name: 'Demo' } }));
  const variables = { text: `it's "quoted"\n$HOME`, list: [1, null] };
  assert.deepEqual(await client.request('query Q { shop { name } }', variables), { shop: { name: 'Demo' } });
  const [call] = calls;
  assert.deepEqual(call.args.slice(0, 2), ['store', 'execute']);
  assert.equal(flag(call.args, '--store'), STORE);
  assert.equal(flag(call.args, '--version'), '2026-10');
  assert.ok(call.args.includes('--json'));
  assert.ok(!call.args.includes('--allow-mutations'));
  assert.equal(call.query, 'query Q { shop { name } }');
  assert.deepEqual(call.variables, variables);
  assert.equal(call.env.SHOPIFY_CLI_NO_ANALYTICS, '1');
  assert.equal(call.env.SHOPIFY_FLAG_NO_INPUT, '1');
  assertRemoved(calls);
});

test('only a mutation is allowed to mutate, whatever the environment says', async () => {
  process.env.SHOPIFY_FLAG_ALLOW_MUTATIONS = '1';
  try {
    const { client, calls } = setup(ok({ x: {} }));
    await client.request('mutation M { x { id } }');
    assert.ok(calls[0].args.includes('--allow-mutations'));
    assert.equal(calls[0].env.SHOPIFY_FLAG_ALLOW_MUTATIONS, undefined);
  } finally {
    delete process.env.SHOPIFY_FLAG_ALLOW_MUTATIONS;
  }
});

test('noise printed around the JSON is ignored', async () => {
  const reply = ok({ a: 1 });
  const { client } = setup({ ...reply, stdout: `A new version {of the CLI} is available\n${reply.stdout}\nDone.\n` });
  assert.deepEqual(await client.request('query { a }'), { a: 1 });
});

test('GraphQL errors are thrown as from the direct client', async () => {
  const errors = [{ message: "Field 'nope' doesn't exist on type 'Shop'", extensions: { code: 'undefinedField' } }];
  const { client, calls } = setup(graphqlFailure(errors));
  await assert.rejects(client.request('query { shop { nope } }'), (error) => {
    assert.ok(error instanceof AdminApiError);
    assert.equal(error.message, errors[0].message);
    assert.deepEqual(error.errors, errors);
    return true;
  });
  assert.equal(calls.length, 1);
  assertRemoved(calls);
});

test('userErrors are thrown with their field paths', async () => {
  const { client } = setup(ok({ productSet: { userErrors: [{ field: ['input', 'title'], message: 'is blank' }] } }));
  await assert.rejects(client.request('mutation { x }'), { name: 'AdminApiError', message: 'input.title: is blank' });
});

test('throttled operations are retried with the same capped backoff', async () => {
  const throttled = graphqlFailure([{ message: 'Throttled', extensions: { code: 'THROTTLED' } }]);
  const { client, calls, waits } = setup(throttled, throttled, ok({ a: 1 }));
  assert.deepEqual(await client.request('query { a }'), { a: 1 });
  assert.deepEqual(waits, [1000, 2000]);
  assertRemoved(calls);

  const stuck = setup(throttled);
  await assert.rejects(stuck.client.request('query { a }'), /Throttled/);
  assert.equal(stuck.calls.length, 6);
  assert.ok(Math.max(...stuck.waits) <= 10_000);
});

for (const [name, reply] of [
  ['no stored authentication', failed({ message: `No stored app authentication found for ${STORE}.` })],
  ['a missing scope', graphqlFailure([{ message: 'Access denied', extensions: { code: 'ACCESS_DENIED' } }])],
  ['output that is not JSON', { code: 0, stdout: 'something broke {', stderr: '' }],
  ['a non-zero exit with no output', { code: 2, stdout: '', stderr: '' }],
  ['a process that cannot start', new Error('spawn ENOENT')],
]) {
  test(`${name} tells how to authorise the CLI, and leaves no file behind`, async () => {
    const { client, calls } = setup(reply);
    await assert.rejects(client.request('query { a }'), (error) => {
      assert.ok(error instanceof AdminApiError);
      assert.ok(error.message.includes(`npx shopify store auth --store ${STORE} --scopes ${SEED_SCOPES.join(',')}`), error.message);
      return true;
    });
    assert.equal(calls.length, 1);
    assertRemoved(calls);
  });
}

test('the store and API version are checked before anything runs', () => {
  assert.throws(() => createCliClient({ store: 'example.com', apiVersion: '2026-10' }), /myshopify\.com/);
  assert.throws(() => createCliClient({ store: STORE, apiVersion: 'latest' }), /2026-10/);
});

test('.env.example lists exactly the scopes the client asks for', () => {
  const comment = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8').match(/scopes:\n((?:# {3}.*\n)+)/)[1];
  assert.deepEqual(comment.match(/(?:read|write)_\w+/g).toSorted(), SEED_SCOPES.toSorted());
});

/** A `run` that answers from the fake store, so both clients face the same Admin API. */
const storeRunner = (store) => async ({ args }) => {
  const read = (name) => readFileSync(flag(args, name), 'utf8');
  return ok(await store.client.request(read('--query-file'), JSON.parse(read('--variable-file'))));
};

test('runSeed works the same through the CLI client', async () => {
  const seed = (client) => runSeed({ catalog: sampleCatalog(), client, prune: true, log: () => {}, imageHashes: { tap: 'a1', fuse: 'b2' } });
  const direct = fakeStore({ products: ['old-part'] });
  const viaCli = fakeStore({ products: ['old-part'] });
  await seed(direct.client);
  await seed(createCliClient({ store: STORE, apiVersion: '2026-10', run: storeRunner(viaCli) }));
  assert.ok(viaCli.names().includes('ProductDelete'));
  // Both transports send JSON, which drops undefined keys.
  assert.deepEqual(viaCli.calls, JSON.parse(JSON.stringify(direct.calls)));
});

const localImage = (url) => readFileSync(new URL(`../../data/images/${String(url).split('/').pop()}`, import.meta.url));

function apply(env, { images = (url) => new Response(localImage(url)), reply = failed({ message: 'stop here' }) } = {}) {
  const err = [];
  const runs = [];
  const run = async (call) => {
    runs.push(call);
    return reply;
  };
  const io = { log: () => {}, error: (line) => err.push(line), fetch: async (url) => images(url), run };
  return main(['--apply', '--via-cli'], env, io).then((code) => ({ code, err, runs }));
}

test('--via-cli needs only the store', async () => {
  const { code, err, runs } = await apply({ SHOPIFY_FLAG_STORE: STORE });
  assert.equal(code, 1);
  assert.equal(runs.length, 1);
  assert.match(err[0], /^locations failed: stop here/);
});

test('--via-cli refuses to guess when credentials are set too', async () => {
  for (const name of ['SHOPIFY_ADMIN_TOKEN', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET']) {
    const { code, err, runs } = await apply({ SHOPIFY_FLAG_STORE: STORE, [name]: 'fake-value' });
    assert.equal(code, 1);
    assert.equal(runs.length, 0);
    assert.match(err[0], new RegExp(`--via-cli.*unset ${name}`));
    assert.ok(!err[0].includes('fake-value'));
  }
});

test('--via-cli still needs the store, and matching images before any write', async () => {
  assert.match((await apply({})).err[0], /SHOPIFY_FLAG_STORE/);
  const { err, runs } = await apply({ SHOPIFY_FLAG_STORE: STORE }, { images: () => new Response('old') });
  assert.equal(runs.length, 0);
  assert.match(err[0], /Images on the image base do not match/);
});
