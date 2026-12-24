import { expect } from '@playwright/test';

/** One h1, and no heading more than one level below the one before it. */
export async function expectOrderedHeadings(page) {
  const levels = await page.locator('h1, h2, h3, h4, h5, h6').evaluateAll((nodes) => nodes.map((n) => Number(n.tagName[1])));
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  expect(levels[0]).toBe(1);
  levels.forEach((level, i) => expect(level).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1));
}

export async function expectNoHorizontalScroll(page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize().width);
}

export async function expectTapHeight(locator) {
  for (const target of await locator.all()) {
    expect((await target.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
}
