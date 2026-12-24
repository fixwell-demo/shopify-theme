import { expect, test } from '@playwright/test';

const CART = '/tests/browser/fixtures/cart-page.html';
const EMPTY = '/tests/browser/fixtures/cart-page-empty.html';
const TITLES = ['Ceramic fuse 13 A (pack of 10)', 'Quarter-turn tap valve 1/2 in'];

const lines = (page) => page.getByRole('main').locator('[data-line-key]');
const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const javaScriptEnabled of [true, false]) {
  test.describe(javaScriptEnabled ? 'cart page' : 'cart page without JavaScript', () => {
    test.use({ javaScriptEnabled });

    test('one form posts to the cart with a labelled quantity per line', async ({ page }) => {
      await page.goto(CART);
      const form = page.locator('form.cart-page__form');
      await expect(form).toHaveAttribute('method', 'post');
      await expect(form).toHaveAttribute('action', '/cart');
      await expect(lines(page)).toHaveCount(2);
      await expect(form.locator('input[name="updates[]"]')).toHaveCount(2);

      for (const [index, title] of TITLES.entries()) {
        const input = form.getByRole('spinbutton', { name: `Quantity of ${title}` });
        await expect(input).toHaveAttribute('name', 'updates[]');
        await expect(input).toHaveValue(['2', '1'][index]);
        const remove = lines(page).nth(index).getByRole('link', { name: /^Remove/ });
        await expect(remove).toHaveAccessibleName(new RegExp(title.replace(/[()]/g, '\\$&')));
        await expect(remove).toHaveAttribute('href', /\/cart\/change\?.*quantity=0/);
      }

      await expect(lines(page).nth(1)).toContainText('Finish: Chrome');
      await expect(form.locator('.cart-page__subtotal')).toContainText('Subtotal');
      await expect(form.locator('.cart-page__subtotal')).toContainText('$16.90');
      await expect(form.getByRole('button', { name: 'Update cart' })).toHaveAttribute('type', 'submit');
      await expect(form.getByRole('button', { name: 'Checkout' })).toHaveAttribute('name', 'checkout');
    });

    test('Enter in a quantity field updates the cart instead of checking out', async ({ page }) => {
      let body;
      await page.route('**/cart', async (route) => {
        body = new URLSearchParams(route.request().postData());
        await route.fulfill({ contentType: 'text/html', body: '<p>posted</p>' });
      });
      await page.goto(CART);
      const input = page.getByRole('spinbutton', { name: `Quantity of ${TITLES[0]}` });
      await input.fill('5');
      await input.press('Enter');

      await expect(page.getByText('posted')).toBeVisible();
      expect(body.getAll('updates[]')).toEqual(['5', '1']);
      expect(body.has('update')).toBe(true);
      expect(body.has('checkout')).toBe(false);
    });

    test('the checkout button posts the checkout field', async ({ page }) => {
      let body;
      await page.route('**/cart', async (route) => {
        body = new URLSearchParams(route.request().postData());
        await route.fulfill({ contentType: 'text/html', body: '<p>posted</p>' });
      });
      await page.goto(CART);
      await page.getByRole('button', { name: 'Checkout' }).click();

      await expect(page.getByText('posted')).toBeVisible();
      expect(body.has('checkout')).toBe(true);
    });

    test('the layout fits the screen and lines do not overlap themselves', async ({ page }) => {
      await page.goto(CART);
      const width = page.viewportSize().width;
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

      for (const line of await lines(page).all()) {
        const image = await line.locator('.cart-line__media img').boundingBox();
        const details = await line.locator('.cart-line__details').boundingBox();
        const actions = await line.locator('.cart-line__actions').boundingBox();
        expect(image.width).toBeGreaterThan(0);
        expect(overlaps(image, details), 'image over text').toBe(false);
        expect(overlaps(image, actions), 'image over controls').toBe(false);
        expect(overlaps(details, actions), 'text over controls').toBe(false);
        for (const box of [image, details, actions]) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
      }
    });

    test('controls are large enough to tap on a phone', async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'touch targets matter on the phone');
      await page.goto(CART);
      const controls = page.locator('main :is(input, textarea, button, a.button)');
      await expect(controls).toHaveCount(7);
      for (const control of await controls.all()) {
        const box = await control.boundingBox();
        const name = await control.evaluate((el) => el.outerHTML.slice(0, 90));
        expect(box.height, name).toBeGreaterThanOrEqual(44);
      }
      // A product title is a text link, shorter than 24px. WCAG 2.5.8 allows that when a 24px circle
      // centred on it reaches no other target.
      const others = await Promise.all((await controls.all()).map((control) => control.boundingBox()));
      for (const title of await page.locator('.cart-line__title').all()) {
        const box = await title.boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        for (const other of others) {
          const distance = Math.hypot(
            x - Math.max(other.x, Math.min(x, other.x + other.width)),
            y - Math.max(other.y, Math.min(y, other.y + other.height)),
          );
          expect(distance).toBeGreaterThanOrEqual(12);
        }
      }
    });

    test('an empty cart offers to continue shopping and has no checkout', async ({ page }) => {
      await page.goto(EMPTY);
      await expect(page.getByText('Your cart is empty.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Continue shopping' })).toHaveAttribute('href', '/collections/all');
      await expect(page.getByRole('button', { name: 'Checkout' })).toHaveCount(0);
      await expect(page.locator('form')).toHaveCount(0);
    });
  });
}
