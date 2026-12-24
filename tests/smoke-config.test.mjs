// Checks on the smoke test and the deploy workflow that need no store.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import fixtureConfig from '../playwright.config.mjs';
import smokeConfig from '../playwright.smoke.config.mjs';
import {
  collection,
  collectionProducts,
  guide,
  HANDLES,
  inStockProducts,
  megaMenuPath,
  money,
  priceBound,
  product,
  productsUpTo,
  SEARCH_TERM,
} from './smoke/catalog.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every handle the smoke test uses is in the catalogue', () => {
  assert.ok(collection(HANDLES.collection));
  for (const key of ['variantProduct', 'cartProduct', 'searchProduct', 'guideProduct']) {
    assert.ok(product(HANDLES[key]), key);
  }
  assert.ok(guide(product(HANDLES.guideProduct).metafields.install_guide));
});

test('the smoke test names no handle of its own', () => {
  assert.doesNotMatch(read('tests/smoke/storefront.spec.mjs'), /\/(products|collections|guides)\/[a-z0-9]/);
});

test('the catalogue still has the cases the smoke test needs', () => {
  const total = collectionProducts(HANDLES.collection).length;
  const bound = priceBound(HANDLES.collection);
  const upTo = productsUpTo(HANDLES.collection, bound);
  assert.ok(upTo.length > 0 && upTo.length < total, 'the price bound splits the collection');
  assert.ok(
    upTo.some((item) => item.variants.some((v) => Number(v.price) > bound)),
    'a matching product also has a variant above the bound',
  );
  assert.ok(inStockProducts(HANDLES.collection).length > 0);
  assert.deepEqual(Object.values(megaMenuPath()).map(Boolean), [true, true, true]);

  const { variants } = product(HANDLES.variantProduct);
  const [initial] = variants;
  assert.ok(initial.inventory > 0);
  assert.ok(
    variants.some((v) => v.inventory > 0 && v.options[0] !== initial.options[0] && v.options[1] === initial.options[1]),
    'another size in the same finish is in stock',
  );
  assert.ok(variants.some((v) => v.inventory === 0), 'one combination is sold out');

  const cart = product(HANDLES.cartProduct);
  assert.equal(cart.variants.length, 1);
  assert.ok(cart.variants[0].inventory >= 2);

  assert.ok(product(HANDLES.searchProduct).title.toLowerCase().includes(SEARCH_TERM));
});

test('an unknown handle throws', () => {
  for (const lookup of [product, collection, guide, collectionProducts]) {
    assert.throws(() => lookup('no-such-handle'), /no-such-handle/);
  }
});

test('money is formatted as the store shows it', () => {
  assert.equal(money('8.50'), '$8.50');
  assert.equal(money('3.40', 2), '$6.80');
});

test('the fixture tests and the smoke test do not pick each other up', () => {
  const dirs = [fixtureConfig.testDir, smokeConfig.testDir].map((dir) => `${dir.replace(/\/$/, '')}/`);
  assert.ok(!dirs[0].startsWith(dirs[1]) && !dirs[1].startsWith(dirs[0]), dirs.join(' and '));
});

for (const workflow of ['deploy', 'seed']) {
  test(`${workflow}.yml pins its actions and has no pull_request_target`, () => {
    const text = read(`.github/workflows/${workflow}.yml`);
    assert.doesNotMatch(text, /pull_request_target/);
    const uses = text.split('\n').filter((line) => /^\s*(-\s+)?uses:/.test(line));
    assert.ok(uses.length > 0);
    for (const line of uses) assert.match(line, /uses:\s+[\w./-]+@[0-9a-f]{40}(\s|$)/);
  });
}
