import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectOrderedHeadings, expectTapHeight } from './helpers-layout.mjs';

const PAGE = '/tests/browser/fixtures/install-guide.html';
const BLOCK = '/tests/browser/fixtures/product-guide.html';
const GUIDE_URL = '/pages/guides/replacing-a-quarter-turn-tap-valve';

test.describe('the guide page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(PAGE);
  });

  test('shows the steps as an ordered list, with tools, difficulty and duration', async ({ page }) => {
    await expect(page.locator('ol.install-guide__steps > li')).toHaveCount(6);
    await expect(page.locator('ol.install-guide__steps')).toBeVisible();
    await expect(page.locator('.install-guide__tools > li')).toHaveCount(3);
    await expect(page.locator('.install-guide__meta .badge')).toHaveText('Easy');
    await expect(page.locator('.install-guide__meta')).toContainText('About 30 minutes');
  });

  test('marks the safety note', async ({ page }) => {
    const note = page.getByRole('note').filter({ hasText: 'Turn the water off' });
    await expect(note).toBeVisible();
  });

  test('lists the parts under ordered headings without horizontal scroll', async ({ page }) => {
    await expect(page.locator('.product-grid > li')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Open the full guide' })).toHaveCount(0);
    await expectOrderedHeadings(page);
    await expectNoHorizontalScroll(page);
  });
});

test.describe('the guide block on a product', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BLOCK);
  });

  test('links to the full guide', async ({ page }, testInfo) => {
    const link = page.getByRole('link', { name: 'Open the full guide' });
    await expect(link).toHaveAttribute('href', GUIDE_URL);
    if (testInfo.project.name === 'phone') await expectTapHeight(link);
  });

  test('keeps the steps behind a disclosure that works from the keyboard', async ({ page }, testInfo) => {
    const summary = page.locator('.install-guide__summary');
    const steps = page.locator('ol.install-guide__steps');
    await expect(steps.locator('> li')).toHaveCount(6);
    await expect(steps).toBeHidden();
    await summary.click();
    await expect(steps).toBeVisible();
    await summary.press('Enter');
    await expect(steps).toBeHidden();
    await summary.press('Space');
    await expect(steps).toBeVisible();
    if (testInfo.project.name === 'phone') await expectTapHeight(summary);
  });

  test('shows the safety note while the steps are closed, under ordered headings', async ({ page }) => {
    await expect(page.locator('.install-guide__safety[role="note"]')).toBeVisible();
    await expectOrderedHeadings(page);
    await page.locator('.install-guide__summary').click();
    await expectNoHorizontalScroll(page);
  });
});
