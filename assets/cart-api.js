// Shopify Ajax cart calls, imported as @theme/cart-api. No DOM access: tested in Node.

export const CART_UPDATED = 'cart:updated';

const GENERIC_MESSAGE = 'The cart could not be updated.';

export class CartError extends Error {
  /** `fromShopify` tells whether the message is Shopify's own text, so callers know to show it. */
  constructor(message, { status, fromShopify = false, cause } = {}) {
    super(message || GENERIC_MESSAGE, { cause });
    this.name = 'CartError';
    this.status = status;
    this.fromShopify = fromShopify;
  }
}

export async function addToCart({ id, quantity, properties, sellingPlan, sections, fetch, root }) {
  requireId(id, 'id');
  requireQuantity(quantity, 1);
  const item = { id, quantity };
  if (properties) item.properties = properties;
  if (sellingPlan) item.selling_plan = sellingPlan;
  return post('cart/add.js', { items: [item], sections }, { fetch, root });
}

export async function changeItem({ key, quantity, sections, fetch, root }) {
  requireId(key, 'key');
  requireQuantity(quantity, 0);
  return post('cart/change.js', { id: key, quantity, sections }, { fetch, root });
}

function requireId(value, name) {
  const valid = typeof value === 'string' ? value !== '' : Number.isInteger(value) && value > 0;
  if (!valid) throw new TypeError(`${name} is required`);
}

function requireQuantity(quantity, min) {
  if (!Number.isInteger(quantity) || quantity < min) {
    throw new TypeError(`quantity must be an integer of at least ${min}`);
  }
}

async function post(path, body, { fetch = globalThis.fetch, root = window.Shopify.routes.root }) {
  let response;
  try {
    response = await fetch(`${root}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (cause) {
    throw new CartError(GENERIC_MESSAGE, { status: 0, cause });
  }

  const { status } = response;
  let data;
  try {
    data = await response.json();
  } catch (cause) {
    throw new CartError(GENERIC_MESSAGE, { status, cause });
  }

  if (!response.ok) {
    const message = [data?.description, data?.message].find((text) => typeof text === 'string' && text !== '');
    throw new CartError(message, { status, fromShopify: Boolean(message) });
  }
  return data;
}
