// Runs against a real store, seeded from data/catalog.json. See README, "Deploy and smoke test".
import { expect, test } from '@playwright/test';
import { collection, collectionProducts, guide, HANDLES, money, product, SEARCH_TERM } from './catalog.mjs';
import { ready, visit } from './helpers.mjs';

test.skip(!process.env.SMOKE_BASE_URL, 'No store to test: set SMOKE_BASE_URL');

const isPhone = () => test.info().project.name === 'phone';

test('home: demo notice, noindex, hero, products and no sideways scroll', async ({ page }) => {
  await visit(page, '/');

  await expect(page.getByRole('note').filter({ hasText: 'Fictional company, demo data' })).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // A link, so that the placeholder cards of an unset collection do not count.
  await expect(page.locator('.product-card__link').first()).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test('collection: a vendor filter narrows the grid and "Clear all" restores it', async ({ page }) => {
  const products = collectionProducts(HANDLES.collection);
  const vendor = products[0].vendor;
  const matching = products.filter((item) => item.vendor === vendor).length;
  expect(matching, 'the collection needs more than one vendor').toBeLessThan(products.length);

  await visit(page, `/collections/${HANDLES.collection}`);
  await ready(page, 'facet-filters');
  await expect(page.getByRole('heading', { level: 1, name: collection(HANDLES.collection).title })).toBeVisible();
  const cards = page.locator('[data-facets-region="grid"] .product-card');
  await expect(cards).toHaveCount(products.length);

  if (isPhone()) await page.getByRole('button', { name: 'Filter and sort' }).click();
  // The parameter name is Shopify's; the group's label is set in the store's filter settings.
  const group = page.locator('[data-facet="filter.p.vendor"]');
  await group.locator('summary').click();
  await group.getByRole('checkbox', { name: vendor }).check();

  const vendorParams = () => new URL(page.url()).searchParams.getAll('filter.p.vendor');
  await expect(cards).toHaveCount(matching);
  await expect.poll(vendorParams).toEqual([vendor]);
  expect(new URL(page.url()).searchParams.has('section_id')).toBe(false);
  if (isPhone()) await page.getByRole('dialog').getByRole('button', { name: /^Show \d+ products?$/ }).click();

  await page.getByRole('link', { name: 'Clear all' }).click();
  await expect(cards).toHaveCount(products.length);
  await expect.poll(vendorParams).toEqual([]);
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
  const price = page.locator('[data-product-region="price"] .price__current');
  const sku = page.locator('[data-product-region="sku"]');

  await choose(0, other.options[0]);
  await expect(price).toContainText(money(other.price));
  await expect(sku).toContainText(other.sku);
  await expect(page).toHaveURL(/[?&]variant=\d+/);

  await choose(0, soldOut.options[0]);
  // The second choice must be made on the picker the first one brought back.
  await expect(page.getByRole('radio', { name: soldOut.options[0] })).toBeChecked();
  await expect(sku).not.toContainText(other.sku);
  await choose(1, soldOut.options[1]);
  await expect(sku).toContainText(soldOut.sku);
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
