// The catalogue is data/catalog.json: the single source of truth for what the store holds.
// Dimension and weight metafields are written as { "value": 60, "unit": "millimeters" }.
import { readFileSync } from 'node:fs';

const HANDLE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PRICE = /^\d+\.\d{2}$/;
const EMAIL = /[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[a-z]{2,}/gi;
const PHONE = /(?:\+?\d{1,3}[-. ])?(?:\(?\d{3}\)?[-. ])?\b\d{3}[-. ]\d{4}\b/g;
const MENU_DEPTH = 3;

const LENGTH_UNITS = ['millimeters', 'centimeters', 'meters', 'inches', 'feet', 'yards'];
const WEIGHT_UNITS = ['grams', 'kilograms', 'ounces', 'pounds'];

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isLine = (value) => isText(value) && !value.includes('\n');
const isMeasure = (value, units) => Number.isFinite(value?.value) && value.value > 0 && units.includes(value.unit);

const TYPE_CHECKS = {
  single_line_text_field: isLine,
  multi_line_text_field: isText,
  number_integer: Number.isInteger,
  number_decimal: Number.isFinite,
  dimension: (value) => isMeasure(value, LENGTH_UNITS),
  weight: (value) => isMeasure(value, WEIGHT_UNITS),
  'list.single_line_text_field': (value) => Array.isArray(value) && value.length > 0 && value.every(isLine),
  metaobject_reference: isText,
};

export function loadCatalog(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Returns a list of problems; an empty list means the catalogue can be seeded. */
export function validateCatalog(catalog) {
  const problems = [];
  const report = (message) => problems.push(message);
  const sections = ['metafieldDefinitions', 'metaobjectDefinitions', 'metaobjects', 'collections', 'products', 'menus'];
  const missing = sections.filter((key) => !Array.isArray(catalog?.[key]));
  if (missing.length) return missing.map((key) => `"${key}" must be an array`);

  const checkHandles = (label, entries, key = 'handle') => {
    const seen = new Set();
    for (const entry of entries) {
      const handle = entry[key];
      if (!HANDLE.test(handle ?? '')) report(`${label}: invalid handle "${handle}"`);
      if (seen.has(handle)) report(`duplicate ${label} handle "${handle}"`);
      seen.add(handle);
    }
    return seen;
  };

  const definitions = new Map(catalog.metaobjectDefinitions.map((definition) => [definition.type, definition]));
  for (const definition of definitions.values()) {
    for (const field of definition.fields) {
      if (!TYPE_CHECKS[field.type]) report(`${definition.type}.${field.key}: unsupported type "${field.type}"`);
    }
  }

  for (const type of new Set(catalog.metaobjects.map((entry) => entry.type))) {
    checkHandles(type, catalog.metaobjects.filter((entry) => entry.type === type));
  }
  for (const { type, handle, fields } of catalog.metaobjects) {
    const definition = definitions.get(type);
    if (!definition) {
      report(`${handle}: unknown metaobject type "${type}"`);
      continue;
    }
    const known = new Map(definition.fields.map((field) => [field.key, field]));
    for (const field of definition.fields) {
      if (field.required && fields[field.key] === undefined) report(`${handle}: "${field.key}" is required`);
    }
    for (const [key, value] of Object.entries(fields)) {
      const field = known.get(key);
      if (!field) report(`${handle}: "${key}" is not defined for ${type}`);
      else if (!TYPE_CHECKS[field.type]?.(value)) report(`${handle}: ${key} is not a valid ${field.type}`);
      else if (field.choices && !field.choices.includes(value)) report(`${handle}: ${key} "${value}" is not one of ${field.choices.join(', ')}`);
    }
  }

  const metafields = new Map(catalog.metafieldDefinitions.map((definition) => [definition.key, definition]));
  if (metafields.size !== catalog.metafieldDefinitions.length) report('duplicate metafield definition key');
  for (const definition of metafields.values()) {
    if (!TYPE_CHECKS[definition.type]) report(`${definition.key}: unsupported type "${definition.type}"`);
    if (definition.type === 'metaobject_reference' && !definitions.has(definition.metaobjectType)) {
      report(`${definition.key}: unknown metaobjectType "${definition.metaobjectType}"`);
    }
  }

  const productHandles = checkHandles('product', catalog.products);
  const skus = new Set();
  for (const product of catalog.products) {
    const at = product.handle;
    for (const key of ['title', 'descriptionHtml', 'vendor', 'productType']) {
      if (!isText(product[key])) report(`${at}: ${key} is required`);
    }
    if (!Array.isArray(product.tags)) report(`${at}: tags must be an array`);
    if (product.image !== `data/images/${at}.png`) report(`${at}: image must be data/images/${at}.png`);

    const { options = [], variants = [] } = product;
    if (options.length > 3) report(`${at}: at most 3 options`);
    for (const option of options) {
      if (new Set(option.values).size !== option.values.length) report(`${at}: ${option.name} repeats a value`);
    }
    if (variants.length === 0) report(`${at}: needs a variant`);
    const combinations = new Set();
    for (const variant of variants) {
      const { sku, price, compareAtPrice, inventory } = variant;
      if (!/^FW-[A-Z0-9-]+$/.test(sku ?? '')) report(`${at}: SKU "${sku}" must start with FW-`);
      if (skus.has(sku)) report(`duplicate SKU "${sku}"`);
      skus.add(sku);
      if (variant.options.length !== options.length) report(`${sku}: needs one value per option`);
      variant.options.forEach((value, index) => {
        if (options[index] && !options[index].values.includes(value)) report(`${sku}: "${value}" is not a value of ${options[index].name}`);
      });
      const combination = JSON.stringify(variant.options);
      if (combinations.has(combination)) report(`${sku}: repeats the option combination ${combination}`);
      combinations.add(combination);
      if (!PRICE.test(price)) report(`${sku}: price "${price}" must look like 8.50`);
      if (compareAtPrice != null && !(PRICE.test(compareAtPrice) && Number(compareAtPrice) > Number(price))) {
        report(`${sku}: compareAtPrice must be a price above ${price}`);
      }
      if (!Number.isInteger(inventory) || inventory < 0) report(`${sku}: inventory must be a whole number, 0 or more`);
    }

    for (const [key, value] of Object.entries(product.metafields ?? {})) {
      const definition = metafields.get(key);
      if (!definition) report(`${at}: metafield "${key}" is not defined`);
      else if (!TYPE_CHECKS[definition.type]?.(value)) report(`${at}: ${key} is not a valid ${definition.type}`);
      else if (
        definition.type === 'metaobject_reference' &&
        !catalog.metaobjects.some((entry) => entry.type === definition.metaobjectType && entry.handle === value)
      ) {
        report(`${at}: unknown ${definition.metaobjectType} "${value}"`);
      }
    }
  }

  const collectionHandles = checkHandles('collection', catalog.collections);
  for (const { handle, rule } of catalog.collections) {
    if (!['TYPE', 'TAG'].includes(rule?.column) || rule.relation !== 'EQUALS' || !isText(rule.condition)) {
      report(`${handle}: rule must be TYPE or TAG, EQUALS, and a condition`);
    }
  }

  checkHandles('menu', catalog.menus);
  const checkItems = (items, depth, at) => {
    if (depth > MENU_DEPTH) return report(`${at}: menu is deeper than ${MENU_DEPTH} levels`);
    const titles = new Set();
    for (const item of items) {
      if (!isText(item.title)) report(`${at}: every menu item needs a title`);
      // Items are matched by title between runs, so siblings must differ.
      if (titles.has(item.title)) report(`${at}: two items called "${item.title}"`);
      titles.add(item.title);
      if (item.collection && !collectionHandles.has(item.collection)) report(`${at}: unknown collection "${item.collection}"`);
      if (item.product && !productHandles.has(item.product)) report(`${at}: unknown product "${item.product}"`);
      if (item.items?.length) checkItems(item.items, depth + 1, at);
    }
  };
  for (const menu of catalog.menus) checkItems(menu.items, 1, menu.handle);

  // The repository is public and all data is made up: only reserved addresses and numbers.
  const scan = (value) => {
    if (typeof value === 'string') {
      for (const email of value.match(EMAIL) ?? []) {
        if (!email.toLowerCase().endsWith('@example.com')) report(`email address "${email}" must end in @example.com`);
      }
      for (const phone of value.match(PHONE) ?? []) {
        if (!/555[-. ]01\d\d$/.test(phone)) report(`phone number "${phone}" must be in the 555-01xx range`);
      }
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(scan);
    }
  };
  scan(catalog);

  return problems;
}
