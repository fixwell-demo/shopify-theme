// Runs against a real store, seeded from data/catalog.json. See README, "Deploy and smoke test".
import { expect, test } from '@playwright/test';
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
} from './catalog.mjs';
import { ready, visit } from './helpers.mjs';

test.skip(!process.env.SMOKE_BASE_URL, 'No store to test: set SMOKE_BASE_URL');

const isPhone = () => test.info().project.name === 'phone';

test('home: demo notice, noindex, hero, products, menu and no sideways scroll', async ({ page }) => {
  await visit(page, '/');

  await expect(page.getByRole('note').filter({ hasText: 'Fictional company, demo data' })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // A link, so that the placeholder cards of an unset collection do not count.
  await expect(page.locator('.product-card__link').first()).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);

  const menu = megaMenuPath();
  await ready(page, 'mega-menu');
  if (isPhone()) {
    await page.locator('[data-drawer-trigger]').click();
    await expect(page.locator('[data-drawer-panel] summary').filter({ hasText: menu.top })).toBeVisible();
  } else {
    const nav = page.locator('.header__nav');
    await nav.locator('summary').filter({ hasText: menu.top }).click();
    await expect(nav.getByRole('link', { name: menu.child, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: menu.grandchild, exact: true })).toBeVisible();
  }
});

test('collection: price and availability filters, and "Clear all"', async ({ page }) => {
  const total = collectionProducts(HANDLES.collection).length;
  const bound = priceBound(HANDLES.collection);

  await visit(page, `/collections/${HANDLES.collection}`);
  await ready(page, 'facet-filters');
  await expect(page.getByRole('heading', { level: 1, name: collection(HANDLES.collection).title })).toBeVisible();
  const cards = page.locator('[data-facets-region="grid"] .product-card');
  const chips = page.locator('.active-facets__chip');
  await expect(cards).toHaveCount(total);

  const params = () => new URL(page.url()).searchParams;
  // On a phone the filters are in a dialog, which covers the chips and "Clear all".
  const openFilters = async (name) => {
    if (isPhone()) await page.getByRole('button', { name: 'Filter and sort' }).click();
    const group = page.locator(`[data-facet="${name}"]`);
    if ((await group.getAttribute('open')) === null) await group.locator('summary').click();
    return group;
  };
  const closeFilters = async () => {
    if (isPhone()) await page.getByRole('dialog').getByRole('button', { name: /^Show \d+ products?$/ }).click();
  };

  const price = await openFilters('filter.v.price');
  await price.locator('input[name="filter.v.price.lte"]').fill(String(bound));
  await expect(cards).toHaveCount(productsUpTo(HANDLES.collection, bound).length);
  await expect.poll(() => Number(params().get('filter.v.price.lte'))).toBe(bound);
  expect(params().has('section_id')).toBe(false);
  await closeFilters();
  await expect(chips).toHaveCount(1);

  await page.getByRole('link', { name: 'Clear all' }).click();
  await expect(cards).toHaveCount(total);
  await expect(chips).toHaveCount(0);
  await expect.poll(() => params().has('filter.v.price.lte')).toBe(false);

  const availability = await openFilters('filter.v.availability');
  await availability.locator('input[name="filter.v.availability"][value="1"]').check();
  await expect.poll(() => params().get('filter.v.availability')).toBe('1');
  await closeFilters();
  // The chip comes with the new grid, so the count below is not the unfiltered one.
  await expect(chips).toHaveCount(1);
  await expect(cards).toHaveCount(inStockProducts(HANDLES.collection).length);
});

test('product: choosing a variant updates price, SKU and address; sold out cannot be bought', async ({ page }) => {
  const { handle, title, options, variants } = product(HANDLES.variantProduct);
  const [initial] = variants;
  const other = variants.find(
    (item) => item.inventory > 0 && item.options[0] !== initial.options[0] && item.options[1] === initial.options[1],
  );
  const soldOut = variants.find((item) => item.inventory === 0);

  await visit(page, `/products/${handle}`);
  await ready(page, 'variant-picker');
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

  const choose = (index, value) =>
    page
      .getByRole('group', { name: new RegExp(`^${options[index].name}:`) })
      .locator('label', { hasText: value })
      .click();
  // Picks only what differs from the current variant, one option at a time, and waits for each
  // response: the next choice has to be made on the picker it brings back.
  const select = async (from, to) => {
    for (const [index, value] of to.options.entries()) {
      if (value === from.options[index]) continue;
      await choose(index, value);
      await expect(page.getByRole('radio', { name: value })).toBeChecked();
    }
    await expect(page.locator('[data-product-region="sku"]')).toContainText(to.sku);
    await expect(page.locator('[data-product-region="price"] .price__current')).toContainText(money(to.price));
  };
  const variantParam = () => new URL(page.url()).searchParams.get('variant');

  await select(initial, other);
  await expect.poll(variantParam).toMatch(/^\d+$/);
  const otherId = variantParam();

  await select(other, soldOut);
  await expect.poll(variantParam).not.toBe(otherId);
  const button = page.locator('[data-product-region="buy-buttons"]').getByRole('button', { name: 'Sold out' });
  await expect(button).toBeDisabled();
});

test('cart: add, change the quantity and remove in the drawer', async ({ page }) => {
  const { handle, title, variants } = product(HANDLES.cartProduct);
  const { price } = variants[0];

  await visit(page, `/products/${handle}`);
  await ready(page, 'product-form');
  await ready(page, 'cart-drawer');
  await page.locator('[data-product-region="buy-buttons"]').getByRole('button', { name: 'Add to cart' }).click();

  const drawer = page.locator('cart-drawer dialog');
  const lines = drawer.locator('[data-line-key]');
  const lineTotal = lines.locator('.cart-line__total .price__current');
  await expect(drawer).toBeVisible();
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText(title);
  await expect(page.locator('[data-cart-count]')).toHaveText('1');
  await expect(lineTotal).toContainText(money(price));

  await drawer.getByRole('button', { name: `Increase quantity of ${title}` }).click();
  await expect(lineTotal).toContainText(money(price, 2));

  await drawer.getByRole('button', { name: `Remove ${title}` }).click();
  await expect(lines).toHaveCount(0);
  await expect(drawer.getByRole('link', { name: 'Continue shopping' })).toBeVisible();
  await expect(page.locator('[data-cart-count]')).toBeHidden();
});

test('search: suggestions while typing, then the results page', async ({ page }) => {
  const { title } = product(HANDLES.searchProduct);

  await visit(page, '/');
  await ready(page, 'predictive-search');
  if (isPhone()) await page.locator('[data-search-toggle]').click();
  const input = page.getByRole('combobox', { name: 'Search' });
  await input.pressSequentially(SEARCH_TERM);
  await expect(page.getByRole('listbox').getByRole('option').filter({ hasText: title })).toBeVisible();

  await input.press('Enter');
  await expect(page).toHaveURL((url) => url.pathname === '/search' && url.searchParams.get('q') === SEARCH_TERM);
  await expect(page.getByRole('main').getByRole('link', { name: title })).toBeVisible();
});

test('guide: the product shows its steps and links to the full guide', async ({ page }) => {
  const { handle, metafields } = product(HANDLES.guideProduct);
  const { fields } = guide(metafields.install_guide);

  await visit(page, `/products/${handle}`);
  const block = page.locator('.product__guide');
  await expect(block.getByRole('heading', { name: fields.title })).toBeVisible();
  await expect(block.locator('.install-guide__steps li')).toHaveText(fields.steps);

  await block.getByRole('link', { name: 'Open the full guide' }).click();
  await expect(page.getByRole('heading', { level: 1, name: fields.title })).toBeVisible();
});
