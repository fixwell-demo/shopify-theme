#!/usr/bin/env node
// Brings a development store in line with data/catalog.json. Without --apply nothing is sent.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCatalog, validateCatalog } from './catalog.mjs';
import { createAdminClient, fetchAccessToken } from './client.mjs';
import * as ops from './operations.mjs';

const ROOT = new URL('../../', import.meta.url);
const DEFAULT_IMAGE_BASE = 'https://raw.githubusercontent.com/fixwell-demo/shopify-theme/main/';

const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

export function planSeed(catalog, { prune = false } = {}) {
  const variants = catalog.products.reduce((total, product) => total + product.variants.length, 0);
  const steps = [
    count(catalog.metaobjectDefinitions.length, 'metaobject definition'),
    count(catalog.metaobjects.length, 'metaobject'),
    count(catalog.metafieldDefinitions.length, 'metafield definition'),
    count(catalog.collections.length, 'collection'),
    `${count(catalog.products.length, 'product')} (${count(variants, 'variant')})`,
    count(catalog.menus.length, 'menu'),
  ];
  return {
    lines: [...steps.map((step, index) => `${index + 1}. ${step}`), ...(prune ? ['7. delete what the catalogue does not list'] : [])],
    summary: steps.join(', '),
  };
}

export async function runSeed({ catalog, client, prune = false, log = console.log, imageBase = DEFAULT_IMAGE_BASE, imageHashes = {} }) {
  async function run(operation) {
    try {
      return await client.request(operation.query, operation.variables);
    } catch (error) {
      throw new Error(`${operation.name} failed: ${error.message}`, { cause: error });
    }
  }
  async function write(operation) {
    if (!operation) return null;
    log(`  ${operation.name}`);
    return run(operation);
  }
  async function all(build, field) {
    const nodes = [];
    let after = null;
    do {
      const page = (await run(build(after)))[field];
      nodes.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    return nodes;
  }

  const refs = { metaobjectDefinitionIds: {}, metaobjectIds: {}, collectionIds: {}, productIds: {} };

  const location = (await run(ops.readLocations())).locations.nodes.find((node) => node.isActive && node.fulfillsOnlineOrders);
  if (!location) throw new Error('The store has no active location that fulfils online orders');
  refs.locationId = location.id;
  const onlineStore = (await run(ops.readPublications())).publications.nodes.find(
    ({ catalog: found }) => found?.apps?.nodes[0]?.handle === 'online_store' || /online store/i.test(found?.title ?? ''),
  );
  if (!onlineStore) throw new Error('The store has no Online Store publication');
  refs.publicationId = onlineStore.id;

  const menus = (await run(ops.readMenus())).menus.nodes;

  const strays = { products: [], metaobjects: [] };
  if (prune) {
    const products = new Set(catalog.products.map((product) => product.handle));
    strays.products = (await all(ops.listProducts, 'products')).filter((node) => !products.has(node.handle));
    for (const { type } of catalog.metaobjectDefinitions) {
      const wanted = new Set(catalog.metaobjects.filter((entry) => entry.type === type).map((entry) => entry.handle));
      const found = await all((after) => ops.listMetaobjects(type, after), 'metaobjects');
      strays.metaobjects.push(...found.filter((node) => !wanted.has(node.handle)).map((node) => ({ ...node, type })));
    }
    const lines = [
      ...strays.products.map((node) => `product ${node.handle}`),
      ...strays.metaobjects.map((node) => `${node.type} ${node.handle}`),
      ...catalog.menus.flatMap((menu) => {
        const found = menus.find((candidate) => candidate.handle === menu.handle);
        return found ? ops.strayMenuItems(menu.items, found.items, menu.handle).map((path) => `menu item ${path}`) : [];
      }),
    ];
    log(lines.length ? `Prune will delete (${lines.length}):` : 'Prune: nothing to delete');
    for (const line of lines) log(`  - ${line}`);
  }

  log('Metaobject definitions');
  for (const definition of catalog.metaobjectDefinitions) {
    const existing = (await run(ops.readMetaobjectDefinition(definition.type))).metaobjectDefinitionByType;
    if (existing) {
      await write(ops.updateMetaobjectDefinition(definition, existing));
      refs.metaobjectDefinitionIds[definition.type] = existing.id;
    } else {
      const data = await write(ops.createMetaobjectDefinition(definition));
      refs.metaobjectDefinitionIds[definition.type] = data.metaobjectDefinitionCreate.metaobjectDefinition.id;
    }
  }

  log('Metaobjects');
  for (const entry of catalog.metaobjects) {
    const definition = catalog.metaobjectDefinitions.find((candidate) => candidate.type === entry.type);
    const data = await write(ops.upsertMetaobject(definition, entry));
    refs.metaobjectIds[`${entry.type}/${entry.handle}`] = data.metaobjectUpsert.metaobject.id;
  }

  log('Metafield definitions');
  const metafields = (await run(ops.readMetafieldDefinitions())).metafieldDefinitions.nodes;
  for (const definition of catalog.metafieldDefinitions) {
    const existing = metafields.find((candidate) => candidate.key === definition.key);
    await write(existing ? ops.updateMetafieldDefinition(definition, existing, refs) : ops.createMetafieldDefinition(definition, refs));
  }

  log('Collections');
  for (const collection of catalog.collections) {
    const existing = (await run(ops.readCollection(collection.handle))).collectionByIdentifier;
    let id = existing?.id;
    if (existing) await write(ops.updateCollection(collection, existing));
    else id = (await write(ops.createCollection(collection))).collectionCreate.collection.id;
    refs.collectionIds[collection.handle] = id;
    await write(ops.publish(collection.handle, id, refs.publicationId));
  }

  log('Products');
  for (const product of catalog.products) {
    const existing = (await run(ops.readProduct(product.handle))).productByIdentifier;
    const data = await write(
      ops.setProduct(product, {
        definitions: catalog.metafieldDefinitions,
        refs,
        existing,
        imageBase,
        imageHash: imageHashes[product.handle],
      }),
    );
    const { id } = data.productSet.product;
    refs.productIds[product.handle] = id;
    await write(ops.publish(product.handle, id, refs.publicationId));
  }

  log('Menus');
  for (const menu of catalog.menus) {
    const existing = menus.find((candidate) => candidate.handle === menu.handle);
    await write(existing ? ops.updateMenu(menu, existing, refs, { prune }) : ops.createMenu(menu, refs));
  }

  // Deletions come last: a run that fails earlier has removed nothing.
  for (const node of strays.products) await write(ops.deleteProduct(node));
  for (const node of strays.metaobjects) await write(ops.deleteMetaobject(node));
}

function hashImages(catalog) {
  return Object.fromEntries(
    catalog.products.map((product) => [product.handle, createHash('sha256').update(readFileSync(new URL(product.image, ROOT))).digest('hex').slice(0, 8)]),
  );
}

async function connect(env, fetch) {
  const store = env.SHOPIFY_FLAG_STORE;
  const missing = [];
  if (!store) missing.push('SHOPIFY_FLAG_STORE');
  const useCredentials = !env.SHOPIFY_ADMIN_TOKEN && env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET;
  if (!env.SHOPIFY_ADMIN_TOKEN && !useCredentials) {
    missing.push('SHOPIFY_ADMIN_TOKEN (or SHOPIFY_CLIENT_ID with SHOPIFY_CLIENT_SECRET)');
  }
  if (missing.length) throw new Error(`Missing environment variable: ${missing.join(', ')}`);
  const token = useCredentials
    ? await fetchAccessToken({ store, clientId: env.SHOPIFY_CLIENT_ID, clientSecret: env.SHOPIFY_CLIENT_SECRET, fetch })
    : env.SHOPIFY_ADMIN_TOKEN;
  return createAdminClient({ store, token, apiVersion: ops.API_VERSION, fetch });
}

/** Returns the exit code. */
export async function main(argv, env, { fetch = globalThis.fetch, log = console.log, error = console.error } = {}) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { apply: { type: 'boolean' }, prune: { type: 'boolean' }, 'image-base': { type: 'string' } },
    });
    const catalog = loadCatalog(fileURLToPath(new URL('data/catalog.json', ROOT)));
    const problems = validateCatalog(catalog);
    if (problems.length) throw new Error(`data/catalog.json is not valid:\n  ${problems.join('\n  ')}`);

    const { lines, summary } = planSeed(catalog, values);
    if (!values.apply) {
      for (const line of lines) log(line);
      log(`Dry run: ${summary}. No request was made; add --apply to write to the store.`);
      return 0;
    }
    const base = values['image-base'] || env.SEED_IMAGE_BASE || DEFAULT_IMAGE_BASE;
    await runSeed({
      catalog,
      client: await connect(env, fetch),
      prune: values.prune,
      log,
      imageBase: base.endsWith('/') ? base : `${base}/`,
      imageHashes: hashImages(catalog),
    });
    log(`Done: ${summary}.`);
    return 0;
  } catch (failure) {
    error(failure.message);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
