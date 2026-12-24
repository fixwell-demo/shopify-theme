// Builds the <head> that Shopify would render, so fixtures run the theme's real CSS and modules.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const FONT = { family: 'system-ui', fallback_families: 'sans-serif' };

const stripInert = (liquid) =>
  liquid.replace(/\{%-?\s*(doc|comment)\s*-?%\}[\s\S]*?\{%-?\s*end\1\s*-?%\}/g, '');

export function settingsDefaults(schema) {
  const settings = schema.flatMap((group) => group.settings ?? []);
  return Object.fromEntries(settings.filter((s) => s.id).map((s) => [s.id, s.default]));
}

function resolveSetting(defaults, id, property) {
  if (defaults[id] === undefined) throw new Error(`no default for settings.${id}`);
  if (!property) return String(defaults[id]);
  if (property in FONT) return FONT[property];
  // Font handles end in style and weight, for example work_sans_n6.
  if (property === 'weight') return `${String(defaults[id]).slice(-1)}00`;
  throw new Error(`unsupported font property: ${property}`);
}

export function cssVariables(liquid, defaults) {
  const block = stripInert(liquid).match(/:root\s*\{(?:\{\{[^}]*\}\}|[^{}])*\}/);
  if (!block) throw new Error('no :root block in css-variables');
  return block[0].replace(/\{\{-?\s*settings\.(\w+)(?:\.(\w+))?\s*-?\}\}/g, (_, id, property) =>
    resolveSetting(defaults, id, property),
  );
}

export function extractImportMap(liquid) {
  const match = stripInert(liquid).match(/<script type="importmap">([\s\S]*?)<\/script>/);
  if (!match) throw new Error('no import map found');
  const json = match[1].replace(/\{\{-?\s*(['"])([^'"]+)\1\s*\|\s*asset_url\s*-?\}\}/g, '/assets/$2');
  if (/\{\{|\{%/.test(json)) throw new Error('the import map has Liquid other than asset_url');
  return JSON.parse(json);
}

export function extractStylesheets(liquid) {
  const blocks = stripInert(liquid).matchAll(
    /\{%-?\s*stylesheet\s*-?%\}([\s\S]*?)\{%-?\s*endstylesheet\s*-?%\}/g,
  );
  return [...blocks].map((match) => match[1].trim());
}

export function buildThemeHead({ root }) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const schema = JSON.parse(read('config/settings_schema.json'));
  const styles = ['blocks', 'sections', 'snippets'].flatMap((dir) =>
    readdirSync(path.join(root, dir))
      .filter((name) => name.endsWith('.liquid'))
      .sort()
      .flatMap((name) => extractStylesheets(read(`${dir}/${name}`))),
  );
  const importMap = extractImportMap(read('snippets/importmap.liquid'));

  return [
    `<style>${cssVariables(read('snippets/css-variables.liquid'), settingsDefaults(schema))}</style>`,
    '<link rel="stylesheet" href="/assets/critical.css">',
    '<link rel="stylesheet" href="/assets/base.css">',
    `<style>\n${styles.join('\n')}\n</style>`,
    `<script type="importmap">${JSON.stringify(importMap)}</script>`,
    "<script>window.Shopify = { routes: { root: '/' } };</script>",
  ].join('\n');
}
