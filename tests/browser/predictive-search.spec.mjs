import { expect, test } from '@playwright/test';

const option = (id, href, content) =>
  `<a id="${id}" class="predictive-search__option" href="${href}" role="option" aria-selected="false" tabindex="-1">${content}</a>`;

const product = (index, title, price) =>
  option(
    `predictive-search-product-${index}`,
    `#product-${index}`,
    `<span class="predictive-search__image"></span><span class="predictive-search__title">${title}</span>
     <span class="price"><span class="price__current">${price}</span></span>`,
  );

const group = (name, label, options) =>
  `<div role="group" aria-labelledby="predictive-search-${name}">
     <div id="predictive-search-${name}" class="predictive-search__heading" role="presentation">${label}</div>
     ${options}
   </div>`;

// What sections/predictive-search.liquid renders for a fictional catalogue.
const SECTION = `<div id="shopify-section-predictive-search" class="shopify-section">
  <div class="predictive-search" data-predictive-results data-result-count="5" data-announcement="5 suggestions available">
    <div id="predictive-search-listbox" role="listbox" aria-label="Search suggestions">
      ${group('products', 'Products', [
        product(1, 'Ceramic fuse 13 A (pack of 10)', '$4.20'),
        product(2, 'Cartridge fuse 3 A (pack of 10)', '$3.80'),
        product(3, 'Consumer unit fuse carrier with an unusually long product title to wrap', '$12.00'),
      ].join(''))}
      ${group('collections', 'Collections', option('predictive-search-collection-1', '#collection', 'Fuses'))}
      ${group('pages', 'Pages', option('predictive-search-page-1', '#page', 'Changing a fuse'))}
      ${option('predictive-search-all', '/search?q=fuse', 'Search for “fuse”')}
    </div>
  </div>
</div>`;

const input = (page) => page.getByRole('combobox', { name: 'Search' });
const listbox = (page) => page.getByRole('listbox');

async function mockSuggest(page, response = { contentType: 'text/html', body: SECTION }) {
  const requests = [];
  await page.route('**/search/suggest*', (route) => {
    requests.push(new URL(route.request().url()));
    return route.fulfill(response);
  });
  return requests;
}

async function openSearch(page) {
  const toggle = page.locator('[data-search-toggle]');
  if (test.info().project.name === 'phone') await toggle.click();
  await expect(input(page)).toBeVisible();
}

async function typeFuse(page) {
  await input(page).pressSequentially('fu');
  await input(page).pressSequentially('se');
  await expect(listbox(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/fixtures/predictive-search.html');
});

test('quick typing sends one request and shows the options', async ({ page }) => {
  const requests = await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);

  await expect(page.getByRole('option')).toHaveCount(6);
  await expect(input(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(input(page)).toHaveAttribute('aria-controls', 'predictive-search-listbox');
  expect(requests).toHaveLength(1);
  expect(requests[0].searchParams.get('q')).toBe('fuse');
  expect(requests[0].searchParams.get('section_id')).toBe('predictive-search');
  expect(requests[0].searchParams.get('resources[type]')).toBe('query,product,collection,page');
});

test('one character sends no request', async ({ page }) => {
  const requests = await mockSuggest(page);
  await openSearch(page);
  await input(page).pressSequentially('f');
  // Longer than the debounce delay: there is nothing on screen to wait for.
  await page.waitForTimeout(500);
  expect(requests).toHaveLength(0);
  await expect(input(page)).toHaveAttribute('aria-expanded', 'false');
});

test('announces the number of results', async ({ page }) => {
  await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);
  await expect(page.locator('#live-region')).toHaveText('5 suggestions available');
});

test('arrow keys move the active option and wrap, Enter follows it', async ({ page }) => {
  await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);

  await page.keyboard.press('ArrowUp');
  await expect(input(page)).toHaveAttribute('aria-activedescendant', 'predictive-search-all');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(input(page)).toHaveAttribute('aria-activedescendant', 'predictive-search-product-2');
  await expect(page.locator('#predictive-search-product-2')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[aria-selected="true"]')).toHaveCount(1);

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#product-2$/);
});

test('clicking a result follows its link', async ({ page }) => {
  await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);
  await page.getByRole('option', { name: 'Changing a fuse' }).click();
  await expect(page).toHaveURL(/#page$/);
});

test('Escape closes the list and the same query comes from the cache', async ({ page }) => {
  const requests = await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);

  await page.keyboard.press('Escape');
  await expect(listbox(page)).toBeHidden();
  await expect(input(page)).toHaveValue('fuse');
  await expect(input(page)).toHaveAttribute('aria-expanded', 'false');

  await input(page).fill('FUSE ');
  await expect(listbox(page)).toBeVisible();
  expect(requests).toHaveLength(1);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(input(page)).toHaveValue('');
});

test('Escape before the response arrives keeps the list closed', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/search/suggest*', async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/html', body: SECTION }).catch(() => {});
  });
  await openSearch(page);
  const sent = page.waitForRequest('**/search/suggest*');
  await input(page).pressSequentially('fuse');
  await sent;
  await expect(page.locator('predictive-search')).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Escape');
  release();
  await expect(page.locator('predictive-search')).not.toHaveAttribute('aria-busy');
  await expect(listbox(page)).toBeHidden();
});

test('shortening the query clears the list', async ({ page }) => {
  await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);
  await input(page).fill('f');
  await expect(listbox(page)).toBeHidden();
  await expect(page.getByRole('option', { includeHidden: true })).toHaveCount(0);
});

test('a click outside closes the list', async ({ page }) => {
  await mockSuggest(page);
  await openSearch(page);
  await typeFuse(page);
  await page.mouse.click(5, page.viewportSize().height - 5);
  await expect(listbox(page)).toBeHidden();
});

test('a rate limited request leaves the form working', async ({ page }) => {
  const requests = await mockSuggest(page, { status: 429, headers: { 'Retry-After': '10' }, body: '' });
  await page.route('**/search?*', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Results</h1>' }));
  await openSearch(page);
  const response = page.waitForResponse('**/search/suggest*');
  await input(page).pressSequentially('fuse');
  await response;
  await expect(page.locator('predictive-search')).not.toHaveAttribute('aria-busy');
  await expect(listbox(page)).toBeHidden();
  expect(requests).toHaveLength(1);

  await input(page).press('Enter');
  await expect(page).toHaveURL(/\/search\?q=fuse$/);
});

test('phone: the toggle opens a panel that fits the screen', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'phone layout only');
  await mockSuggest(page);
  const toggle = page.locator('[data-search-toggle]');
  const box = await toggle.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expect(input(page)).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(input(page)).toBeFocused();
  await typeFuse(page);

  const list = await listbox(page).boundingBox();
  expect(list.x).toBeGreaterThanOrEqual(0);
  expect(list.x + list.width).toBeLessThanOrEqual(page.viewportSize().width);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});

test('desktop: the input is always visible and there is no toggle', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop layout only');
  await expect(input(page)).toBeVisible();
  await expect(page.locator('[data-search-toggle]')).toBeHidden();
  await expect(page.locator('[data-search-fallback]')).toBeHidden();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('there is still a way to search', async ({ page }, testInfo) => {
    await page.route('**/search*', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Results</h1>' }));
    await page.goto('/tests/browser/fixtures/predictive-search.html');
    if (testInfo.project.name === 'phone') {
      await page.getByRole('link', { name: 'Search' }).click();
      await expect(page).toHaveURL(/\/search$/);
    } else {
      await input(page).fill('fuse');
      await input(page).press('Enter');
      await expect(page).toHaveURL(/\/search\?q=fuse$/);
    }
  });
});
