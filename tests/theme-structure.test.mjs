import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  THEME_ROOT,
  extractSchema,
  listFiles,
  parseThemeJson,
  validateSectionMap,
  validateSettings,
} from './helpers/theme.mjs';

const exists = (file) => existsSync(path.join(THEME_ROOT, file));
const read = (file) => readFileSync(path.join(THEME_ROOT, file), 'utf8');
const readJson = (file) => parseThemeJson(read(file));

const templates = listFiles('templates', '.json');
const sectionGroups = listFiles('sections', '.json');
const jsonFiles = [...templates, ...sectionGroups, ...listFiles('config', '.json'), ...listFiles('locales', '.json')];
const sectionFiles = listFiles('sections', '.liquid');
const schemaFiles = [...sectionFiles, ...listFiles('blocks', '.liquid')];
const layouts = listFiles('layout', '.liquid');
const sectionTypes = new Set(sectionFiles.map((file) => path.basename(file, '.liquid')));

// The per-file loops below would pass vacuously on an empty directory.
test('the theme has section groups, sections, blocks and a theme layout', () => {
  assert.ok(sectionGroups.length > 0, 'no section groups');
  assert.ok(sectionFiles.length > 0, 'no sections');
  assert.ok(listFiles('blocks', '.liquid').length > 0, 'no blocks');
  assert.ok(layouts.includes('layout/theme.liquid'), 'layout/theme.liquid is missing');
});

test('the required JSON templates exist', () => {
  const required = ['index', 'product', 'collection', 'cart', 'search', 'page', '404'];
  const missing = required.filter((name) => !templates.includes(`templates/${name}.json`));
  assert.deepEqual(missing, []);
});

for (const file of jsonFiles) {
  test(`${file} is valid theme JSON`, () => {
    assert.doesNotThrow(() => readJson(file));
  });
}

for (const file of templates) {
  test(`${file} only uses existing sections, in a consistent order`, () => {
    assert.deepEqual(validateSectionMap(readJson(file), sectionTypes), []);
  });
}

for (const file of sectionGroups) {
  test(`${file} is a valid section group`, () => {
    const group = readJson(file);
    assert.ok(typeof group.type === 'string' && group.type !== '', 'group needs a type');
    assert.ok(typeof group.name === 'string' && group.name !== '', 'group needs a name');
    assert.deepEqual(validateSectionMap(group, sectionTypes), []);
  });
}

for (const file of schemaFiles) {
  test(`${file} has a valid schema`, () => {
    const schema = extractSchema(read(file));
    assert.ok(typeof schema.name === 'string' && schema.name !== '', 'schema needs a name');

    if (schema.settings !== undefined) {
      assert.ok(Array.isArray(schema.settings), 'settings must be an array');
      assert.deepEqual(validateSettings(schema.settings), []);
    }

    for (const block of schema.blocks ?? []) {
      assert.ok(typeof block.type === 'string' && block.type !== '', 'block entry needs a type');
      // A nameless, non-@ entry points at a theme block file rather than defining a section block.
      if (!block.type.startsWith('@') && !block.name) {
        assert.ok(exists(`blocks/${block.type}.liquid`), `blocks/${block.type}.liquid does not exist`);
      }
    }
  });
}

test('config/settings_schema.json describes the Fixwell theme with valid settings', () => {
  const schema = readJson('config/settings_schema.json');
  assert.ok(Array.isArray(schema), 'must be an array');
  const [info, ...groups] = schema;
  assert.equal(info?.name, 'theme_info');
  assert.equal(info.theme_name, 'Fixwell');

  for (const group of groups) {
    assert.ok(typeof group.name === 'string' && group.name !== '', 'settings group needs a name');
    assert.ok(Array.isArray(group.settings), `${group.name}: settings must be an array`);
    assert.deepEqual(validateSettings(group.settings), [], group.name);
  }

  const ids = groups.flatMap((group) => group.settings.map((setting) => setting.id)).filter(Boolean);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(duplicates, [], 'setting ids must be unique across the file');
});

test('config/settings_data.json contains nothing private', () => {
  const found = [];
  // Reports the location only, so a leaked value never reaches CI logs.
  const walk = (value, location) => {
    if (typeof value === 'string') {
      if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(value)) found.push(`email address at ${location}`);
      if (/shpat_|shptka_|shpss_/.test(value)) found.push(`Shopify token at ${location}`);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (/(password|secret|token|api_?key)/i.test(key)) found.push(`secret-like key at ${location}.${key}`);
        walk(child, `${location}.${key}`);
      }
    }
  };
  walk(readJson('config/settings_data.json'), '$');
  assert.deepEqual(found, []);
});

const rendersSnippet = (name) => new RegExp(`\\{%-?\\s*render\\s+(['"])${name}\\1`);

for (const file of layouts) {
  test(`${file} has the required tags and snippets`, () => {
    const source = read(file);
    assert.match(source, /\{\{-?\s*content_for_header\s*-?\}\}/);
    assert.match(source, /\{\{-?\s*content_for_layout\s*-?\}\}/);
    assert.match(source, rendersSnippet('meta-tags'));
    assert.match(source, rendersSnippet('demo-notice'));
  });
}

// A Liquid template with `layout none` is its own HTML document, so it has to
// carry the robots tag and the demo notice itself.
for (const file of listFiles('templates', '.liquid')) {
  const source = read(file);
  if (!/\{%-?\s*layout\s+none\s*-?%\}/.test(source)) continue;
  test(`${file} bypasses the layouts and still has the required snippets`, () => {
    assert.match(source, /\{\{-?\s*content_for_header\s*-?\}\}/);
    assert.match(source, rendersSnippet('meta-tags'));
    assert.match(source, rendersSnippet('demo-notice'));
  });
}

test('snippets/meta-tags.liquid keeps the theme out of search engines', () => {
  assert.match(
    read('snippets/meta-tags.liquid'),
    /<meta\s+name\s*=\s*["']robots["']\s+content\s*=\s*["']noindex,nofollow["']\s*\/?>/,
  );
});

test('snippets/demo-notice.liquid shows the translated demo notice', () => {
  assert.ok(exists('snippets/demo-notice.liquid'), 'snippets/demo-notice.liquid does not exist');
  assert.match(read('snippets/demo-notice.liquid'), /['"]general\.demo_notice['"]\s*\|\s*t\b/);
});

test('locales/en.default.json defines the demo notice', () => {
  assert.equal(readJson('locales/en.default.json').general?.demo_notice, 'Fictional company, demo data');
});

// A line item property is whatever the request to /cart/add carried, so it can hold a
// `javascript:` or off-site URL. It may be shown as text, never used as a link target.
for (const file of [...listFiles('sections', '.liquid'), ...listFiles('snippets', '.liquid')]) {
  test(`${file} never uses a line item property as a URL`, () => {
    assert.doesNotMatch(read(file), /(?:href|src|action)\s*=\s*["'][^"']*\{\{-?\s*propert/);
  });
}
