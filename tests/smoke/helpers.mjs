import { expect, test } from '@playwright/test';

const onPasswordPage = (page) => new URL(page.url()).pathname === '/password';

/** Passes the storefront password page. The cookie it sets lasts as long as the browser context. */
async function enterPassword(page) {
  const password = process.env.STOREFRONT_PASSWORD;
  test.skip(!password, 'The store is password protected: set STOREFRONT_PASSWORD');

  const field = page.getByLabel('Password');
  try {
    // Not fill(): the report names each step with the value filled, and CI publishes the report.
    await field.evaluate((input, value) => (input.value = value), password);
    await page.getByRole('button', { name: 'Enter' }).click();
    await page.waitForURL((url) => url.pathname !== '/password');
  } catch (error) {
    // A failure snapshot would hold whatever is still in the field.
    await field.evaluate((input) => (input.value = '')).catch(() => {});
    throw error;
  }
}

export async function visit(page, path) {
  await page.goto(path);
  if (!onPasswordPage(page)) return;
  await enterPassword(page);
  // The password page redirects to the home page, not to where we were going.
  await page.goto(path);
  expect(onPasswordPage(page), 'still on the password page').toBe(false);
}

/** The theme's scripts are modules: acting before they run would test the no-script fallback. */
export const ready = (page, element) => page.waitForFunction((name) => customElements.get(name), element);
