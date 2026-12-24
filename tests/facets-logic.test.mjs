import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFilterUrl, isSameCollectionUrl, withSectionId, withoutSectionId } from '../assets/facets-logic.js';

const PATH = '/collections/plumbing';

test('buildFilterUrl keeps repeated keys in order and encodes them', () => {
  const url = buildFilterUrl(PATH, [
    ['filter.v.vendor', 'Harbour'],
    ['filter.v.vendor', 'Northbay & Brass'],
    ['sort_by', 'price-ascending'],
  ]);
  assert.equal(url, `${PATH}?filter.v.vendor=Harbour&filter.v.vendor=Northbay+%26+Brass&sort_by=price-ascending`);
});

test('buildFilterUrl drops empty values, page and section_id', () => {
  const url = buildFilterUrl(PATH, [
    ['filter.v.price.gte', ''],
    ['page', '3'],
    ['section_id', 'main'],
    ['filter.v.price.lte', '12.5'],
  ]);
  assert.equal(url, `${PATH}?filter.v.price.lte=12.5`);
});

test('buildFilterUrl returns the bare path when nothing is left', () => {
  assert.equal(buildFilterUrl(PATH, []), PATH);
  assert.equal(buildFilterUrl(PATH, [['q', '']]), PATH);
});

test('withSectionId adds the parameter and replaces an existing one', () => {
  assert.equal(withSectionId(PATH, 'main'), `${PATH}?section_id=main`);
  assert.equal(withSectionId(`${PATH}?sort_by=manual&section_id=old`, 'main'), `${PATH}?sort_by=manual&section_id=main`);
});

test('withoutSectionId removes only that parameter', () => {
  assert.equal(withoutSectionId(`${PATH}?page=2&section_id=main`), `${PATH}?page=2`);
  assert.equal(withoutSectionId(`${PATH}?section_id=main`), PATH);
});

test('isSameCollectionUrl accepts relative links to this collection', () => {
  for (const href of [PATH, `${PATH}/`, `${PATH}?page=2`, '?sort_by=manual']) {
    assert.ok(isSameCollectionUrl(href, PATH), href);
  }
});

test('isSameCollectionUrl rejects other pages, origins, anchors and empty links', () => {
  for (const href of [
    '/collections/electrical',
    `${PATH}/products/valve`,
    `https://example.com${PATH}`,
    `//example.com${PATH}`,
    '#main',
    'mailto:parts@example.com',
    '',
    null,
  ]) {
    assert.ok(!isSameCollectionUrl(href, PATH), String(href));
  }
});
