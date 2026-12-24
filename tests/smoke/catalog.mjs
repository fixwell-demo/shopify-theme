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

const inStock = (item) => item.variants.some((variant) => variant.inventory > 0);

export const inStockProducts = (handle) => collectionProducts(handle).filter(inStock);

/** As Shopify's price filter counts: a product matches when any of its variants is in range. */
export const productsUpTo = (handle, bound) =>
  collectionProducts(handle).filter((item) => item.variants.some((variant) => Number(variant.price) <= bound));

/**
 * A whole-dollar upper price that leaves some products out, and falls inside one product's
 * price range, so that the count tells "any variant" apart from "every variant".
 */
export function priceBound(handle) {
  const products = collectionProducts(handle);
  for (const { variants } of products) {
    const prices = variants.map((variant) => Number(variant.price));
    const bound = Math.ceil(Math.min(...prices));
    if (bound < Math.max(...prices) && productsUpTo(handle, bound).length < products.length) return bound;
  }
  throw new Error(`Collection "${handle}" has no price that splits a product's range`);
}

/** The first top-level main menu entry with two more levels below it. */
export function megaMenuPath() {
  const menu = find(catalog.menus, 'menu', (item) => item.handle === 'main-menu', 'main-menu');
  const top = find(menu.items, 'menu entry', (item) => item.items?.[0]?.items?.length, 'with three levels');
  const [child] = top.items;
  return { top: top.title, child: child.title, grandchild: child.items[0].title };
}

/** A catalogue price ("8.50") as the store shows it. */
export const money = (amount, quantity = 1) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    (Math.round(Number(amount) * 100) * quantity) / 100,
  );
