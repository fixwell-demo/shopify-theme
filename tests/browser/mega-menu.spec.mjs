import { expect, test } from '@playwright/test';

const FIXTURE = '/tests/browser/fixtures/mega-menu.html';

test.beforeEach(async ({ page }) => {
  await page.goto(FIXTURE);
});

test('does not scroll sideways', async ({ page }) => {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
});

test.describe('desktop bar', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'the bar exists from 990px');
  });

  const trigger = (page, name) => page.locator('.header__nav summary', { hasText: name });
  const panel = (page, name) => page.locator('.header__nav details', { has: page.locator('summary', { hasText: name }) }).locator('[data-panel-body]');

  test('opens one panel at a time, with its promo card', async ({ page }) => {
    await expect(trigger(page, 'Plumbing')).toHaveAttribute('aria-expanded', 'false');
    await trigger(page, 'Plumbing').click();
    await expect(trigger(page, 'Plumbing')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page, 'Plumbing')).toBeVisible();
    await expect(page.getByText('Stop the drip')).toBeVisible();
    const box = await panel(page, 'Plumbing').boundingBox();
    expect(box.width).toBe(page.viewportSize().width);

    await trigger(page, 'Electrical').click();
    await expect(panel(page, 'Electrical')).toBeVisible();
    await expect(panel(page, 'Plumbing')).toBeHidden();
    await expect(trigger(page, 'Plumbing')).toHaveAttribute('aria-expanded', 'false');
  });

  test('Escape closes the panel and returns focus to its trigger', async ({ page }) => {
    await trigger(page, 'Plumbing').click();
    await panel(page, 'Plumbing').getByRole('link', { name: 'Basin taps' }).focus();
    await page.keyboard.press('Escape');
    await expect(panel(page, 'Plumbing')).toBeHidden();
    await expect(trigger(page, 'Plumbing')).toBeFocused();
    await expect(trigger(page, 'Plumbing')).toHaveAttribute('aria-expanded', 'false');
  });

  test('stays open on a click inside and closes on a click outside', async ({ page }) => {
    await trigger(page, 'Plumbing').click();
    await page.getByText('Washers and valves').click();
    await expect(panel(page, 'Plumbing')).toBeVisible();
    await page.mouse.click(5, page.viewportSize().height - 5);
    await expect(panel(page, 'Plumbing')).toBeHidden();
  });

  test('arrow, Home and End keys move between top-level items', async ({ page }) => {
    await trigger(page, 'Plumbing').focus();
    await page.keyboard.press('ArrowRight');
    await expect(trigger(page, 'Electrical')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('.header__nav a', { hasText: 'Sale' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(trigger(page, 'Plumbing')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Home');
    await expect(trigger(page, 'Plumbing')).toBeFocused();
  });

  test('ArrowDown enters the open panel and tabbing past its last link closes it', async ({ page }) => {
    await trigger(page, 'Plumbing').focus();
    await page.keyboard.press('Enter');
    await expect(panel(page, 'Plumbing')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(panel(page, 'Plumbing').getByRole('link', { name: 'All Plumbing' })).toBeFocused();

    await panel(page, 'Plumbing').getByRole('link', { name: 'See the parts' }).focus();
    await expect(panel(page, 'Plumbing')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(trigger(page, 'Electrical')).toBeFocused();
    await expect(panel(page, 'Plumbing')).toBeHidden();
  });
});

test.describe('phone drawer', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the drawer exists below 990px');
  });

  const menu = (page) => page.locator('[data-drawer-trigger]');
  const drawer = (page) => page.getByRole('dialog', { name: 'Menu' });

  test('replaces the bar with a menu button of at least 44px', async ({ page }) => {
    await expect(page.locator('.header__nav')).toBeHidden();
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toHaveAccessibleName('Menu');
    const box = await menu(page).boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test('opens a locked drawer with accordions, and Escape returns focus', async ({ page }) => {
    await menu(page).click();
    await expect(drawer(page)).toBeVisible();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer(page).getByRole('button', { name: 'Close menu' })).toBeFocused();
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');

    await expect(drawer(page).getByRole('link', { name: 'Basin taps' })).toBeHidden();
    await drawer(page).locator('summary', { hasText: 'Plumbing' }).click();
    await expect(drawer(page).getByRole('link', { name: 'Basin taps' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer(page)).toBeHidden();
    await expect(menu(page)).toBeFocused();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  });

  test('keeps focus inside the drawer', async ({ page }) => {
    await menu(page).click();
    const close = drawer(page).getByRole('button', { name: 'Close menu' });
    await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(drawer(page).getByRole('link', { name: 'Sale' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
  });

  test('closes from the close button and from the backdrop', async ({ page }) => {
    await menu(page).click();
    await drawer(page).getByRole('button', { name: 'Close menu' }).click();
    await expect(drawer(page)).toBeHidden();
    await expect(menu(page)).toBeFocused();

    await menu(page).click();
    await expect(drawer(page)).toBeVisible();
    await page.mouse.click(page.viewportSize().width - 10, 400);
    await expect(drawer(page)).toBeHidden();
    await expect(menu(page)).toBeFocused();
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the menus still open, and the drawer closes again', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'desktop') {
      await page.locator('.header__nav summary', { hasText: 'Plumbing' }).click();
      await expect(page.locator('#header-panel-header-1')).toBeVisible();
      return;
    }
    const trigger = page.locator('[data-drawer-trigger]');
    await trigger.click();
    await expect(page.locator('[data-drawer-panel]')).toBeVisible();
    await trigger.click();
    await expect(page.locator('[data-drawer-panel]')).toBeHidden();
  });
});
