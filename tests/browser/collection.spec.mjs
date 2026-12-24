import { expect, test } from '@playwright/test';

const FIXTURE = '/tests/browser/fixtures/collection.html';
// The path the fixture's form and links point at, as Shopify would render them.
const COLLECTION = '/collections/plumbing-parts';
const isSection = (url) => url.pathname === COLLECTION && url.searchParams.has('section_id');

/** The regions the section rendering request would return for `url`. */
function sectionHtml(url) {
  const vendors = url.searchParams.getAll('filter.v.vendor');
  const inStock = url.searchParams.has('filter.v.availability');
  const sort = url.searchParams.get('sort_by') ?? 'manual';
  const count = vendors.length ? 2 : 6;
  const box = (name, value, checked) =>
    `<label class="facets__option"><input type="checkbox" name="${name}" value="${value}"${checked ? ' checked' : ''}><span>${value}</span></label>`;
  const price = (name) =>
    `<input class="field__input" type="number" name="${name}" value="${url.searchParams.has(name) ? Number(url.searchParams.get(name)).toFixed(2) : ''}">`;
  const card = (index) =>
    `<li><article class="product-card"><h3 class="product-card__title"><a class="product-card__link" href="${COLLECTION}/products/part-${index}">Part ${index}</a></h3></article></li>`;

  return `<div class="shopify-section">
    <p data-facets-region="count">${count} products</p>
    <div data-facets-region="groups">
      <div data-facet="sort"><label for="Facets-sort">Sort by</label><select class="field__input" id="Facets-sort" name="sort_by">
        <option value="manual"${sort === 'manual' ? ' selected' : ''}>Featured</option>
        <option value="price-ascending"${sort === 'price-ascending' ? ' selected' : ''}>Price, low to high</option>
      </select></div>
      <details class="facets__group" data-facet="filter.v.availability" open><summary class="facets__summary">Availability</summary>
        ${box('filter.v.availability', '1', inStock)}${box('filter.v.availability', '0', false)}
      </details>
      <details class="facets__group" data-facet="filter.v.vendor"><summary class="facets__summary">Brand</summary>
        ${['Northbay Brass', 'Harbour', 'Kestrel'].map((vendor) => box('filter.v.vendor', vendor, vendors.includes(vendor))).join('')}
      </details>
      <details class="facets__group" data-facet="filter.v.price"><summary class="facets__summary">Price</summary>
        ${price('filter.v.price.gte')}${price('filter.v.price.lte')}
      </details>
    </div>
    <span data-facets-region="show">Show ${count} products</span>
    <div data-facets-region="active">${inStock ? `<a class="active-facets__chip" href="${COLLECTION}">Remove filter: In stock</a>` : ''}</div>
    <div data-facets-region="grid"><h2 class="visually-hidden">Products</h2>
      <ul class="product-grid" role="list">${Array.from({ length: count }, (_, index) => card(index + 1)).join('')}</ul>
      <nav class="pagination"><a href="${url.pathname}${url.search}&amp;page=2">Next</a></nav>
    </div>
  </div>`;
}

let requests;

test.beforeEach(async ({ page }) => {
  requests = [];
  await page.route(isSection, (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    return route.fulfill({ contentType: 'text/html', body: sectionHtml(url) });
  });
  await page.goto(FIXTURE);
});

const cards = (page) => page.locator('[data-facets-region="grid"] .product-card');
const count = (page) => page.locator('[data-facets-region="count"]');

const openGroup = (page, label) => page.locator('summary', { hasText: label }).click();

test.describe('desktop', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop');
    await page.waitForFunction(() => customElements.get('facet-filters'));
  });

  test('shows the filters in a sidebar beside the grid', async ({ page }) => {
    const sidebar = await page.locator('[data-facets-sidebar]').boundingBox();
    const results = await page.locator('.facets-layout__results').boundingBox();
    expect(sidebar.x + sidebar.width).toBeLessThanOrEqual(results.x);
    await expect(page.getByRole('button', { name: 'Filter and sort' })).toBeHidden();
    await expect(page.locator('[data-facets-apply]')).toHaveClass(/visually-hidden/);
  });

  test('checking a filter swaps the grid, count and address, and keeps focus', async ({ page }) => {
    await openGroup(page, 'Brand');
    const harbour = page.getByRole('checkbox', { name: /Harbour/ });
    await harbour.check();

    await expect(cards(page)).toHaveCount(2);
    expect(requests[0].searchParams.getAll('filter.v.vendor')).toEqual(['Harbour']);
    expect(requests[0].searchParams.get('section_id')).toBe('main');
    expect(page.url()).toContain('filter.v.vendor=Harbour');
    expect(page.url()).not.toContain('section_id');
    await expect(count(page)).toHaveText('2 products');
    await expect(page.locator('#live-region')).toHaveText('2 products');
    await expect(harbour).toBeFocused();
    await expect(harbour).toBeChecked();
    // The group the visitor opened stays open although the response renders it closed.
    await expect(page.locator('details[data-facet="filter.v.vendor"]')).toHaveAttribute('open', '');
  });

  test('links in a swapped grid do not keep the section id of the request', async ({ page }) => {
    await openGroup(page, 'Brand');
    await page.getByRole('checkbox', { name: /Harbour/ }).check();
    await expect(cards(page)).toHaveCount(2);

    const next = page.locator('.pagination a');
    await expect(next).toHaveAttribute('href', /filter\.v\.vendor=Harbour/);
    await expect(next).toHaveAttribute('href', /page=2/);
    await expect(next).not.toHaveAttribute('href', /section_id/);
  });

  test('changing the sort order requests it', async ({ page }) => {
    await page.getByLabel('Sort by').focus();
    await page.getByLabel('Sort by').selectOption('price-ascending');
    await expect.poll(() => requests.at(-1)?.searchParams.get('sort_by')).toBe('price-ascending');
    await expect(page.getByLabel('Sort by')).toBeFocused();
  });

  test('typing a price applies it once, without disturbing the field', async ({ page }) => {
    await openGroup(page, 'Price');
    const from = page.locator('[name="filter.v.price.gte"]');
    await from.pressSequentially('5');
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0].searchParams.get('filter.v.price.gte')).toBe('5');
    expect(requests[0].searchParams.has('filter.v.price.lte')).toBe(false);
    await expect(page.locator('[data-facets-region="grid"]')).not.toHaveAttribute('aria-busy');
    // The response formats it as 5.00; the field being typed in must keep what was typed.
    await expect(from).toHaveValue('5');
    await expect(from).toBeFocused();
  });

  test('a chip removes its filter without a page load', async ({ page }) => {
    await page.evaluate(() => (window.stayed = true));
    await page.getByRole('link', { name: /Remove filter:\s*Availability/ }).click();

    await expect(page.locator('.active-facets__chip')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(COLLECTION);
    expect(requests).toHaveLength(1);
    expect(await page.evaluate(() => window.stayed)).toBe(true);
    await expect(page.locator('[data-facets-region="grid"]')).toBeFocused();
  });

  test('going back restores the previous grid', async ({ page }) => {
    // The fixture's own address is not the collection's, so start from a filtered one.
    await page.getByLabel('Sort by').selectOption('price-ascending');
    await expect.poll(() => requests.length).toBe(1);
    await openGroup(page, 'Brand');
    await page.getByRole('checkbox', { name: /Harbour/ }).check();
    await expect(cards(page)).toHaveCount(2);

    await page.goBack();

    await expect(cards(page)).toHaveCount(6);
    await expect(page.getByRole('checkbox', { name: /Harbour/ })).not.toBeChecked();
    await expect(page.getByLabel('Sort by')).toHaveValue('price-ascending');
  });

  test('a failed request falls back to loading the page', async ({ page }) => {
    await page.unroute(isSection);
    await page.route(
      (url) => url.pathname === COLLECTION,
      async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('section_id')) return route.fulfill({ status: 500 });
        const response = await route.fetch({ url: new URL(FIXTURE, url).href });
        return route.fulfill({ response });
      },
    );

    await page.getByLabel('Sort by').selectOption('price-ascending');

    await page.waitForURL((url) => url.pathname === COLLECTION && url.searchParams.get('sort_by') === 'price-ascending');
    expect(page.url()).not.toContain('section_id');
  });
});

test.describe('phone', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await page.waitForFunction(() => customElements.get('facet-filters'));
  });

  const opener = (page) => page.getByRole('button', { name: 'Filter and sort' });

  test('opens the filters in a dialog that fits the screen', async ({ page }) => {
    await expect(page.getByLabel('Sort by')).toBeHidden();
    await expect(opener(page)).toHaveAttribute('aria-expanded', 'false');

    await opener(page).click();

    const dialog = page.getByRole('dialog', { name: 'Filter and sort' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Sort by')).toBeVisible();
    await expect(opener(page)).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => (await dialog.boundingBox()).x).toBe(0);
    expect((await dialog.boundingBox()).width).toBeLessThanOrEqual(page.viewportSize().width);
  });

  test('applying a filter updates the button, and closing returns focus', async ({ page }) => {
    await opener(page).click();
    await openGroup(page, 'Brand');
    await page.getByRole('checkbox', { name: /Harbour/ }).check();

    const show = page.getByRole('button', { name: 'Show 2 products' });
    await expect(show).toBeVisible();
    await show.click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(opener(page)).toBeFocused();
    await expect(opener(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(cards(page)).toHaveCount(2);
  });

  test('Escape closes the dialog and returns focus', async ({ page }) => {
    await opener(page).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(opener(page)).toBeFocused();
  });

  test('moves the form back to the sidebar on a wide screen', async ({ page }) => {
    await opener(page).click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('[data-facets-sidebar] [data-facets-form]')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('does not scroll sideways', async ({ page }) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(page.viewportSize().width);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the form is inline with a submit button', async ({ page }) => {
    await expect(page.getByLabel('Sort by')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply filters' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Filter and sort' })).toBeHidden();
  });
});
