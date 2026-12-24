import { expect, test } from '@playwright/test';

const PRODUCTS = {
  '101:a': { title: 'Quarter-turn tap valve 1/2 in', price: 8.5 },
  '201:b': { title: 'Washing machine inlet hose 1.5 m', price: 11.9 },
  '301:c': { title: 'Ceramic fuse 13 A (pack of 10)', price: 4.2 },
};

const money = (value) => `$${value.toFixed(2)}`;

// Stands in for the dialog that sections/cart-drawer.liquid renders for these lines.
function drawerHtml(lines) {
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const items = `${count} ${count === 1 ? 'item' : 'items'}`;
  const total = money(lines.reduce((sum, line) => sum + line.quantity * PRODUCTS[line.key].price, 0));

  const rows = lines
    .map((line, index) => {
      const { title, price } = PRODUCTS[line.key];
      return `
        <li class="cart-line" data-line-key="${line.key}">
          <div class="cart-line__media"></div>
          <div class="cart-line__details">
            <a class="cart-line__title" href="#part">${title}</a>
            <p class="cart-line__meta">${money(price)} each</p>
          </div>
          <div class="cart-line__actions">
            <label class="visually-hidden" for="Quantity-drawer-${index}">Quantity of ${title}</label>
            <div class="cart-line__stepper">
              <button class="button button--icon button--secondary" type="button" data-cart-control="decrease"
                aria-label="Decrease quantity of ${title}" ${line.quantity <= 1 ? 'disabled' : ''}>-</button>
              <input class="field__input cart-line__quantity" id="Quantity-drawer-${index}" type="number"
                value="${line.quantity}" min="0" step="1" data-cart-control="quantity">
              <button class="button button--icon button--secondary" type="button" data-cart-control="increase"
                aria-label="Increase quantity of ${title}">+</button>
            </div>
            <button class="button button--icon cart-line__remove" type="button" data-cart-control="remove"
              aria-label="Remove ${title}">x</button>
            <span class="cart-line__total">${money(price * line.quantity)}</span>
          </div>
        </li>`;
    })
    .join('');

  return `
    <div class="shopify-section">
      <cart-drawer data-item-count="${count}" data-toggle-label="Cart, ${items}"
        data-announcement="Cart updated, ${items}"
        data-error-message="The cart could not be updated. Please try again.">
        <dialog class="drawer cart-drawer" aria-labelledby="CartDrawerTitle" scroll-lock>
          <div class="cart-drawer__content" data-cart-drawer-content>
            <div class="drawer__header">
              <h2 class="cart-drawer__title" id="CartDrawerTitle" tabindex="-1">Cart <span>(${items})</span></h2>
              <button class="button button--icon" type="button" aria-label="Close cart" data-cart-close>x</button>
            </div>
            <p class="cart-drawer__error" role="alert" data-cart-drawer-error hidden></p>
            <div class="drawer__body">
              ${count ? `<ul class="cart-lines" role="list">${rows}</ul>` : '<p>Your cart is empty.</p><a class="button button--primary" href="#all">Continue shopping</a>'}
            </div>
            ${
              count
                ? `<div class="drawer__footer cart-drawer__footer"><p class="cart-drawer__subtotal"><span>Subtotal</span><span>${total}</span></p>
                   <form action="/cart" method="post"><button class="button button--primary cart-drawer__checkout" type="submit" name="checkout">Checkout</button></form></div>`
                : ''
            }
          </div>
          <p class="visually-hidden" aria-live="polite" data-cart-drawer-status></p>
        </dialog>
      </cart-drawer>
    </div>`;
}

const INITIAL = [
  { key: '101:a', quantity: 1 },
  { key: '201:b', quantity: 1 },
];

const sections = (lines) => ({ 'cart-drawer': drawerHtml(lines) });

/** A cart behind the two Ajax endpoints; `requests` records what the theme sent. */
async function mockCart(page) {
  let lines = INITIAL.map((line) => ({ ...line }));
  const requests = [];

  await page.route('**/cart/add.js', async (route) => {
    const body = route.request().postDataJSON();
    requests.push({ url: new URL(route.request().url()).pathname, body });
    lines.push({ key: '301:c', quantity: body.items[0].quantity });
    await route.fulfill({ json: { items: [], sections: sections(lines) } });
  });
  await page.route('**/cart/change.js', async (route) => {
    const body = route.request().postDataJSON();
    requests.push({ url: new URL(route.request().url()).pathname, body });
    lines = lines
      .map((line) => (line.key === body.id ? { ...line, quantity: body.quantity } : line))
      .filter((line) => line.quantity > 0);
    await route.fulfill({ json: { items: [], sections: sections(lines) } });
  });

  return requests;
}

const reject = (page, path, description) =>
  page.route(path, (route) =>
    route.fulfill({ status: 422, json: { status: 422, message: 'Cart Error', description } }),
  );

const drawer = (page) => page.getByRole('dialog');
const toggle = (page) => page.locator('[data-cart-toggle]');
const lines = (page) => drawer(page).locator('[data-line-key]');
const badge = (page) => page.locator('[data-cart-count]');
const quantityOf = (page, key) => page.locator(`[data-line-key="${key}"] input`);

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/browser/fixtures/cart-drawer.html');
  // The fixture leaves the drawer empty so the line markup lives in one place.
  await page.evaluate((html) => {
    const next = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-cart-drawer-content]');
    document.querySelector('[data-cart-drawer-content]').replaceWith(next);
  }, drawerHtml(INITIAL));
  await expect(toggle(page)).toHaveAttribute('aria-haspopup', 'dialog');
  await page.waitForFunction(() => customElements.get('product-form'));
});

test('the toggle opens the drawer and Escape returns focus to it', async ({ page }) => {
  await toggle(page).click();
  await expect(drawer(page)).toBeVisible();
  await expect(lines(page)).toHaveCount(2);

  await page.keyboard.press('Escape');
  await expect(drawer(page)).toBeHidden();
  await expect(toggle(page)).toBeFocused();
});

test('the close button and the backdrop close the drawer', async ({ page }) => {
  await toggle(page).click();
  await page.getByRole('button', { name: 'Close cart' }).click();
  await expect(drawer(page)).toBeHidden();

  // On a phone the panel fills the screen, so there is no backdrop to press.
  if (test.info().project.name === 'phone') return;
  await toggle(page).click();
  await expect(drawer(page)).toBeVisible();
  await page.mouse.click(20, 300);
  await expect(drawer(page)).toBeHidden();
});

test('adding a product posts JSON and opens the drawer with the new line', async ({ page }) => {
  const requests = await mockCart(page);
  const add = page.getByRole('button', { name: 'Add to cart' });
  await add.click();

  await expect(drawer(page)).toBeVisible();
  await expect(lines(page)).toHaveCount(3);
  await expect(badge(page)).toHaveText('3');
  await expect(page.locator('[data-cart-toggle-label]')).toHaveText('Cart, 3 items');
  await expect(page.locator('[data-cart-drawer-status]')).toHaveText('Cart updated, 3 items');
  expect(requests).toEqual([
    { url: '/cart/add.js', body: { items: [{ id: '301', quantity: 1 }], sections: ['cart-drawer'] } },
  ]);

  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(add).toBeEnabled();
});

test('a button outside the product form element also adds through the drawer', async ({ page }) => {
  await mockCart(page);
  await page.getByRole('button', { name: 'Quick add' }).click();

  await expect(drawer(page)).toBeVisible();
  await expect(lines(page)).toHaveCount(3);
});

test('the add button is busy while the request runs', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let posts = 0;
  await page.route('**/cart/add.js', async (route) => {
    posts += 1;
    await held;
    await route.fulfill({ json: { items: [], sections: sections(INITIAL) } });
  });
  const add = page.getByRole('button', { name: 'Add to cart' });
  await add.click();

  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute('aria-busy', 'true');
  await page.getByLabel('Quantity', { exact: true }).press('Enter');
  release();
  await expect(drawer(page)).toBeVisible();
  expect(posts).toBe(1);
});

test('a refused add shows the reason and keeps the drawer closed', async ({ page }) => {
  await reject(page, '**/cart/add.js', 'All 4 Ceramic fuses are in your cart.');
  await page.getByRole('button', { name: 'Add to cart' }).click();

  await expect(page.locator('[data-product-form-error]')).toHaveText('All 4 Ceramic fuses are in your cart.');
  await expect(page.locator('#live-region')).toHaveText('All 4 Ceramic fuses are in your cart.');
  await expect(drawer(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();
});

test('a lost connection shows the translated message', async ({ page }) => {
  await page.route('**/cart/add.js', (route) => route.abort());
  await page.getByRole('button', { name: 'Add to cart' }).click();

  await expect(page.locator('[data-product-form-error]')).toHaveText(
    'The cart could not be updated. Please try again.',
  );
});

test('changing and removing lines updates the drawer and the count', async ({ page }) => {
  const requests = await mockCart(page);
  await toggle(page).click();

  const increase = page.getByRole('button', { name: 'Increase quantity of Quarter-turn' });
  await increase.click();
  await expect(quantityOf(page, '101:a')).toHaveValue('2');
  await expect(increase).toBeFocused();
  await expect(badge(page)).toHaveText('3');
  expect(requests.at(-1)).toEqual({
    url: '/cart/change.js',
    body: { id: '101:a', quantity: 2, sections: ['cart-drawer'] },
  });

  await quantityOf(page, '101:a').fill('4');
  await quantityOf(page, '101:a').press('Enter');
  await expect(badge(page)).toHaveText('5');
  expect(requests.at(-1).body.quantity).toBe(4);

  await page.getByRole('button', { name: 'Remove Quarter-turn' }).click();
  await expect(lines(page)).toHaveCount(1);
  expect(requests.at(-1).body).toEqual({ id: '101:a', quantity: 0, sections: ['cart-drawer'] });
  await expect(page.locator('#CartDrawerTitle')).toBeFocused();

  await page.getByRole('button', { name: 'Remove Washing machine' }).click();
  await expect(drawer(page).getByText('Your cart is empty.')).toBeVisible();
  await expect(badge(page)).toBeHidden();
  await expect(drawer(page)).toBeVisible();
});

test('an empty or negative quantity is put back without a request', async ({ page }) => {
  const requests = await mockCart(page);
  await toggle(page).click();

  for (const value of ['', '-2']) {
    await quantityOf(page, '101:a').fill(value);
    await quantityOf(page, '101:a').press('Tab');
    await expect(quantityOf(page, '101:a')).toHaveValue('1');
  }
  expect(requests).toEqual([]);
});

test('a refused change shows an alert and keeps the old quantity', async ({ page }) => {
  await reject(page, '**/cart/change.js', 'Only 1 valve is left.');
  await toggle(page).click();

  const increase = page.getByRole('button', { name: 'Increase quantity of Quarter-turn' });
  await increase.click();
  await expect(drawer(page).getByRole('alert')).toHaveText('Only 1 valve is left.');
  await expect(quantityOf(page, '101:a')).toHaveValue('1');
  await expect(increase).toBeEnabled();
  await expect(increase).toBeFocused();
  await expect(badge(page)).toHaveText('2');

  await quantityOf(page, '101:a').fill('9');
  await quantityOf(page, '101:a').press('Enter');
  await expect(quantityOf(page, '101:a')).toHaveValue('1');
});

test('the drawer fits the screen with comfortable stepper buttons', async ({ page }) => {
  await toggle(page).click();
  const viewport = page.viewportSize().width;

  // Polled: the panel slides in.
  await expect
    .poll(async () => {
      const box = await drawer(page).boundingBox();
      return box.x >= 0 && box.x + box.width <= viewport;
    })
    .toBe(true);

  for (const button of await drawer(page).locator('button[data-cart-control]').all()) {
    const box = await button.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport);
  const body = drawer(page).locator('.drawer__body');
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
