import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSuggestUrl, nextActiveIndex, normalizeQuery, shouldSearch } from '../assets/search-logic.js';

test('normalizeQuery trims, collapses whitespace and lower-cases', () => {
  assert.equal(normalizeQuery('  Ball \t\n  VALVE '), 'ball valve');
  assert.equal(normalizeQuery('   '), '');
  assert.equal(normalizeQuery(undefined), '');
});

test('shouldSearch counts the normalised length', () => {
  assert.equal(shouldSearch('fu'), true);
  assert.equal(shouldSearch(' f  '), false);
  assert.equal(shouldSearch(''), false);
  assert.equal(shouldSearch('fus', 4), false);
});

test('buildSuggestUrl has the shape of the section rendering request', () => {
  const url = new URL(buildSuggestUrl('/', ' fuse '), 'https://example.com');
  assert.equal(url.pathname, '/search/suggest');
  assert.deepEqual([...url.searchParams], [
    ['q', 'fuse'],
    ['resources[type]', 'query,product,collection,page'],
    ['resources[limit]', '4'],
    ['resources[limit_scope]', 'each'],
    ['section_id', 'predictive-search'],
  ]);
});

test('buildSuggestUrl encodes the query and keeps a locale root', () => {
  const url = buildSuggestUrl('/fr/', 'tap & #5?', { limit: 6, types: ['product'] });
  assert.ok(url.startsWith('/fr/search/suggest?'));
  const params = new URL(url, 'https://example.com').searchParams;
  assert.equal(params.get('q'), 'tap & #5?');
  assert.equal(params.get('resources[type]'), 'product');
  assert.equal(params.get('resources[limit]'), '6');
  assert.ok(buildSuggestUrl('/fr', 'fuse').startsWith('/fr/search/suggest?'));
});

test('nextActiveIndex moves and wraps', () => {
  assert.equal(nextActiveIndex(-1, 3, 'ArrowDown'), 0);
  assert.equal(nextActiveIndex(0, 3, 'ArrowDown'), 1);
  assert.equal(nextActiveIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(nextActiveIndex(-1, 3, 'ArrowUp'), 2);
  assert.equal(nextActiveIndex(0, 3, 'ArrowUp'), 2);
  assert.equal(nextActiveIndex(2, 3, 'ArrowUp'), 1);
});

test('nextActiveIndex has no active option in an empty list and ignores other keys', () => {
  assert.equal(nextActiveIndex(-1, 0, 'ArrowDown'), -1);
  assert.equal(nextActiveIndex(1, 0, 'ArrowUp'), -1);
  assert.equal(nextActiveIndex(1, 3, 'Home'), 1);
});
