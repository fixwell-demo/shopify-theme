import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCatalog, validateCatalog } from '../../scripts/seed/catalog.mjs';
import { sampleCatalog } from './fixtures.mjs';

const FILE = fileURLToPath(new URL('../../data/catalog.json', import.meta.url));
const real = loadCatalog(FILE);

test('the committed catalogue has no problems', () => {
  assert.deepEqual(validateCatalog(real), []);
});

test('the committed catalogue covers what the theme demonstrates', () => {
  const variants = real.products.flatMap((product) => product.variants);
  assert.equal(real.products.length, 14);
  assert.ok(real.products.filter((product) => product.options.length === 2).length >= 4);
  assert.ok(variants.some((variant) => variant.inventory === 0), 'a sold-out variant');
  assert.equal(real.products.filter((product) => product.tags.includes('sale')).length, 3);
  assert.ok(real.products.every((product) => Object.keys(product.metafields).length >= 3));
  assert.equal(real.products.filter((product) => product.metafields.install_guide).length, 6);
  assert.equal(real.metafieldDefinitions.length, 8);
  const guides = real.metaobjects.filter((entry) => entry.type === 'install_guide');
  assert.equal(guides.length, 4);
  assert.ok(guides.every(({ fields }) => fields.steps.length >= 4 && fields.steps.length <= 7 && fields.tools.length && fields.safety_note));
  const faqs = real.metaobjects.filter((entry) => entry.type === 'faq_item');
  assert.equal(faqs.length, 6);
  assert.equal(new Set(faqs.map((entry) => entry.fields.topic)).size, 4);
});

test('every product has its image file', () => {
  for (const product of real.products) {
    assert.ok(existsSync(new URL(`../../${product.image}`, import.meta.url)), product.image);
  }
});

test('the sample used by the other tests is itself valid', () => {
  assert.deepEqual(validateCatalog(sampleCatalog()), []);
});

const cases = [
  ['duplicate product handle', (c) => c.products.push(structuredClone(c.products[0])), /duplicate product handle "tap"/],
  ['duplicate SKU', (c) => { c.products[1].variants[0].sku = 'FW-TAP-CH'; }, /duplicate SKU "FW-TAP-CH"/],
  ['bad handle', (c) => { c.products[1].handle = 'Bad Handle'; }, /invalid handle/],
  ['undefined metafield', (c) => { c.products[0].metafields.colour = 'red'; }, /"colour" is not defined/],
  ['integer with a fraction', (c) => { c.products[0].metafields.warranty_years = 1.5; }, /warranty_years.*number_integer/],
  ['decimal as text', (c) => { c.products[0].metafields.max_pressure = '10'; }, /max_pressure.*number_decimal/],
  ['dimension without unit', (c) => { c.products[0].metafields.dimensions = { value: 60 }; }, /dimensions.*dimension/],
  ['weight with a length unit', (c) => { c.products[0].metafields.weight = { value: 1, unit: 'millimeters' }; }, /weight.*weight/],
  ['list that is not an array', (c) => { c.products[0].metafields.compatible_with = 'all'; }, /compatible_with/],
  ['unknown guide', (c) => { c.products[0].metafields.install_guide = 'nope'; }, /unknown install_guide "nope"/],
  ['missing required field', (c) => { delete c.metaobjects[0].fields.steps; }, /"steps" is required/],
  ['choice not allowed', (c) => { c.metaobjects[0].fields.difficulty = 'hard'; }, /difficulty.*not one of/],
  ['unknown metaobject field', (c) => { c.metaobjects[0].fields.extra = 'x'; }, /"extra" is not defined/],
  ['option value not declared', (c) => { c.products[0].variants[0].options = ['Gold']; }, /"Gold" is not a value of/],
  ['repeated combination', (c) => { c.products[0].variants[1].options = ['Chrome']; }, /repeats the option combination/],
  ['price format', (c) => { c.products[0].variants[0].price = '8.5'; }, /price "8.5"/],
  ['compare-at not above price', (c) => { c.products[0].variants[0].compareAtPrice = '8.50'; }, /compareAtPrice/],
  ['negative inventory', (c) => { c.products[0].variants[0].inventory = -1; }, /inventory/],
  ['wrong image path', (c) => { c.products[0].image = 'x.png'; }, /image must be/],
  ['collection rule', (c) => { c.collections[0].rule.column = 'VENDOR'; }, /rule/],
  ['unknown menu collection', (c) => { c.menus[0].items[0].collection = 'nope'; }, /unknown collection "nope"/],
  ['unknown menu product', (c) => { c.menus[0].items[0].items[0].product = 'nope'; }, /unknown product "nope"/],
  ['menu too deep', (c) => { c.menus[0].items[0].items[0].items = [{ title: 'a', items: [{ title: 'b' }] }]; }, /deeper than 3/],
  ['real-looking email', (c) => { c.products[0].descriptionHtml = '<p>Mail sam@shop.test</p>'; }, /email address "sam@shop.test"/],
  ['real-looking phone', (c) => { c.metaobjects[1].fields.answer = 'Call 020 555-2368.'; }, /phone number/],
];

for (const [name, mutate, expected] of cases) {
  test(`validateCatalog reports: ${name}`, () => {
    const catalog = sampleCatalog();
    mutate(catalog);
    assert.match(validateCatalog(catalog).join('\n'), expected);
  });
}

test('example.com addresses and 555-01xx numbers are allowed', () => {
  const catalog = sampleCatalog();
  catalog.metaobjects[1].fields.answer = 'Write to help@example.com or call 555-0142.';
  assert.deepEqual(validateCatalog(catalog), []);
});

const broken = [
  ['missing metafields', (c) => delete c.products[0].metafields, /tap: metafields must be an object/],
  ['missing options', (c) => delete c.products[0].options, /tap: options must be an array/],
  ['missing variants', (c) => delete c.products[0].variants, /tap: variants must be an array/],
  ['missing variant.options', (c) => delete c.products[0].variants[0].options, /tap variant 1: options must be an array/],
  ['missing compareAtPrice', (c) => delete c.products[0].variants[0].compareAtPrice, /compareAtPrice/],
  ['missing option values', (c) => delete c.products[0].options[0].values, /values must be an array/],
  ['missing entry.fields', (c) => delete c.metaobjects[0].fields, /fit-a-tap: fields must be an object/],
  ['missing definition.fields', (c) => delete c.metaobjectDefinitions[0].fields, /install_guide: fields must be an array/],
  ['missing menu.items', (c) => delete c.menus[0].items, /main-menu: items must be an array/],
  ['nested items not a list', (c) => { c.menus[0].items[0].items = 'x'; }, /items must be an array/],
  ['missing collection rule', (c) => delete c.collections[0].rule, /plumbing: rule must be an object/],
  ['a null entry', (c) => c.products.push(null), /products\[2\] must be an object/],
  ['top level not an array', (c) => { c.menus = {}; }, /"menus" must be an array/],
];

for (const [name, mutate, expected] of broken) {
  test(`validateCatalog reports instead of throwing: ${name}`, () => {
    const catalog = sampleCatalog();
    mutate(catalog);
    assert.match(validateCatalog(catalog).join('\n'), expected);
  });
}

test('validateCatalog survives something that is not a catalogue', () => {
  assert.ok(validateCatalog(null).length > 0);
});
