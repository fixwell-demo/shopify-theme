// Renders one flat product tile per catalogue product into data/images/.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { loadCatalog } from './seed/catalog.mjs';

const SIZE = 1200;
const ROOT = new URL('../', import.meta.url);

// Line icons on a 100 x 100 grid, one per product type.
const ICONS = {
  Plumbing: '<path d="M18 44h34a14 14 0 0 1 14 14v8h-14v-6H18z"/><path d="M36 44V30M24 30h24M59 76c-4 6-6 9-6 12a6 6 0 0 0 12 0c0-3-2-6-6-12z"/>',
  Electrical: '<path d="M55 10 26 56h22l-5 34 31-48H52z"/>',
  'Appliance parts': '<rect x="22" y="14" width="56" height="72" rx="6"/><path d="M22 32h56M32 23h6"/><circle cx="50" cy="59" r="17"/><path d="M36 59c8-7 20 7 28 0"/>',
  Cleaning: '<path d="M40 38h20l8 14v34a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4V52z"/><path d="M42 38V24h16v14M42 24h-14l-6 10M70 16h8M70 26l8 4"/>',
};

const escapeHtml = (text) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const tile = (product) => `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; width: ${SIZE}px; height: ${SIZE}px; background: #EDE8DE; color: #17212B;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 72px;
    font-family: Helvetica, Arial, sans-serif; text-align: center; }
  svg { width: 480px; height: 480px; fill: none; stroke: #B5430B; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
  h1 { margin: 0; padding: 0 96px; font-size: 76px; line-height: 1.15; }
</style><svg viewBox="0 0 100 100">${ICONS[product.productType] ?? ''}</svg><h1>${escapeHtml(product.title)}</h1>`;

const { products } = loadCatalog(new URL('data/catalog.json', ROOT));
mkdirSync(new URL('data/images/', ROOT), { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
  for (const product of products) {
    if (!ICONS[product.productType]) throw new Error(`No icon for product type "${product.productType}"`);
    await page.setContent(tile(product));
    await page.screenshot({ path: fileURLToPath(new URL(product.image, ROOT)) });
  }
  console.log(`Rendered ${products.length} images into data/images/`);
} finally {
  await browser.close();
}
