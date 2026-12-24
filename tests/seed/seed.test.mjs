import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { main, planSeed, runSeed } from '../../scripts/seed/seed.mjs';
import { fakeStore } from './fake-store.mjs';
import { sampleCatalog } from './fixtures.mjs';

const catalog = sampleCatalog();
const localImage = (url) => readFileSync(new URL(`../../data/images/${String(url).split('/').pop()}`, import.meta.url));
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

test('prune refuses a catalogue without products before any request', async () => {
  const store = strays();
  const emptied = { ...catalog, products: [] };
  await assert.rejects(runSeed({ catalog: emptied, client: store.client, prune: true, log: () => {} }), /no products/);
  assert.equal(store.calls.length, 0);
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
    if (!init?.body) return new Response(localImage(url));
    const { query } = JSON.parse(init.body);
    const data = query.includes('SeedLocations')
      ? { locations: { userErrors: [{ field: ['id'], message: 'denied' }] } }
      : {};
    return new Response(JSON.stringify({ data }));
  };
  assert.equal(await main(['--apply'], { SHOPIFY_FLAG_STORE: 'demo.myshopify.com', SHOPIFY_ADMIN_TOKEN: 'fake-token' }, { ...io, fetch }), 1);
  assert.equal(err[0], 'locations failed: id: denied');
});

const APPLY_ENV = { SHOPIFY_FLAG_STORE: 'demo.myshopify.com', SHOPIFY_ADMIN_TOKEN: 'fake-token' };

/** Serves the committed images, altered for one handle; counts anything sent to the Admin API. */
function imageServer(handle, respond) {
  const admin = [];
  const fetch = async (url, init) => {
    if (init?.body) {
      admin.push(url);
      return new Response(JSON.stringify({ data: { locations: { userErrors: [{ message: 'stop here' }] } } }));
    }
    return String(url).endsWith(`/${handle}.png`) ? respond() : new Response(localImage(url));
  };
  return { admin, fetch };
}

test('matching images let the run reach the Admin API', async () => {
  const { err, io } = capture();
  const { admin, fetch } = imageServer('none');
  assert.equal(await main(['--apply'], APPLY_ENV, { ...io, fetch }), 1);
  assert.equal(admin.length, 1);
  assert.match(err[0], /stop here/);
});

for (const [name, respond] of [
  ['differs', () => new Response('old picture')],
  ['is missing', () => new Response('Not found', { status: 404 })],
  ['cannot be fetched', () => Promise.reject(new Error('offline'))],
]) {
  test(`an image on the image base that ${name} stops the run before any Admin request`, async () => {
    const { err, io } = capture();
    const { admin, fetch } = imageServer('cable-clips', respond);
    assert.equal(await main(['--apply'], APPLY_ENV, { ...io, fetch }), 1);
    assert.equal(admin.length, 0);
    assert.match(err[0], /data\/images\/cable-clips\.png[\s\S]*merge the images to the image base first, or set SEED_IMAGE_BASE/);
    assert.ok(!err[0].includes('stopcock'));
  });
}

test('an invalid catalogue makes no request, from main or from runSeed', async () => {
  const invalid = sampleCatalog();
  delete invalid.products[1].metafields;
  const { err, io } = capture();
  assert.equal(await main(['--apply'], APPLY_ENV, { ...io, load: () => invalid }), 1);
  assert.match(err[0], /fuse: metafields must be an object/);
  const store = fakeStore();
  await assert.rejects(run(store, { catalog: invalid }), /not valid/);
  assert.equal(store.calls.length, 0);
});

test('a spec removed from the catalogue is removed from the product, without prune', async () => {
  const store = fakeStore();
  await run(store);
  const changed = sampleCatalog();
  delete changed.products[0].metafields.install_guide;
  await run(store, { catalog: changed });
  const keys = store.state.products.get('tap').metafields.nodes.map((node) => node.key);
  assert.deepEqual(keys.toSorted(), Object.keys(changed.products[0].metafields).toSorted());
});

test('prune deletes collections the catalogue does not list', async () => {
  const store = fakeStore({ collections: ['old-range', 'plumbing'] });
  const lines = await run(store, { prune: true });
  assert.ok(lines.includes('  - collection old-range'));
  const deleted = store.calls.filter((call) => call.name === 'CollectionDelete');
  assert.deepEqual(deleted.map((call) => call.variables.input.id), ['gid://Collection/old-range']);
});

test('the prune plan line names what is deleted and what is left alone', () => {
  const line = planSeed(catalog, { prune: true }).lines.at(-1);
  assert.match(line, /products, collections, install_guide and faq_item entries/);
  assert.match(line, /other menus are left alone/);
});
