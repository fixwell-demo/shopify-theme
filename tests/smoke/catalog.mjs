// What the smoke test knows about the store, read from data/catalog.json.
// No Playwright here, so the unit tests can check it without a store.
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync(new URL('../../data/catalog.json', import.meta.url), 'utf8'));

export const HANDLES = {
  collection: 'plumbing',
  variantProduct: 'quarter-turn-tap-valve',
  cartProduct: 'compression-elbow-15mm',
  searchProduct: 'ceramic-fuse-13a',
  guideProduct: 'ceramic-fuse-13a',
};

export const SEARCH_TERM = 'fuse';

const find = (list, kind, matches, handle) => {
  const found = list.find(matches);
  if (!found) throw new Error(`data/catalog.json has no ${kind} "${handle}"`);
  return found;
};

export const product = (handle) => find(catalog.products, 'product', (item) => item.handle === handle, handle);

export const collection = (handle) => find(catalog.collections, 'collection', (item) => item.handle === handle, handle);

export const guide = (handle) =>
  find(catalog.metaobjects, 'guide', (item) => item.type === 'install_guide' && item.handle === handle, handle);

const RULES = {
  TYPE: (item, value) => item.productType === value,
  TAG: (item, value) => item.tags.includes(value),
};

/** The products a collection's rule selects, as the store would. */
export function collectionProducts(handle) {
  const { rule } = collection(handle);
  const matches = RULES[rule.column];
  if (!matches || rule.relation !== 'EQUALS') throw new Error(`Unsupported rule on collection "${handle}"`);
  return catalog.products.filter((item) => matches(item, rule.condition));
}

/** A catalogue price ("8.50") as the store shows it. */
export const money = (amount, quantity = 1) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    (Math.round(Number(amount) * 100) * quantity) / 100,
  );
