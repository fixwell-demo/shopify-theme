import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_UPDATED, CartError, addToCart, changeItem } from '../assets/cart-api.js';

function fakeFetch(status, body) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  return { fetch, calls };
}

const rejects = (promise, expected) =>
  assert.rejects(promise, (error) => {
    assert.ok(error instanceof CartError);
    for (const [key, value] of Object.entries(expected)) assert.equal(error[key], value, key);
    return true;
  });

test('the event name is shared', () => {
  assert.equal(CART_UPDATED, 'cart:updated');
});

test('addToCart posts items and sections to cart/add.js and returns the JSON', async () => {
  const reply = { items: [{ id: 1 }], sections: { 'cart-drawer': '<div></div>' } };
  const { fetch, calls } = fakeFetch(200, reply);

  assert.deepEqual(await addToCart({ id: '42', quantity: 2, sections: ['cart-drawer'], fetch, root: '/' }), reply);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/cart/add.js');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    items: [{ id: '42', quantity: 2 }],
    sections: ['cart-drawer'],
  });
});

test('addToCart keeps line item properties and the selling plan', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  await addToCart({ id: 42, quantity: 1, properties: { Engraving: 'A' }, sellingPlan: '7', fetch, root: '/' });

  assert.deepEqual(JSON.parse(calls[0].options.body), {
    items: [{ id: 42, quantity: 1, properties: { Engraving: 'A' }, selling_plan: '7' }],
  });
});

test('changeItem posts the line item key as id and allows quantity 0', async () => {
  const { fetch, calls } = fakeFetch(200, { item_count: 0 });

  assert.deepEqual(await changeItem({ key: '42:abc', quantity: 0, sections: ['cart-drawer'], fetch, root: '/' }), {
    item_count: 0,
  });
  assert.equal(calls[0].url, '/cart/change.js');
  assert.deepEqual(JSON.parse(calls[0].options.body), { id: '42:abc', quantity: 0, sections: ['cart-drawer'] });
});

test('a locale root is used as it is', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  await addToCart({ id: 1, quantity: 1, fetch, root: '/fr/' });
  assert.equal(calls[0].url, '/fr/cart/add.js');
});

test('the root defaults to window.Shopify.routes.root', async (t) => {
  globalThis.window = { Shopify: { routes: { root: '/de/' } } };
  t.after(() => delete globalThis.window);
  const { fetch, calls } = fakeFetch(200, {});

  await changeItem({ key: 'k', quantity: 1, fetch });
  assert.equal(calls[0].url, '/de/cart/change.js');
});

test('invalid arguments throw a TypeError before any request', async () => {
  const { fetch, calls } = fakeFetch(200, {});
  const bad = [
    () => addToCart({ id: '', quantity: 1, fetch, root: '/' }),
    () => addToCart({ id: undefined, quantity: 1, fetch, root: '/' }),
    () => addToCart({ id: 1, quantity: 0, fetch, root: '/' }),
    () => addToCart({ id: 1, quantity: 1.5, fetch, root: '/' }),
    () => addToCart({ id: 1, quantity: '2', fetch, root: '/' }),
    () => changeItem({ key: '', quantity: 1, fetch, root: '/' }),
    () => changeItem({ key: 'k', quantity: -1, fetch, root: '/' }),
    () => changeItem({ key: 'k', quantity: Number.NaN, fetch, root: '/' }),
  ];
  for (const call of bad) await assert.rejects(call, TypeError);
  assert.equal(calls.length, 0);
});

test('422 gives the description as the message', async () => {
  const { fetch } = fakeFetch(422, { status: 422, message: 'Cart Error', description: 'Only 3 left.' });
  await rejects(addToCart({ id: 1, quantity: 9, fetch, root: '/' }), {
    status: 422,
    message: 'Only 3 left.',
    fromShopify: true,
  });
});

test('the message is used when there is no description', async () => {
  const { fetch } = fakeFetch(400, { status: 400, message: 'bad_request' });
  await rejects(changeItem({ key: 'k', quantity: 1, fetch, root: '/' }), { status: 400, message: 'bad_request' });
});

test('429 without a usable body gives a generic message', async () => {
  const { fetch } = fakeFetch(429, '<html>Too many requests</html>');
  await rejects(addToCart({ id: 1, quantity: 1, fetch, root: '/' }), { status: 429, fromShopify: false });
});

test('a successful response that is not JSON is a CartError', async () => {
  const { fetch } = fakeFetch(200, '<html></html>');
  await rejects(addToCart({ id: 1, quantity: 1, fetch, root: '/' }), { status: 200, fromShopify: false });
});

test('a network failure is a CartError with status 0', async () => {
  const fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await rejects(addToCart({ id: 1, quantity: 1, fetch, root: '/' }), { status: 0, fromShopify: false });
});
