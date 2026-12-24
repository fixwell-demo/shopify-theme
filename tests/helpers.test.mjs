import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

const assertProblem = (problems, pattern) => {
  assert.ok(problems.some((p) => pattern.test(p)), `no problem matching ${pattern} in ${JSON.stringify(problems)}`);
};

test('THEME_ROOT is the repository root', () => {
  assert.ok(existsSync(path.join(THEME_ROOT, 'package.json')));
});

test('listFiles returns sorted repo-relative paths with the extension only', () => {
  const files = listFiles('tests', '.mjs');
  assert.ok(files.includes('tests/helpers.test.mjs'));
  assert.ok(!files.includes('tests/helpers/theme.mjs'), 'must not recurse');
  assert.deepEqual(files, [...files].sort());
  assert.deepEqual(listFiles('tests', '.liquid'), []);
});

test('listFiles returns [] for a missing directory', () => {
  assert.deepEqual(listFiles('no-such-directory', '.json'), []);
});

test('parseThemeJson accepts plain JSON and one leading comment', () => {
  assert.deepEqual(parseThemeJson('{"a":1}'), { a: 1 });
  assert.deepEqual(parseThemeJson('\n/*\n * generated\n */\n {"a":1}\n'), { a: 1 });
});

test('parseThemeJson keeps comment-like text inside strings', () => {
  assert.deepEqual(parseThemeJson('{"a":"/* kept */"}'), { a: '/* kept */' });
});

test('parseThemeJson rejects trailing commas', () => {
  assert.throws(() => parseThemeJson('{"order":["a"],}'), SyntaxError);
  assert.throws(() => parseThemeJson('{"order":["a",]}'), SyntaxError);
});

test('parseThemeJson rejects comments anywhere else', () => {
  assert.throws(() => parseThemeJson('{"a":1, /* no */ "b":2}'), SyntaxError);
  assert.throws(() => parseThemeJson('{"a":1} /* no */'), SyntaxError);
  assert.throws(() => parseThemeJson('/* one */ /* two */ {"a":1}'), SyntaxError);
  assert.throws(() => parseThemeJson('// no\n{"a":1}'), SyntaxError);
});

test('extractSchema returns the parsed schema, with or without whitespace dashes', () => {
  assert.deepEqual(extractSchema('<div></div>\n{% schema %}{"name":"A"}{% endschema %}'), { name: 'A' });
  assert.deepEqual(extractSchema('{%- schema -%}\n{"name":"B"}\n{%- endschema -%}'), { name: 'B' });
});

test('extractSchema rejects a file without a schema', () => {
  assert.throws(() => extractSchema('<div></div>'), /found 0/);
});

test('extractSchema rejects two schemas', () => {
  const one = '{% schema %}{}{% endschema %}';
  assert.throws(() => extractSchema(one + one), /found 2/);
});

test('extractSchema rejects an unclosed schema', () => {
  assert.throws(() => extractSchema('{% schema %}{}'), /never closed/);
});

test('extractSchema rejects invalid JSON', () => {
  assert.throws(() => extractSchema('{% schema %}{"name":"A",}{% endschema %}'), /invalid JSON/);
});

test('validateSettings accepts well formed settings', () => {
  assert.deepEqual(
    validateSettings([
      { type: 'header', content: 'Title' },
      { type: 'paragraph', content: 'Help' },
      { type: 'text', id: 'a', label: 'A' },
      { type: 'select', id: 'b', label: 'B', options: [{ value: 'x', label: 'X' }] },
      { type: 'radio', id: 'c', label: 'C', options: [{ value: 'x', label: 'X' }] },
      { type: 'range', id: 'd', label: 'D', min: 0, max: 10, step: 1, default: 10 },
    ]),
    [],
  );
});

test('validateSettings reports missing type, id and label', () => {
  assertProblem(validateSettings([{ id: 'a', label: 'A' }]), /no type/);
  assertProblem(validateSettings([{ type: 'text', label: 'A' }]), /no id/);
  assertProblem(validateSettings([{ type: 'text', id: 'a', label: '' }]), /no label/);
});

test('validateSettings reports duplicate ids', () => {
  const setting = { type: 'text', id: 'a', label: 'A' };
  assertProblem(validateSettings([setting, setting]), /"a" has a duplicate id/);
});

test('validateSettings reports select and radio without usable options', () => {
  assertProblem(validateSettings([{ type: 'select', id: 'a', label: 'A' }]), /no options/);
  assertProblem(validateSettings([{ type: 'radio', id: 'a', label: 'A', options: [] }]), /no options/);
  assertProblem(
    validateSettings([{ type: 'select', id: 'a', label: 'A', options: [{ value: 'x' }] }]),
    /without value or label/,
  );
});

test('validateSettings reports broken ranges', () => {
  const range = { type: 'range', id: 'r', label: 'R', min: 0, max: 10, step: 1, default: 5 };
  assertProblem(validateSettings([{ ...range, default: 11 }]), /default outside/);
  assertProblem(validateSettings([{ ...range, default: -1 }]), /default outside/);
  assertProblem(validateSettings([{ ...range, default: undefined }]), /numeric/);
  assertProblem(validateSettings([{ ...range, min: '0' }]), /numeric/);
  assertProblem(validateSettings([{ ...range, min: 10, default: 10 }]), /min < max/);
  assertProblem(validateSettings([{ ...range, step: 0 }]), /step > 0/);
});

const types = new Set(['hero']);

test('validateSectionMap accepts a consistent map', () => {
  assert.deepEqual(validateSectionMap({ sections: { main: { type: 'hero' } }, order: ['main'] }, types), []);
});

test('validateSectionMap reports wrong container shapes', () => {
  assertProblem(validateSectionMap({ sections: [], order: [] }, types), /"sections" is not an object/);
  assertProblem(validateSectionMap({ sections: {} }, types), /"order" is not an array/);
});

test('validateSectionMap reports an order key missing from sections', () => {
  assertProblem(validateSectionMap({ sections: {}, order: ['main'] }, types), /"main" is missing from sections/);
});

test('validateSectionMap reports a section missing from order', () => {
  assertProblem(
    validateSectionMap({ sections: { main: { type: 'hero' } }, order: [] }, types),
    /"main" is missing from order/,
  );
});

test('validateSectionMap reports an unknown section type', () => {
  assertProblem(
    validateSectionMap({ sections: { main: { type: 'ghost' } }, order: ['main'] }, types),
    /unknown type "ghost"/,
  );
});
