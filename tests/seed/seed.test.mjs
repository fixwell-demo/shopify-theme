import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main, runSeed } from '../../scripts/seed/seed.mjs';
import { fakeStore } from './fake-store.mjs';
import { sampleCatalog } from './fixtures.mjs';

const catalog = sampleCatalog();
const run = (store, extra = {}) => {
  const lines = [];
  return runSeed({ catalog, client: store.client, log: (line) => lines.push(line), imageHashes: { tap: 'a1', fuse: 'b2' }, ...extra }).then(() => lines);
};

test('a first run creates everything, in dependency order', async () => {
  const store = fakeStore();
  await run(store);
  const names = store.names();
  const order = ['MetaobjectDefinitionCreate', 'MetaobjectUpsert', 'MetafieldDefinitionCreate', 'CollectionCreate', 'ProductSet', 'MenuCreate'];
  assert.deepEqual(order.toSorted((a, b) => names.indexOf(a) - names.indexOf(b)), order);
  assert.equal(names.filter((name) => name === 'Publish').length, 4);
  assert.equal(names.filter((name) => name.endsWith('Delete')).length, 0);
});

test('a second run creates and redefines nothing', async () => {
  const store = fakeStore();
  await run(store);
  store.calls.length = 0;
  await run(store);
  const names = store.names();
  assert.deepEqual(names.filter((name) => /Create|DefinitionUpdate|CollectionUpdate|MenuUpdate/.test(name)), []);
  const second = store.calls.find((call) => call.name === 'ProductSet').variables.input;
  assert.ok(second.variants.every((variant) => variant.id), 'variants keep their ids');
  assert.ok(second.files.every((file) => file.id), 'the image is not uploaded twice');
});

const strays = () =>
  fakeStore({
    products: ['old-part', 'tap'],
    metaobjects: [['faq_item', 'old-question'], ['install_guide', 'fit-a-tap']],
    menus: [{ id: 'm1', handle: 'footer', title: 'Footer', items: [{ id: 'i9', title: 'Old link', type: 'HTTP', url: 'https://example.com', items: [] }] }],
  });

test('prune lists and then deletes exactly the strays', async () => {
  const store = strays();
  const lines = await run(store, { prune: true });
  const listed = lines.slice(lines.indexOf('Prune will delete (3):'), lines.indexOf('Metaobject definitions'));
  assert.deepEqual(listed.slice(1), ['  - product old-part', '  - faq_item old-question', '  - menu item footer > Old link']);
  const deletes = store.calls.filter((call) => call.name.endsWith('Delete'));
  assert.deepEqual(deletes.map((call) => call.variables.input?.id ?? call.variables.id), ['gid://Product/old-part', 'gid://Metaobject/old-question']);
  assert.deepEqual(store.state.menus.get('footer').items.map((item) => item.title), ['Search']);
});

test('without prune nothing is deleted or removed', async () => {
  const store = strays();
  await run(store);
  assert.equal(store.names().filter((name) => name.endsWith('Delete')).length, 0);
  assert.deepEqual(store.state.menus.get('footer').items.map((item) => item.title), ['Search', 'Old link']);
});

test('a failed operation stops the run and is named', async () => {
  const store = fakeStore({ products: ['old-part'], fail: 'ProductSet' });
  await assert.rejects(run(store, { prune: true }), /^Error: productSet tap failed: input\.title: is blank$/);
  assert.equal(store.names().at(-1), 'ProductSet');
});

const capture = () => {
  const out = [];
  const err = [];
  return { out, err, io: { log: (line) => out.push(line), error: (line) => err.push(line), fetch: () => assert.fail('no request expected') } };
};

test('the default is a dry run that makes no request', async () => {
  const { out, io } = capture();
  assert.equal(await main([], {}, io), 0);
  assert.match(out.at(-1), /^Dry run: 2 metaobject definitions, 10 metaobjects, .*14 products \(29 variants\), 2 menus\./);
});

test('--apply names the missing variables and echoes no value', async () => {
  const { err, io } = capture();
  assert.equal(await main(['--apply'], { SHOPIFY_ADMIN_TOKEN: 'fake-token' }, io), 1);
  assert.match(err[0], /SHOPIFY_FLAG_STORE/);
  assert.ok(!err[0].includes('fake-token'));
  assert.equal(await main(['--apply'], { SHOPIFY_FLAG_STORE: 'demo.myshopify.com' }, io), 1);
  assert.match(err[1], /SHOPIFY_ADMIN_TOKEN/);
});

test('a userErrors response gives a non-zero exit naming the operation', async () => {
  const { err, io } = capture();
  const fetch = async (url, init) => {
    const { query } = JSON.parse(init.body);
    const data = query.includes('SeedLocations')
      ? { locations: { userErrors: [{ field: ['id'], message: 'denied' }] } }
      : {};
    return new Response(JSON.stringify({ data }));
  };
  assert.equal(await main(['--apply'], { SHOPIFY_FLAG_STORE: 'demo.myshopify.com', SHOPIFY_ADMIN_TOKEN: 'fake-token' }, { ...io, fetch }), 1);
  assert.equal(err[0], 'locations failed: id: denied');
});
