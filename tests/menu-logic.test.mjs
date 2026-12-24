import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextIndex, shouldCloseOnFocusOut } from '../assets/menu-logic.js';

test('nextIndex moves right and left with wrap-around', () => {
  assert.equal(nextIndex(0, 4, 'ArrowRight'), 1);
  assert.equal(nextIndex(3, 4, 'ArrowRight'), 0);
  assert.equal(nextIndex(2, 4, 'ArrowLeft'), 1);
  assert.equal(nextIndex(0, 4, 'ArrowLeft'), 3);
});

test('nextIndex jumps to the ends with Home and End', () => {
  assert.equal(nextIndex(2, 4, 'Home'), 0);
  assert.equal(nextIndex(1, 4, 'End'), 3);
});

test('nextIndex ignores other keys, an unknown position and an empty list', () => {
  assert.equal(nextIndex(1, 4, 'ArrowDown'), null);
  assert.equal(nextIndex(-1, 4, 'ArrowRight'), null);
  assert.equal(nextIndex(0, 0, 'Home'), null);
});

test('shouldCloseOnFocusOut closes only when focus leaves both the panel and its trigger', () => {
  assert.equal(shouldCloseOnFocusOut(false, false), true);
  assert.equal(shouldCloseOnFocusOut(true, false), false);
  assert.equal(shouldCloseOnFocusOut(false, true), false);
});
