import { expect, test } from '@playwright/test';

const onPasswordPage = (page) => new URL(page.url()).pathname === '/password';

/** Passes the storefront password page. The cookie it sets lasts as long as the browser context. */
async function enterPassword(page) {
  const password = process.env.STOREFRONT_PASSWORD;
  test.skip(!password, 'The store is password protected: set STOREFRONT_PASSWORD');

  // Shopify serves its own password page, so only the field itself is relied on.
  const field = page.locator('input[type="password"]').first();
  try {
    // Not fill() or a key press on a filled value: the report names each step with its arguments,
    // except an evaluate, and CI publishes the report.
    await field.evaluate((input, value) => {
      input.value = value;
      input.form.requestSubmit();
    }, password);
    await page.waitForURL((url) => url.pathname !== '/password');
  } catch (error) {
    // A failure snapshot would hold whatever is still in the field.
    await field.evaluate((input) => (input.value = '')).catch(() => {});
    throw error;
  }
}

const asked = new WeakSet();

/**
 * Declines Shopify's cookie banner, which overlays the page, on the first page of a context. Done
 * before the test acts: a click on the banner later would also close an open menu or suggestion list.
 */
async function declineCookies(page) {
  if (asked.has(page.context())) return;
  asked.add(page.context());
  const decline = page.getByRole('button', { name: 'Decline', exact: true });
  // Shopify adds it after the page has loaded. It may also never come, which is fine.
  const shown = await decline.waitFor({ timeout: 10_000 }).then(
    () => true,
    () => false,
  );
  if (!shown) return;
  await decline.click();
  await expect(decline).toBeHidden();
}

export async function visit(page, path) {
  await page.goto(path);
  if (onPasswordPage(page)) {
    await enterPassword(page);
    // The password page redirects to the home page, not to where we were going.
    await page.goto(path);
    expect(onPasswordPage(page), 'still on the password page').toBe(false);
  }
  await declineCookies(page);
}

/** The theme's scripts are modules: acting before they run would test the no-script fallback. */
export const ready = (page, element) => page.waitForFunction((name) => customElements.get(name), element);
