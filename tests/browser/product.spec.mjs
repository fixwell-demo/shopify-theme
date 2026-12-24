import { expect, test } from '@playwright/test';

const FIXTURE = '/tests/browser/fixtures/product.html';
const SECTION_REQUEST = /\/products\/tap-valve\?/;

const SIZES = { 11: '1/2 in', 12: '3/4 in' };
const FINISHES = { 21: 'Chrome', 22: 'Brass' };
const VARIANTS = {
  '11,21': { id: 1001, price: '$8.50', sku: 'FW-TV-12-CH', media: '501', available: true },
  '11,22': { id: 1002, price: '$9.20', sku: 'FW-TV-12-BR', media: '502', available: true },
  '12,21': { id: 1003, price: '$10.40', sku: 'FW-TV-34-CH', media: '501', available: true },
  '12,22': { id: 1004, price: '$11.10', sku: 'FW-TV-34-BR', media: '502', available: false },
};

// The regions the section would render for one combination, taken from the fixture's own markup.
async function sectionResponse(page, key) {
  const [size, finish] = key.split(',');
  const variant = VARIANTS[key];
  return page.evaluate(
    ({ size, finish, variant, names }) => {
      const copy = document.querySelector('[data-product-section]').cloneNode(true);
      const region = (name) => copy.querySelector(`[data-product-region="${name}"]`);
      for (const input of copy.querySelectorAll('input[type="radio"]')) {
        input.toggleAttribute('checked', [size, finish].includes(input.dataset.optionValueId));
      }
      const legends = copy.querySelectorAll('.variant-picker__selected');
      legends[0].textContent = names[0];
      legends[1].textContent = names[1];
      region('price').querySelector('.price__current').textContent = variant.price;
      region('sku').querySelector('td').textContent = variant.sku;
      for (const item of region('media').querySelectorAll('[data-media-id]')) {
        item.toggleAttribute('hidden', item.dataset.mediaId !== variant.media);
      }
      region('buy-buttons').querySelector('input').setAttribute('value', String(variant.id));
      for (const button of copy.querySelectorAll('[data-add-to-cart], [data-sticky-button]')) {
        button.toggleAttribute('disabled', !variant.available);
        button.textContent = variant.available ? 'Add to cart' : 'Sold out';
      }
      region('sticky').querySelector('.sticky-atc__variant').textContent = names.join(' / ');
      return copy.outerHTML;
    },
    { size, finish, variant, names: [SIZES[size], FINISHES[finish]] },
  );
}

async function mockSections(page) {
  const requests = [];
  await page.route(SECTION_REQUEST, async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const body = await sectionResponse(page, url.searchParams.get('option_values'));
    await route.fulfill({ contentType: 'text/html', body });
  });
  return requests;
}

const pill = (page, name) => page.locator('.variant-picker__pill', { hasText: name });
const mainButton = (page) => page.locator('[data-add-to-cart]');
const price = (page) => page.locator('[data-product-region="price"]');
const sticky = (page) => page.locator('sticky-add-to-cart');

test.beforeEach(async ({ page }) => {
  await page.goto(FIXTURE);
  await page.waitForFunction(() => customElements.get('variant-picker') && customElements.get('sticky-add-to-cart'));
});

test('choosing a value swaps the regions, updates the URL and keeps focus', async ({ page }) => {
  const requests = await mockSections(page);
  await page.evaluate(() => {
    document.addEventListener('variant:changed', (event) => (window.changed = event.detail));
  });
  await pill(page, '3/4 in').click();

  await expect(price(page)).toContainText('$10.40');
  expect(requests).toHaveLength(1);
  expect(requests[0].search).toContain('option_values=12,21');
  expect(requests[0].searchParams.get('section_id')).toBe('main');
  await expect(page).toHaveURL(/[?&]variant=1003/);
  await expect(page.locator('[data-variant-id]')).toHaveValue('1003');
  await expect(page.locator('#option-main-12')).toBeFocused();
  await expect(page.locator('#option-main-12')).toBeChecked();
  await expect(page.locator('[data-product-region="sku"]')).toContainText('FW-TV-34-CH');
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.locator('#live-region')).toHaveText('$10.40, In stock');
  expect(await page.evaluate(() => window.changed)).toEqual({ variantId: '1003', available: true });
});

test('arrow keys move between values', async ({ page }) => {
  await mockSections(page);
  await page.locator('#option-main-11').focus();
  await page.keyboard.press('ArrowRight');
  await expect(price(page)).toContainText('$10.40');
  await expect(page.locator('#option-main-12')).toBeFocused();
});

test('a sold-out combination disables the button', async ({ page }) => {
  await mockSections(page);
  await pill(page, '3/4 in').click();
  await expect(price(page)).toContainText('$10.40');
  await pill(page, 'Brass').click();

  await expect(mainButton(page)).toHaveText('Sold out');
  await expect(mainButton(page)).toBeDisabled();
  await expect(page.locator('[data-media-id="502"]')).toBeVisible();
});

test('the button cannot be pressed while the next variant is loading', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(SECTION_REQUEST, async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/html', body: await sectionResponse(page, '12,21') });
  });
  await pill(page, '3/4 in').click();
  await expect(mainButton(page)).toBeDisabled();
  release();
  await expect(mainButton(page)).toBeEnabled();
});

test('a submit made while the next variant is loading adds nothing', async ({ page }) => {
  let adds = 0;
  await page.route('**/cart/add.js', (route) => {
    adds += 1;
    return route.fulfill({ contentType: 'application/json', body: '{"items":[],"sections":{}}' });
  });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(SECTION_REQUEST, async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/html', body: await sectionResponse(page, '12,21') });
  });
  await pill(page, '3/4 in').click();
  await expect(mainButton(page)).toBeDisabled();

  // Enter in the quantity field submits without going through the disabled button.
  await page.evaluate(() => document.getElementById('product-form-main').requestSubmit());
  release();
  await expect(mainButton(page)).toBeEnabled();
  expect(adds).toBe(0);
  expect(page.url()).toContain('product.html');
});

test('the sticky bar stays hidden while the main button is still below the fold', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 320 });
  await page.reload();
  await expect(mainButton(page)).not.toBeInViewport();
  await expect(sticky(page)).toBeHidden();
});

test('a failed request leaves the page as it was and says so', async ({ page }) => {
  await page.route(SECTION_REQUEST, (route) => route.fulfill({ status: 500, body: 'no' }));
  await pill(page, '3/4 in').click();

  await expect(page.locator('#live-region')).toHaveText('Could not load that option. Please try again.');
  await expect(price(page)).toContainText('$8.50');
  await expect(mainButton(page)).toHaveText('Add to cart');
  await expect(mainButton(page)).toBeEnabled();
  await expect(page.locator('#option-main-11')).toBeChecked();
  await expect(page).not.toHaveURL(/variant=/);
});

test('thumbnails work from the keyboard', async ({ page }) => {
  const second = page.getByRole('button', { name: 'Show image 2 of 2' });
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('[data-media-id="502"]')).toBeVisible();
  await expect(page.locator('[data-media-id="501"]')).toBeHidden();
});

test('quantity buttons step the value but not below one', async ({ page }) => {
  const input = page.getByLabel('Quantity', { exact: true });
  await page.getByRole('button', { name: 'Increase quantity' }).click();
  await expect(input).toHaveValue('2');
  const less = page.getByRole('button', { name: 'Decrease quantity' });
  await less.click();
  await less.click();
  await expect(input).toHaveValue('1');
});

test('the sticky bar appears past the main button and submits the main form', async ({ page }) => {
  await page.route('**/cart/add.js', (route) =>
    route.fulfill({ status: 422, contentType: 'application/json', body: '{"description":"Demo stock limit"}' }),
  );
  await mainButton(page).scrollIntoViewIfNeeded();
  await expect(sticky(page)).toBeHidden();

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(sticky(page)).toBeVisible();
  expect(await page.evaluate(() => parseFloat(document.body.style.paddingBottom))).toBeGreaterThan(0);

  await page.evaluate(() => {
    document.getElementById('product-form-main').addEventListener('submit', (event) => {
      window.submitter = event.submitter.textContent.trim();
    });
  });
  await sticky(page).getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('[data-product-form-error]')).toHaveText('Demo stock limit');
  expect(await page.evaluate(() => window.submitter)).toBe('Add to cart');

  await mainButton(page).scrollIntoViewIfNeeded();
  await expect(sticky(page)).toBeHidden();
});

test('the specification rows have row headers', async ({ page }) => {
  await expect(page.locator('.product-specifications__table th[scope="row"]')).toHaveCount(5);
});

test('lays out in columns on desktop and stacked on phones', async ({ page }, testInfo) => {
  const media = await page.locator('.product__media').boundingBox();
  const info = await page.locator('.product__info').boundingBox();
  if (testInfo.project.name === 'phone') {
    expect(info.y).toBeGreaterThanOrEqual(media.y + media.height);
  } else {
    expect(info.x).toBeGreaterThanOrEqual(media.x + media.width);
  }
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
  for (const box of await page.locator('.variant-picker__pill').evaluateAll((pills) => pills.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});
