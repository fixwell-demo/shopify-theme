import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildVariantUrl, buyButtonState, variantUrlForHistory } from '../assets/variant-logic.js';

test('buildVariantUrl adds section_id and comma separated option_values', () => {
  assert.equal(
    buildVariantUrl('/products/tap-valve', 'main', ['11', '22']),
    '/products/tap-valve?section_id=main&option_values=11,22',
  );
});

test('buildVariantUrl keeps the existing query and replaces stale parameters', () => {
  assert.equal(
    buildVariantUrl('/en/products/x?pr=1&section_id=old&option_values=9#spec', 'template--1__main', [5]),
    '/en/products/x?pr=1&section_id=template--1__main&option_values=5#spec',
  );
});

test('buildVariantUrl accepts an absolute URL and no option values', () => {
  assert.equal(
    buildVariantUrl('https://shop.example.com/products/x', 'main', []),
    'https://shop.example.com/products/x?section_id=main',
  );
});

test('variantUrlForHistory sets the variant and preserves other parameters and the hash', () => {
  assert.equal(
    variantUrlForHistory('https://shop.example.com/products/x?ref=a&variant=1#spec', '2'),
    'https://shop.example.com/products/x?ref=a&variant=2#spec',
  );
});

test('variantUrlForHistory removes the variant when there is none', () => {
  assert.equal(
    variantUrlForHistory('https://shop.example.com/products/x?variant=1', null),
    'https://shop.example.com/products/x',
  );
});

test('buyButtonState', () => {
  assert.equal(buyButtonState({ exists: true, available: true }), 'add');
  assert.equal(buyButtonState({ exists: true, available: false }), 'sold_out');
  assert.equal(buyButtonState({ exists: false, available: false }), 'unavailable');
});
