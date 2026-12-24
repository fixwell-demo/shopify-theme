import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const THEME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function listFiles(dir, ext) {
  const absolute = path.resolve(THEME_ROOT, dir);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(ext))
    .map((entry) => path.posix.join(dir, entry.name))
    .sort();
}

export function parseThemeJson(text) {
  // Shopify writes a generated block comment above JSON templates; nothing else is tolerated.
  return JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, '').trim());
}

export function extractSchema(liquidSource) {
  const openings = liquidSource.match(/\{%-?\s*schema\s*-?%\}/g) ?? [];
  if (openings.length !== 1) {
    throw new Error(`expected exactly one {% schema %} tag, found ${openings.length}`);
  }
  const match = liquidSource.match(/\{%-?\s*schema\s*-?%\}([\s\S]*?)\{%-?\s*endschema\s*-?%\}/);
  if (!match) throw new Error('{% schema %} tag is never closed by {% endschema %}');
  try {
    return JSON.parse(match[1]);
  } catch (error) {
    throw new Error(`invalid JSON in {% schema %}: ${error.message}`);
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isFilled = (value) => typeof value === 'string' && value !== '';

export function validateSettings(settings) {
  const problems = [];
  const seen = new Set();

  settings.forEach((setting, index) => {
    if (!isObject(setting)) {
      problems.push(`setting #${index} is not an object`);
      return;
    }
    const name = `setting "${setting.id ?? `#${index}`}"`;

    if (!isFilled(setting.type)) problems.push(`${name} has no type`);
    if (setting.type === 'header' || setting.type === 'paragraph') return;

    if (!isFilled(setting.id)) problems.push(`${name} has no id`);
    else if (seen.has(setting.id)) problems.push(`${name} has a duplicate id`);
    seen.add(setting.id);
    if (!isFilled(setting.label)) problems.push(`${name} has no label`);

    if (setting.type === 'select' || setting.type === 'radio') {
      if (!Array.isArray(setting.options) || setting.options.length === 0) {
        problems.push(`${name} has no options`);
      } else if (!setting.options.every((o) => isObject(o) && o.value !== undefined && o.label !== undefined)) {
        problems.push(`${name} has an option without value or label`);
      }
    }

    if (setting.type === 'range') {
      const { min, max, step, default: fallback } = setting;
      const numbers = [min, max, step, fallback].every((n) => typeof n === 'number');
      if (!numbers) problems.push(`${name} needs numeric min, max, step and default`);
      else {
        if (min >= max) problems.push(`${name} needs min < max`);
        if (step <= 0) problems.push(`${name} needs step > 0`);
        if (fallback < min || fallback > max) problems.push(`${name} has a default outside min..max`);
      }
    }
  });

  return problems;
}

export function validateSectionMap(json, sectionTypesAvailable) {
  const problems = [];
  const sections = json?.sections;
  const order = json?.order;
  if (!isObject(sections)) problems.push('"sections" is not an object');
  if (!Array.isArray(order)) problems.push('"order" is not an array');
  if (problems.length > 0) return problems;

  for (const key of order) {
    if (!Object.hasOwn(sections, key)) problems.push(`order key "${key}" is missing from sections`);
  }
  for (const [key, section] of Object.entries(sections)) {
    if (!order.includes(key)) problems.push(`section "${key}" is missing from order`);
    if (!sectionTypesAvailable.has(section?.type)) {
      problems.push(`section "${key}" has unknown type "${section?.type}"`);
    }
  }
  return problems;
}
