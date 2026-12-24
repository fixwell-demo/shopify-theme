import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { mentions, themeContractNames, themeSources } from './helpers/fixtures.mjs';
import { THEME_ROOT, listFiles } from './helpers/theme.mjs';

const read = (file) => readFileSync(path.join(THEME_ROOT, file), 'utf8');
const fixtures = listFiles('tests/browser/fixtures', '.html');

test('themeContractNames finds custom elements and data attributes only', () => {
  const html = `<!-- <old-tag data-old> -->
    <cart-drawer data-item-count="2"><img src="data:image/svg+xml,%3Csvg%3E" data-src='a > b' hidden>
    <p title="<fake-tag data-fake>">x</p><script type="module">const t = '<in-script>';</script></cart-drawer>`;
  assert.deepEqual(themeContractNames(html), ['cart-drawer', 'data-item-count', 'data-src']);
});

test('themeSources splits the meta content', () => {
  assert.deepEqual(themeSources('<meta name="theme-sources" content=" a.liquid\n b.liquid ">'), ['a.liquid', 'b.liquid']);
  assert.deepEqual(themeSources('<p></p>'), []);
});

test('mentions matches whole names only', () => {
  assert.ok(mentions('<span data-cart-count>', 'data-cart-count'));
  assert.ok(!mentions('<span data-cart-count>', 'data-cart'));
  assert.ok(!mentions('<my-cart-drawer>', 'cart-drawer'));
});

test('there are browser fixtures', () => {
  assert.ok(fixtures.length > 0);
});

for (const fixture of fixtures) {
  test(`${fixture} matches the Liquid it mirrors`, () => {
    const html = read(fixture);
    assert.ok(html.includes('<!--theme:head-->'), 'missing <!--theme:head-->');
    assert.match(html, /id="live-region"/);

    const sources = themeSources(html);
    assert.ok(sources.length > 0, 'missing <meta name="theme-sources">');
    const missing = sources.filter((file) => !existsSync(path.join(THEME_ROOT, file)));
    assert.deepEqual(missing, [], 'listed files that do not exist');

    const liquid = sources.map(read).join('\n');
    const unknown = themeContractNames(html).filter((name) => !mentions(liquid, name));
    assert.deepEqual(unknown, [], 'names used in the fixture but in none of its sources');
  });
}
