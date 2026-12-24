import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ops from '../../scripts/seed/operations.mjs';
import { sampleCatalog } from './fixtures.mjs';

const catalog = sampleCatalog();
const [guideDefinition, faqDefinition] = catalog.metaobjectDefinitions;
const [tap, fuse] = catalog.products;
const refs = {
  locationId: 'gid://Location/1',
  metaobjectDefinitionIds: { install_guide: 'gid://MetaobjectDefinition/1' },
  metaobjectIds: { 'install_guide/fit-a-tap': 'gid://Metaobject/1' },
  collectionIds: { plumbing: 'gid://Collection/1' },
  productIds: { tap: 'gid://Product/1', fuse: 'gid://Product/2' },
};
const options = { definitions: catalog.metafieldDefinitions, refs, imageBase: 'https://files.example.com/repo/', imageHash: 'abc123' };

test('the guide definition is publishable, has web pages and storefront access', () => {
  const { definition } = ops.createMetaobjectDefinition(guideDefinition).variables;
  assert.deepEqual(definition.access, { storefront: 'PUBLIC_READ' });
  assert.equal(definition.capabilities.onlineStore.data.urlHandle, 'guides');
  assert.equal(definition.capabilities.publishable.enabled, true);
  assert.deepEqual(definition.fieldDefinitions[1].validations, [{ name: 'choices', value: '["easy","moderate"]' }]);
  assert.equal(ops.createMetaobjectDefinition(faqDefinition).variables.definition.capabilities, undefined);
});

const storedDefinition = () => {
  const { definition } = ops.createMetaobjectDefinition(guideDefinition).variables;
  return {
    ...definition,
    id: 'gid://MetaobjectDefinition/1',
    fieldDefinitions: definition.fieldDefinitions.map((field) => ({ ...field, type: { name: field.type } })),
  };
};

test('a matching definition needs no update; a changed or missing field does', () => {
  assert.equal(ops.updateMetaobjectDefinition(guideDefinition, storedDefinition()), null);
  const existing = storedDefinition();
  existing.fieldDefinitions.pop();
  existing.fieldDefinitions[0].name = 'Old';
  const { definition } = ops.updateMetaobjectDefinition(guideDefinition, existing).variables;
  assert.deepEqual(definition.fieldDefinitions.map((change) => Object.keys(change)[0]), ['update', 'create']);
});

test('a field whose type changed stops the run', () => {
  const existing = storedDefinition();
  existing.fieldDefinitions[2].type = { name: 'single_line_text_field' };
  assert.throws(() => ops.updateMetaobjectDefinition(guideDefinition, existing), /duration_minutes/);
});

test('metaobjects are upserted by handle with every field serialised', () => {
  const { handle, metaobject } = ops.upsertMetaobject(guideDefinition, catalog.metaobjects[0]).variables;
  assert.deepEqual(handle, { type: 'install_guide', handle: 'fit-a-tap' });
  assert.deepEqual(metaobject.fields.find((field) => field.key === 'steps').value, '["Turn off","Fit"]');
  assert.equal(metaobject.fields.find((field) => field.key === 'duration_minutes').value, '20');
  assert.equal(metaobject.capabilities.publishable.status, 'ACTIVE');
});

test('a reference metafield definition needs the metaobject definition id', () => {
  const definition = catalog.metafieldDefinitions.at(-1);
  assert.deepEqual(ops.createMetafieldDefinition(definition, refs).variables.definition.validations, [
    { name: 'metaobject_definition_id', value: 'gid://MetaobjectDefinition/1' },
  ]);
  assert.throws(() => ops.createMetafieldDefinition(definition, {}), /No id for metaobject definition/);
});

test('productSet builds a new product by handle', () => {
  const { identifier, input } = ops.setProduct(tap, options).variables;
  assert.deepEqual(identifier, { handle: 'tap' });
  assert.equal(input.status, 'ACTIVE');
  assert.equal(input.variants[1].inventoryQuantities[0].quantity, 0);
  assert.equal(input.variants[1].compareAtPrice, null);
  assert.deepEqual(input.variants[0].optionValues, [{ optionName: 'Finish', name: 'Chrome' }]);
  const value = (key) => input.metafields.find((field) => field.key === key).value;
  assert.equal(value('install_guide'), 'gid://Metaobject/1');
  assert.equal(value('dimensions'), '{"value":60,"unit":"millimeters"}');
  assert.equal(value('compatible_with'), '["Northbay basins"]');
  assert.equal(value('max_pressure'), '10');
  assert.deepEqual(input.files, [
    { originalSource: 'https://files.example.com/repo/data/images/tap.png', filename: 'tap-abc123.png', contentType: 'IMAGE', alt: 'Tap' },
  ]);
});

test('a product without options gets the default option', () => {
  const { input } = ops.setProduct(fuse, options).variables;
  assert.deepEqual(input.productOptions, [{ name: 'Title', position: 1, values: [{ name: 'Default Title' }] }]);
  assert.deepEqual(input.variants[0].optionValues, [{ optionName: 'Title', name: 'Default Title' }]);
});

const existingTap = (url) => ({
  id: 'gid://Product/1',
  options: [{ id: 'o1', name: 'Finish', optionValues: [{ id: 'v1', name: 'Chrome' }] }],
  variants: { nodes: [{ id: 'pv1', sku: 'FW-TAP-CH', selectedOptions: [{ name: 'Finish', value: 'Chrome' }] }] },
  media: { nodes: [{ id: 'm1', status: 'READY', image: { url } }] },
});

test('existing ids and an unchanged image are carried over', () => {
  const existing = existingTap('https://cdn.example.com/files/tap-abc123_9f.png?v=2');
  const { input } = ops.setProduct(tap, { ...options, existing }).variables;
  assert.equal(input.productOptions[0].id, 'o1');
  assert.deepEqual(input.productOptions[0].values, [{ id: 'v1', name: 'Chrome' }, { name: 'Brass' }]);
  assert.deepEqual(input.variants.map((variant) => variant.id), ['pv1', undefined]);
  assert.deepEqual(input.files, [{ id: 'm1' }]);
});

test('a changed image is uploaded again', () => {
  const existing = existingTap('https://cdn.example.com/files/tap-old.png');
  const { input } = ops.setProduct(tap, { ...options, existing }).variables;
  assert.equal(input.files[0].filename, 'tap-abc123.png');
});

test('collections map the rule to a source, and are left alone when it matches', () => {
  const sale = catalog.collections[1];
  const { collection } = ops.createCollection(sale).variables;
  assert.deepEqual(collection.sources[0].source.inclusion.conditions, [
    { productTag: { relation: 'TAGGED_WITH', values: ['sale'], matchType: 'ANY' } },
  ]);
  const existing = { id: 'c1', title: 'Sale', descriptionHtml: sale.descriptionHtml, sources: [{ id: 's1', inclusion: { conditions: [{ tagRelation: 'TAGGED_WITH', values: ['sale'] }] } }] };
  assert.equal(ops.updateCollection(sale, existing), null);
  existing.sources[0].inclusion.conditions[0].values = ['old'];
  const input = ops.updateCollection(sale, existing).variables.collection;
  assert.deepEqual(input.sourcesToDelete, ['s1']);
  assert.equal(input.sourcesToCreate.length, 1);
});

test('menu items resolve to ids, and a heading links to the collection above it', () => {
  const [menu, footer] = catalog.menus;
  const [plumbing] = ops.createMenu(menu, refs).variables.items;
  assert.deepEqual([plumbing.type, plumbing.resourceId], ['COLLECTION', 'gid://Collection/1']);
  assert.deepEqual([plumbing.items[0].type, plumbing.items[0].resourceId], ['PRODUCT', 'gid://Product/1']);
  assert.deepEqual([plumbing.items[1].type, plumbing.items[1].resourceId], ['COLLECTION', 'gid://Collection/1']);
  assert.equal(ops.createMenu(footer, refs).variables.items[0].type, 'SEARCH');
});

const existingFooter = () => ({
  id: 'menu-1',
  handle: 'footer',
  title: 'Footer',
  items: [
    { id: 'i1', title: 'Search', type: 'SEARCH', url: '/search', items: [] },
    { id: 'i2', title: 'Old link', type: 'HTTP', url: 'https://example.com', items: [] },
  ],
});

test('unlisted menu items are kept unless pruning', () => {
  const footer = catalog.menus[1];
  assert.equal(ops.updateMenu(footer, existingFooter(), refs), null);
  const { variables } = ops.updateMenu(footer, existingFooter(), refs, { prune: true });
  assert.deepEqual(variables.items.map((item) => item.id), ['i1']);
  assert.equal(variables.handle, undefined);
  assert.deepEqual(ops.strayMenuItems(footer.items, existingFooter().items, 'footer'), ['footer > Old link']);
});

test('an existing variant is claimed once: SKU first, then option combination', () => {
  const colour = { ...tap, options: [{ name: 'Colour', values: ['Blue', 'Red'] }], variants: [
    { options: ['Blue'], sku: 'S1', price: '1.00', compareAtPrice: null, inventory: 1 },
    { options: ['Red'], sku: 'S3', price: '1.00', compareAtPrice: null, inventory: 1 },
  ] };
  const node = (id, sku, value) => ({ id, sku, selectedOptions: [{ name: 'Colour', value }] });
  const existing = { ...existingTap('x'), variants: { nodes: [node('pv1', 'S1', 'Red'), node('pv2', 'S2', 'Blue')] } };
  const { input } = ops.setProduct(colour, { ...options, existing }).variables;
  // S1 keeps its own node; S3 may not take it again through "Red".
  assert.deepEqual(input.variants.map((variant) => variant.id), ['pv1', undefined]);
});

test('only an image that is still processing is reused without a URL', () => {
  const withMedia = (mediaContentType, status) => ({ ...existingTap('x'), media: { nodes: [{ id: 'm9', mediaContentType, status }] } });
  const files = (existing) => ops.setProduct(tap, { ...options, existing }).variables.input.files;
  assert.equal(files(withMedia('VIDEO', 'PROCESSING'))[0].filename, 'tap-abc123.png');
  assert.equal(files(withMedia('MODEL_3D', 'READY'))[0].filename, 'tap-abc123.png');
  assert.equal(files(withMedia('IMAGE', 'FAILED'))[0].filename, 'tap-abc123.png');
  assert.deepEqual(files(withMedia('IMAGE', 'PROCESSING')), [{ id: 'm9' }]);
});
