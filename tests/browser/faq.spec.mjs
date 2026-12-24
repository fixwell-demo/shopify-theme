import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, expectOrderedHeadings, expectTapHeight } from './helpers-layout.mjs';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/fixtures/faq.html');
});

const item = (page, index) => page.locator('.faq__item').nth(index);

test('only the first question starts open', async ({ page }) => {
  await expect(page.locator('.faq__item')).toHaveCount(6);
  await expect(item(page, 0)).toHaveJSProperty('open', true);
  await expect(page.locator('.faq__item[open]')).toHaveCount(1);
});

test('a question opens and closes by click', async ({ page }) => {
  const answer = item(page, 2).locator('.faq__answer');
  await expect(answer).toBeHidden();
  await item(page, 2).locator('summary').click();
  await expect(answer).toBeVisible();
  await item(page, 2).locator('summary').click();
  await expect(answer).toBeHidden();
});

test('a question opens and closes from the keyboard', async ({ page }) => {
  const summary = item(page, 1).locator('summary');
  const answer = item(page, 1).locator('.faq__answer');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(answer).toBeVisible();
  await page.keyboard.press('Space');
  await expect(answer).toBeHidden();
});

test('headings are ordered, targets are large enough and nothing scrolls sideways', async ({ page }, testInfo) => {
  await expectOrderedHeadings(page);
  await expectNoHorizontalScroll(page);
  if (testInfo.project.name === 'phone') await expectTapHeight(page.locator('.faq__question'));
});
