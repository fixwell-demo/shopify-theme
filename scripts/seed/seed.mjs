#!/usr/bin/env node
// Brings a development store in line with data/catalog.json. Without --apply nothing is sent.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCatalog, validateCatalog } from './catalog.mjs';
import { createAdminClient, createCliClient, fetchAccessToken } from './client.mjs';
import * as ops from './operations.mjs';

const ROOT = new URL('../../', import.meta.url);
const DEFAULT_IMAGE_BASE = 'https://raw.githubusercontent.com/fixwell-demo/shopify-theme/main/';

const count = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

function pruneLine(catalog, number) {
  const types = catalog.metaobjectDefinitions.map((definition) => definition.type).join(' and ');
  return `${number}. delete products, collections, ${types} entries the catalogue does not list, and unlisted items in its menus (other menus are left alone)`;
}

function assertValid(catalog) {
  const problems = validateCatalog(catalog);
  if (problems.length) throw new Error(`data/catalog.json is not valid:\n  ${problems.join('\n  ')}`);
}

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
    lines: [...steps.map((step, index) => `${index + 1}. ${step}`), ...(prune ? [pruneLine(catalog, steps.length + 1)] : [])],
    summary: steps.join(', '),
  };
}

export async function runSeed({ catalog, client, prune = false, log = console.log, imageBase = DEFAULT_IMAGE_BASE, imageHashes = {} }) {
  // An emptied or half-written catalogue must not wipe the store.
  if (prune && catalog?.products?.length === 0) throw new Error('Refusing to prune: the catalogue has no products');
  assertValid(catalog);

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

  const strays = { products: [], collections: [], metaobjects: [] };
  if (prune) {
    const products = new Set(catalog.products.map((product) => product.handle));
    strays.products = (await all(ops.listProducts, 'products')).filter((node) => !products.has(node.handle));
    const collections = new Set(catalog.collections.map((collection) => collection.handle));
    strays.collections = (await all(ops.listCollections, 'collections')).filter((node) => !collections.has(node.handle));
    for (const { type } of catalog.metaobjectDefinitions) {
      const wanted = new Set(catalog.metaobjects.filter((entry) => entry.type === type).map((entry) => entry.handle));
      const found = await all((after) => ops.listMetaobjects(type, after), 'metaobjects');
      strays.metaobjects.push(...found.filter((node) => !wanted.has(node.handle)).map((node) => ({ ...node, type })));
    }
    const lines = [
      ...strays.products.map((node) => `product ${node.handle}`),
      ...strays.collections.map((node) => `collection ${node.handle}`),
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
    await write(ops.deleteStaleSpecs(product, existing));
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
  for (const node of strays.collections) await write(ops.deleteCollection(node));
  for (const node of strays.metaobjects) await write(ops.deleteMetaobject(node));
}

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 8);

/**
 * Shopify copies each picture from the image base, while the hash in its file name comes from the
 * local file. If the two differ the store would keep the wrong picture under the right name for good.
 */
async function verifyImages(catalog, imageBase, fetch) {
  const hashes = {};
  const wrong = [];
  for (const { handle, image } of catalog.products) {
    hashes[handle] = hash(readFileSync(new URL(image, ROOT)));
    try {
      const response = await fetch(new URL(image, imageBase).href);
      if (!response.ok) wrong.push(`${image} (HTTP ${response.status})`);
      else if (hash(Buffer.from(await response.arrayBuffer())) !== hashes[handle]) wrong.push(`${image} (differs from the local file)`);
    } catch {
      wrong.push(`${image} (could not be fetched)`);
    }
  }
  if (wrong.length) {
    throw new Error(`Images on the image base do not match:\n  ${wrong.join('\n  ')}\nmerge the images to the image base first, or set SEED_IMAGE_BASE`);
  }
  return hashes;
}

const CREDENTIALS = ['SHOPIFY_ADMIN_TOKEN', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET'];

/** One way in per run: --via-cli and credentials in the environment do not mix. */
function assertEnv(env, viaCli) {
  if (viaCli) {
    const set = CREDENTIALS.filter((name) => env[name]);
    if (set.length) throw new Error(`--via-cli uses the Shopify CLI's own authorisation: unset ${set.join(', ')}, or drop the flag`);
  }
  const missing = [];
  if (!env.SHOPIFY_FLAG_STORE) missing.push('SHOPIFY_FLAG_STORE');
  if (!viaCli && !env.SHOPIFY_ADMIN_TOKEN && !(env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET)) {
    missing.push('SHOPIFY_ADMIN_TOKEN (or SHOPIFY_CLIENT_ID with SHOPIFY_CLIENT_SECRET, or pass --via-cli)');
  }
  if (missing.length) throw new Error(`Missing environment variable: ${missing.join(', ')}`);
}

async function connect(env, { viaCli, fetch, run }) {
  const store = env.SHOPIFY_FLAG_STORE;
  if (viaCli) return createCliClient({ store, apiVersion: ops.API_VERSION, run });
  const useCredentials = !env.SHOPIFY_ADMIN_TOKEN;
  const token = useCredentials
    ? await fetchAccessToken({ store, clientId: env.SHOPIFY_CLIENT_ID, clientSecret: env.SHOPIFY_CLIENT_SECRET, fetch })
    : env.SHOPIFY_ADMIN_TOKEN;
  return createAdminClient({ store, token, apiVersion: ops.API_VERSION, fetch });
}

const loadRepoCatalog = () => loadCatalog(fileURLToPath(new URL('data/catalog.json', ROOT)));

/** Returns the exit code. */
export async function main(argv, env, { fetch = globalThis.fetch, log = console.log, error = console.error, load = loadRepoCatalog, run } = {}) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: { apply: { type: 'boolean' }, prune: { type: 'boolean' }, 'via-cli': { type: 'boolean' }, 'image-base': { type: 'string' } },
    });
    const catalog = load();
    assertValid(catalog);

    const { lines, summary } = planSeed(catalog, values);
    if (!values.apply) {
      for (const line of lines) log(line);
      log(`Dry run: ${summary}. No request was made; add --apply to write to the store.`);
      return 0;
    }
    const base = values['image-base'] || env.SEED_IMAGE_BASE || DEFAULT_IMAGE_BASE;
    const imageBase = base.endsWith('/') ? base : `${base}/`;
    const viaCli = values['via-cli'];
    assertEnv(env, viaCli);
    const imageHashes = await verifyImages(catalog, imageBase, fetch);
    await runSeed({ catalog, client: await connect(env, { viaCli, fetch, run }), prune: values.prune, log, imageBase, imageHashes });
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
