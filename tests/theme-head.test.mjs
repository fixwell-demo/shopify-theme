import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  buildThemeHead,
  cssVariables,
  extractImportMap,
  extractStylesheets,
  settingsDefaults,
} from './browser/theme-head.mjs';
import { createFixtureServer, resolveRequestPath } from './browser/server.mjs';
import { THEME_ROOT, parseThemeJson } from './helpers/theme.mjs';

const read = (file) => readFileSync(path.join(THEME_ROOT, file), 'utf8');

test('extractImportMap turns asset_url entries into /assets paths and ignores the doc block', () => {
  const source = `{% doc %}
    "@theme/example": "{{ 'example.js' | asset_url }}"
  {% enddoc %}
  <script type="importmap">
    { "imports": {
      "@theme/a": "{{ 'a.js' | asset_url }}",
      "@theme/b": "{{ "b.js" | asset_url }}"
    } }
  </script>`;
  assert.deepEqual(extractImportMap(source), { imports: { '@theme/a': '/assets/a.js', '@theme/b': '/assets/b.js' } });
});

test('extractImportMap rejects a missing map, invalid JSON and leftover Liquid', () => {
  assert.throws(() => extractImportMap('<div></div>'), /no import map/);
  assert.throws(() => extractImportMap('<script type="importmap">{"imports":{},}</script>'), SyntaxError);
  assert.throws(() => extractImportMap('<script type="importmap">{"a":"{{ shop.url }}"}</script>'), /Liquid/);
});

test('the theme import map parses and points at existing assets', () => {
  const { imports } = extractImportMap(read('snippets/importmap.liquid'));
  assert.equal(imports['@theme/dom'], '/assets/dom.js');
  for (const url of Object.values(imports)) {
    assert.ok(existsSync(path.join(THEME_ROOT, url)), `${url} does not exist`);
  }
});

test('extractStylesheets returns every block and skips commented examples', () => {
  const source = `{% comment %}{% stylesheet %}.no{}{% endstylesheet %}{% endcomment %}
    {%- stylesheet -%}.a{}{%- endstylesheet -%}`;
  assert.deepEqual(extractStylesheets(source), ['.a{}']);
  assert.deepEqual(extractStylesheets('<div></div>'), []);
});

test('settingsDefaults collects setting defaults and skips theme_info and headers', () => {
  const schema = [
    { name: 'theme_info' },
    { name: 'g', settings: [{ type: 'header', content: 'x' }, { type: 'color', id: 'c', default: '#000000' }] },
  ];
  assert.deepEqual(settingsDefaults(schema), { c: '#000000' });
});

test('cssVariables resolves settings, with a system font stack for font pickers', () => {
  const liquid = `{% style %}
    {{ settings.f | font_face: font_display: 'swap' }}
    :root {
      --family: {{ settings.f.family }}, {{ settings.f.fallback_families }};
      --weight: {{ settings.f.weight }};
      --margin: {{ settings.margin }}px;
      --fixed: 1rem;
    }
  {% endstyle %}`;
  const css = cssVariables(liquid, { f: 'work_sans_n6', margin: 16 });
  assert.match(css, /--family: system-ui, sans-serif;/);
  assert.match(css, /--weight: 600;/);
  assert.match(css, /--margin: 16px;/);
  assert.match(css, /--fixed: 1rem;/);
  assert.doesNotMatch(css, /font_face|\{\{/);
});

test('cssVariables fails on a setting without a default', () => {
  assert.throws(() => cssVariables(':root { --a: {{ settings.gone }}; }', {}), /gone/);
});

test('buildThemeHead provides every design token from the theme defaults', () => {
  const head = buildThemeHead({ root: THEME_ROOT });
  const tokens = {
    '--color-background': '#FAF8F4',
    '--color-surface': '#FFFFFF',
    '--color-foreground': '#17212B',
    '--color-muted': '#55606E',
    '--color-border': '#D8D3C8',
    '--color-accent': '#B5430B',
    '--color-accent-contrast': '#FFFFFF',
    '--color-success': '#1F6F43',
    '--color-error': '#B42318',
    '--font-body--family': 'system-ui, sans-serif',
    '--font-heading--family': 'system-ui, sans-serif',
    '--font-heading--weight': '600',
    '--text-sm': '.875rem',
    '--text-base': '1rem',
    '--text-lg': '1.25rem',
    '--text-xl': '1.75rem',
    '--text-2xl': 'clamp(2rem, 1.4rem + 2.5vw, 3rem)',
    '--space-1': '.25rem',
    '--space-2': '.5rem',
    '--space-3': '.75rem',
    '--space-4': '1rem',
    '--space-6': '1.5rem',
    '--space-8': '2rem',
    '--space-12': '3rem',
    '--radius': '6px',
    '--page-width': '80rem',
    '--page-margin': '16px',
    '--header-height': '4rem',
    '--z-header': '20',
    '--z-overlay': '40',
  };
  for (const [name, value] of Object.entries(tokens)) {
    assert.ok(head.includes(`${name}: ${value};`), `missing ${name}: ${value}`);
  }
  assert.match(head, /--shadow-overlay: /);
  assert.ok(head.indexOf('/assets/critical.css') < head.indexOf('/assets/base.css'));
  assert.match(head, /<script type="importmap">/);
  assert.match(head, /window\.Shopify = \{ routes: \{ root: '\/' \} \}/);
  assert.match(head, /\.hero/);
});

test('the settings schema defaults cover every setting the CSS variables read', () => {
  const defaults = settingsDefaults(parseThemeJson(read('config/settings_schema.json')));
  for (const [, id] of read('snippets/css-variables.liquid').matchAll(/settings\.(\w+)/g)) {
    assert.ok(id in defaults, `no default for settings.${id}`);
  }
});

test('resolveRequestPath serves theme files only', () => {
  const inside = resolveRequestPath(THEME_ROOT, '/assets/dom.js?v=1');
  assert.equal(inside, path.join(THEME_ROOT, 'assets', 'dom.js'));
  for (const url of [
    '/../secret',
    '/assets/%2e%2e/%2e%2e/secret',
    '/assets/..%2f..%2fsecret',
    '/.env',
    '/.git/config',
    '/assets/.hidden',
    '/.ENV.local',
    '/node_modules/x/index.js',
    '/Node_Modules/x',
    '/CLAUDE.local.md',
    '/claude.LOCAL.md',
    '/assets%5c..%5c..%5csecret',
    '/a%00b',
    '/%E0%A4%A',
  ]) {
    assert.equal(resolveRequestPath(THEME_ROOT, url), null, url);
  }
});

test('the fixture server injects the theme head, types assets and refuses the rest', async (t) => {
  const server = createFixtureServer({ root: THEME_ROOT });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(`${base}/tests/browser/fixtures/home.html`);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  const html = await page.text();
  assert.ok(!html.includes('<!--theme:head-->'));
  assert.ok(html.includes('--color-accent'));

  const script = await fetch(`${base}/assets/dom.js`);
  assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');

  for (const url of ['/.env.example', '/package.json.missing', '/assets', '/']) {
    assert.equal((await fetch(base + url)).status, 404, url);
  }
});
