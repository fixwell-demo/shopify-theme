import { expect, test } from '@playwright/test';

const FIXTURE = '/tests/browser/fixtures/storefront-header.html';

// What sections/predictive-search.liquid renders for a fictional catalogue.
const SUGGESTIONS = `<div id="shopify-section-predictive-search" class="shopify-section">
  <div class="predictive-search" data-predictive-results data-result-count="1" data-announcement="1 suggestion available">
    <div id="predictive-search-listbox" role="listbox" aria-label="Search suggestions">
      <a id="predictive-search-product-1" class="predictive-search__option" href="#fuse" role="option"
        aria-selected="false" tabindex="-1">Ceramic fuse 13 A (pack of 10)</a>
    </div>
  </div>
</div>`;

const onlyOn = (project) => ({}, testInfo) => {
  test.skip(testInfo.project.name !== project, `${project} layout`);
};

const skipLink = (page) => page.getByRole('link', { name: 'Skip to content' });
const input = (page) => page.getByRole('combobox', { name: 'Search' });
const cartToggle = (page) => page.locator('[data-cart-toggle]');
const searchToggle = (page) => page.locator('[data-search-toggle]');
const menuTrigger = (page) => page.locator('[data-drawer-trigger]');
const menuDrawer = (page) => page.getByRole('dialog', { name: 'Menu' });
const cartDialog = (page) => page.locator('dialog.cart-drawer');
const panels = (page) => page.locator('.header__nav [data-panel-body]');
const plumbing = (page) => page.locator('.header__nav summary', { hasText: 'Plumbing' });

/** True when the element is what a pointer would hit at its own centre. */
const onTop = (locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });

const scrollWidth = (page) => page.evaluate(() => document.documentElement.scrollWidth);
const scrollY = (page) => page.evaluate(() => window.scrollY);
const focusInside = (locator) => locator.evaluate((element) => element.contains(document.activeElement));

async function boxes(locators) {
  const result = [];
  for (const locator of locators) {
    await expect(locator).toBeVisible();
    result.push({ ...(await locator.boundingBox()), name: await locator.evaluate((el) => el.outerHTML.slice(0, 80)) });
  }
  return result;
}

// One row: every box shares a vertical band, and no two boxes cover each other.
function expectOneRow(items, width) {
  const describe = JSON.stringify(items.map(({ name, x, y, width: w, height }) => ({ name, x, y, w, height })), null, 1);
  const bandTop = Math.max(...items.map((box) => box.y));
  const bandBottom = Math.min(...items.map((box) => box.y + box.height));
  expect(bandTop, `not in one row: ${describe}`).toBeLessThan(bandBottom);

  const sorted = [...items].sort((a, b) => a.x - b.x);
  for (const [index, box] of sorted.entries()) {
    expect(box.x, `off the left edge: ${box.name}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `off the right edge: ${box.name}`).toBeLessThanOrEqual(width + 0.5);
    const next = sorted[index + 1];
    if (next) expect(box.x + box.width, `${box.name} overlaps ${next.name}`).toBeLessThanOrEqual(next.x + 0.5);
  }
}

test.beforeEach(async ({ page }) => {
  await page.route('**/search/suggest*', (route) => route.fulfill({ contentType: 'text/html', body: SUGGESTIONS }));
  await page.goto(FIXTURE);
  await page.waitForFunction(() =>
    ['mega-menu', 'predictive-search', 'cart-drawer'].every((name) => customElements.get(name)),
  );
});

test('the skip link is the first stop, shows on focus and leads to the content', async ({ page }) => {
  await expect(skipLink(page)).not.toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(skipLink(page)).toBeFocused();
  await expect(skipLink(page)).toBeInViewport({ ratio: 1 });
  await expect.poll(() => onTop(skipLink(page))).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test.describe('desktop', () => {
  test.beforeEach(onlyOn('desktop'));

  for (const width of [1280, 1100, 1024, 990]) {
    test(`the header is a single row at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const items = await boxes([
        page.locator('.header__logo'),
        ...(await page.locator('.header__nav [data-top-item]').all()),
        input(page),
        page.locator('.header-search__form button[type="submit"]'),
        page.locator('shopify-account'),
        cartToggle(page),
      ]);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
      const bar = await page.locator('.header__bar').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(bar, 'the header bar overflows').toBeLessThanOrEqual(0);
      expectOneRow(items, width);
      expect(items.find((box) => box.name.includes('header-search-input')).width).toBeGreaterThanOrEqual(120);
    });
  }

  test('going to search closes an open panel and the suggestions are on top', async ({ page }) => {
    await plumbing(page).click();
    await expect(panels(page).first()).toBeVisible();
    await input(page).click();
    await input(page).pressSequentially('fu');

    const option = page.getByRole('option').first();
    await expect(option).toBeVisible();
    await expect(panels(page).first()).toBeHidden();
    expect(await onTop(option)).toBe(true);
  });

  test('tabbing from an open panel to search also leaves only the suggestions', async ({ page }) => {
    await plumbing(page).click();
    await input(page).focus();
    await page.keyboard.type('fu');

    const option = page.getByRole('option').first();
    await expect(option).toBeVisible();
    await expect(panels(page).first()).toBeHidden();
    expect(await onTop(option)).toBe(true);
  });

  test('opening the cart over an open panel puts the dialog on top with focus', async ({ page }) => {
    await plumbing(page).click();
    await expect(panels(page).first()).toBeVisible();
    await cartToggle(page).click();

    await expect(cartDialog(page)).toBeVisible();
    // Polled: the drawer slides in.
    await expect.poll(() => onTop(cartDialog(page))).toBe(true);
    expect(await focusInside(cartDialog(page))).toBe(true);
    await expect(panels(page).first()).toBeHidden();
  });
});

test.describe('phone', () => {
  test.beforeEach(onlyOn('phone'));

  const controls = (page) => [menuTrigger(page), searchToggle(page), cartToggle(page)];

  for (const width of [375, 320]) {
    test(`menu, search and cart share one row at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const items = await boxes(controls(page));
      for (const box of items) {
        expect(box.width, box.name).toBeGreaterThanOrEqual(44);
        expect(box.height, box.name).toBeGreaterThanOrEqual(44);
      }
      expectOneRow(await boxes([...controls(page), page.locator('.header__logo'), page.locator('shopify-account')]), width);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    });

    test(`the search panel fits and leaves the controls in place at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      const before = await boxes(controls(page));
      await searchToggle(page).click();
      await expect(input(page)).toBeFocused();
      await expect(input(page)).toBeInViewport({ ratio: 1 });
      expect(await boxes(controls(page))).toEqual(before);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);

      await input(page).pressSequentially('fu');
      const option = page.getByRole('option').first();
      await expect(option).toBeInViewport({ ratio: 1 });
      expect(await onTop(option)).toBe(true);
    });
  }

  test('the menu drawer, then Escape, then the cart drawer', async ({ page }) => {
    await menuTrigger(page).click();
    await expect(menuDrawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menuDrawer(page)).toBeHidden();

    await cartToggle(page).click();
    await expect(cartDialog(page)).toBeVisible();
    await expect(menuDrawer(page)).toBeHidden();
    await expect.poll(() => onTop(cartDialog(page))).toBe(true);
    expect(await focusInside(cartDialog(page))).toBe(true);

    await page.keyboard.press('Escape');
    await expect(cartDialog(page)).toBeHidden();
    await expect(cartToggle(page)).toBeFocused();
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  });

  test('opening the menu closes an open search panel', async ({ page }) => {
    await searchToggle(page).click();
    await expect(input(page)).toBeVisible();
    await menuTrigger(page).click();

    await expect(menuDrawer(page)).toBeVisible();
    await expect(input(page)).toBeHidden();
  });

  test('opening the menu by keyboard leaves nothing from search on top of it', async ({ page }) => {
    await searchToggle(page).click();
    await expect(input(page)).toBeVisible();
    await menuTrigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(menuDrawer(page)).toBeVisible();

    // Polled: the panel slides in.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const form = document.querySelector('.header-search__form').getBoundingClientRect();
          if (!form.height) return false;
          const hit = document.elementFromPoint(40, form.y + form.height / 2);
          return Boolean(hit.closest('.header-search__form'));
        }),
      )
      .toBe(false);
  });

  test('the page behind an open menu drawer does not scroll', async ({ page }) => {
    const wheel = async () => {
      await page.mouse.move(page.viewportSize().width - 10, 500);
      await page.mouse.wheel(0, 400);
    };
    // Control: the same gesture scrolls the page while the drawer is closed.
    await wheel();
    await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));

    await menuTrigger(page).click();
    await expect(menuDrawer(page)).toBeVisible();
    await wheel();
    // Scrolling from the wheel is asynchronous, so give it time to happen.
    await page.waitForTimeout(300);
    expect(await scrollY(page)).toBe(0);
  });
});
