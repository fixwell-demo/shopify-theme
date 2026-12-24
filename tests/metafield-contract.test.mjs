// The theme may only read the metafields and metaobject fields that the store is seeded with.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { THEME_ROOT, listFiles, parseThemeJson, validateSectionMap } from './helpers/theme.mjs';

const METAFIELDS = [
  'material',
  'thread_size',
  'max_pressure',
  'dimensions',
  'weight',
  'warranty_years',
  'compatible_with',
  'install_guide',
];
const METAOBJECT_FIELDS = {
  install_guide: ['title', 'summary', 'difficulty', 'duration_minutes', 'tools', 'steps', 'safety_note'],
  faq_item: ['question', 'answer', 'topic', 'position'],
};

const read = (file) => readFileSync(path.join(THEME_ROOT, file), 'utf8');

/** The code inside Liquid tags and outputs, without comments, docs, schemas or string literals. */
function liquidCode(source) {
  const stripped = source.replace(/\{%-?\s*(doc|comment|schema|stylesheet)\s*-?%\}[\s\S]*?\{%-?\s*end\1\s*-?%\}/g, '');
  return [...stripped.matchAll(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g)]
    .map(([code]) => code.replace(/'[^']*'|"[^"]*"/g, "''"))
    .join('\n');
}

const code = ['layout', 'sections', 'snippets', 'blocks']
  .flatMap((dir) => listFiles(dir, '.liquid'))
  .map((file) => liquidCode(read(file)))
  .join('\n');

const names = (pattern) => new Set([...code.matchAll(pattern)].map((match) => match[1]));

const used = {
  // `specs` alone is the local alias for product.metafields.specs; `x.specs.y` is something else.
  metafields: names(/(?:metafields\.specs|(?<![\w.])specs)\.(\w+)/g),
  install_guide: names(/(?<![\w.])guide\.(?!system\b)(\w+)/g),
  faq_item: names(/(?<![\w.])faq\.(?!system\b)(\w+)/g),
};

test('the theme reads exactly the contracted product metafields', () => {
  assert.deepEqual([...used.metafields].sort(), [...METAFIELDS].sort());
});

for (const [type, fields] of Object.entries(METAOBJECT_FIELDS)) {
  test(`the theme reads only contracted ${type} fields`, () => {
    assert.ok(used[type].size > 0, 'no field reads found');
    assert.deepEqual([...used[type]].filter((field) => !fields.includes(field)), []);
  });
}

const CATALOG = 'data/catalog.json';
const skip = existsSync(path.join(THEME_ROOT, CATALOG)) ? false : `${CATALOG} is missing, catalogue check skipped`;

test('the catalogue defines everything the theme reads', { skip }, () => {
  const catalog = JSON.parse(read(CATALOG));
  const keys = catalog.metafieldDefinitions.filter((d) => d.namespace === 'specs').map((d) => d.key);
  assert.deepEqual([...used.metafields].filter((key) => !keys.includes(key)), [], 'undefined metafields');

  for (const type of Object.keys(METAOBJECT_FIELDS)) {
    const definition = catalog.metaobjectDefinitions.find((d) => d.type === type);
    assert.ok(definition, `no ${type} definition`);
    const defined = definition.fields.map((field) => field.key);
    assert.deepEqual([...used[type]].filter((field) => !defined.includes(field)), [], `undefined ${type} fields`);
  }
});

// The structure test only lists the top level of templates/.
for (const file of listFiles('templates/metaobject', '.json')) {
  test(`${file} only uses existing sections, in a consistent order`, () => {
    const sections = new Set(listFiles('sections', '.liquid').map((f) => path.basename(f, '.liquid')));
    assert.deepEqual(validateSectionMap(parseThemeJson(read(file)), sections), []);
  });
}

test('there is a metaobject template for install guides', () => {
  assert.ok(listFiles('templates/metaobject', '.json').includes('templates/metaobject/install_guide.json'));
});
