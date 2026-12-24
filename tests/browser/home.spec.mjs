import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/fixtures/home.html');
});

test('shows the demo notice', async ({ page }) => {
  await expect(page.getByText('Fictional company, demo data')).toBeVisible();
});

test('shows four product cards in the grid', async ({ page }, testInfo) => {
  const cards = page.locator('.product-grid .product-card');
  await expect(cards).toHaveCount(4);
  const tops = await cards.evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().top));
  const firstRow = tops.filter((top) => top === tops[0]).length;
  expect(firstRow).toBe(testInfo.project.name === 'phone' ? 2 : 4);
});

test('the hero button is a comfortable tap target', async ({ page }) => {
  const box = await page.locator('.hero .button').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
});

test('does not scroll sideways', async ({ page }) => {
  // The configured width, not innerWidth: a mobile layout viewport grows to fit overflow.
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test('the first card link takes keyboard focus and shows an outline', async ({ page }) => {
  const link = page.locator('.product-card__link').first();
  for (let presses = 0; presses < 10; presses += 1) {
    await page.keyboard.press('Tab');
    if (await link.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(link).toBeFocused();
  await expect(link).toHaveCSS('outline-style', 'solid');
  await expect(link).toHaveCSS('outline-width', '2px');
});

test('clicking anywhere on a card follows its link', async ({ page }) => {
  await page.locator('.product-card__media').first().click({ force: true });
  await expect(page).toHaveURL(/#valve$/);
});

test('every image has an alt attribute', async ({ page }) => {
  await expect(page.locator('img')).toHaveCount(4);
  await expect(page.locator('img:not([alt])')).toHaveCount(0);
});
