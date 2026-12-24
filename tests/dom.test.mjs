import assert from 'node:assert/strict';
import { test } from 'node:test';
import { debounce, replaceRegion } from '../assets/dom.js';

test('debounce calls once, after the quiet period, with the latest arguments', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const run = debounce((...args) => calls.push(args), 100);

  run('a');
  t.mock.timers.tick(99);
  run('b', 2);
  t.mock.timers.tick(99);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, [['b', 2]]);
});

test('debounce runs again after an earlier call has fired', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let count = 0;
  const run = debounce(() => (count += 1), 10);

  run();
  t.mock.timers.tick(10);
  run();
  t.mock.timers.tick(10);
  assert.equal(count, 2);
});

test('debounce keeps the caller as this', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const target = {
    seen: null,
    run: debounce(function () {
      this.seen = this;
    }, 5),
  };
  target.run();
  t.mock.timers.tick(5);
  assert.equal(target.seen, target);
});

const element = (childNodes) => ({
  childNodes,
  replaceChildren(...nodes) {
    this.childNodes = nodes;
  },
});
const root = (matches) => ({ querySelector: (selector) => matches[selector] ?? null });

test('replaceRegion swaps the children of the matching element', () => {
  const current = element(['old']);
  const next = element(['new', 'nodes']);

  assert.equal(replaceRegion(root({ '.x': current }), root({ '.x': next }), '.x'), true);
  assert.deepEqual(current.childNodes, ['new', 'nodes']);
});

test('replaceRegion empties the region when the source region is empty', () => {
  const current = element(['old']);

  assert.equal(replaceRegion(root({ '.x': current }), root({ '.x': element([]) }), '.x'), true);
  assert.deepEqual(current.childNodes, []);
});

test('replaceRegion returns false and changes nothing when either side is missing', () => {
  const current = element(['old']);

  assert.equal(replaceRegion(root({ '.x': current }), root({}), '.x'), false);
  assert.equal(replaceRegion(root({}), root({ '.x': element(['new']) }), '.x'), false);
  assert.deepEqual(current.childNodes, ['old']);
});
