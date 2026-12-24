// Pure builders: catalogue entry (plus ids from earlier responses) -> { name, query, variables }.
// Writers return null when the store already matches, so a second run converges instead of repeating.
//
// Built against GraphQL Admin API 2026-10, checked on 2026-12-24 against that version's schema and
// https://shopify.dev/docs/api/admin-graphql/latest/ :
//   mutations/{productSet, productDelete, collectionCreate, collectionUpdate, menuCreate, menuUpdate,
//     collectionDelete, metafieldsDelete, publishablePublish, metafieldDefinitionCreate, metafieldDefinitionUpdate,
//     metaobjectDefinitionCreate, metaobjectDefinitionUpdate, metaobjectUpsert, metaobjectDelete}
//   queries/{collections, products, productByIdentifier, collectionByIdentifier, menus, publications, locations,
//     metafieldDefinitions, metaobjectDefinitionByType, metaobjects}
//   https://shopify.dev/docs/apps/build/custom-data/metafields/list-of-data-types
//   https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant

export const API_VERSION = '2026-10';

const op = (name, query, variables = {}) => ({ name, query, variables });
const NAMESPACE = 'specs';
const USER_ERRORS = 'userErrors { field message }';

// ---------------------------------------------------------------- reads

export const readLocations = () =>
  op('locations', `query SeedLocations { locations(first: 50) { nodes { id isActive fulfillsOnlineOrders } } }`);

export const readPublications = () =>
  op('publications', `query SeedPublications {
  publications(first: 50) { nodes { id catalog { title ... on AppCatalog { apps(first: 1) { nodes { handle } } } } } }
}`);

export const readMetaobjectDefinition = (type) =>
  op(`metaobjectDefinitionByType ${type}`, `query SeedMetaobjectDefinition($type: String!) {
  metaobjectDefinitionByType(type: $type) {
    id name displayNameKey
    access { storefront }
    capabilities { publishable { enabled } renderable { enabled data { metaTitleKey metaDescriptionKey } } onlineStore { enabled data { urlHandle } } }
    fieldDefinitions { key name required type { name } validations { name value } }
  }
}`, { type });

export const readMetafieldDefinitions = () =>
  op('metafieldDefinitions', `query SeedMetafieldDefinitions($namespace: String!) {
  metafieldDefinitions(first: 100, ownerType: PRODUCT, namespace: $namespace) {
    nodes { id key name description type { name } access { storefront } validations { name value } }
  }
}`, { namespace: NAMESPACE });

export const readCollection = (handle) =>
  op(`collectionByIdentifier ${handle}`, `query SeedCollection($identifier: CollectionIdentifierInput!) {
  collectionByIdentifier(identifier: $identifier) {
    id title descriptionHtml
    sources {
      id
      ... on CollectionConditionsSource {
        inclusion {
          conditions {
            ... on CollectionSourceInclusionConditionProductType { typeRelation: relation values }
            ... on CollectionSourceInclusionConditionProductTag { tagRelation: relation values }
          }
        }
      }
    }
  }
}`, { identifier: { handle } });

export const readProduct = (handle) =>
  op(`productByIdentifier ${handle}`, `query SeedProduct($identifier: ProductIdentifierInput!) {
  productByIdentifier(identifier: $identifier) {
    id
    options { id name optionValues { id name } }
    variants(first: 100) { nodes { id sku selectedOptions { name value } } }
    media(first: 20) { nodes { id status mediaContentType ... on MediaImage { image { url } } } }
    metafields(first: 100, namespace: "${NAMESPACE}") { nodes { key } }
  }
}`, { identifier: { handle } });

export const listProducts = (after = null) =>
  op('products', `query SeedProducts($after: String) {
  products(first: 250, after: $after) { nodes { id handle } pageInfo { hasNextPage endCursor } }
}`, { after });

export const listCollections = (after = null) =>
  op('collections', `query SeedCollections($after: String) {
  collections(first: 250, after: $after) { nodes { id handle } pageInfo { hasNextPage endCursor } }
}`, { after });

export const listMetaobjects = (type, after = null) =>
  op(`metaobjects ${type}`, `query SeedMetaobjects($type: String!, $after: String) {
  metaobjects(type: $type, first: 250, after: $after) { nodes { id handle } pageInfo { hasNextPage endCursor } }
}`, { type, after });

const MENU_ITEM = 'id title type resourceId url tags';
export const readMenus = () =>
  op('menus', `query SeedMenus {
  menus(first: 50) { nodes { id handle title items { ${MENU_ITEM} items { ${MENU_ITEM} items { ${MENU_ITEM} } } } } }
}`);

// ---------------------------------------------------------------- metaobjects

const fieldValidations = (field) => (field.choices ? [{ name: 'choices', value: JSON.stringify(field.choices) }] : []);

const fieldInput = (field) => ({
  key: field.key,
  name: field.name,
  required: field.required === true,
  validations: fieldValidations(field),
});

const sameValidations = (desired, current) => {
  const normal = (list) => JSON.stringify(list.map(({ name, value }) => [name, value.replace(/,\s+(?=")/g, ',')]).sort());
  return normal(desired) === normal(current);
};

function capabilities({ onlineStore, fields }) {
  if (!onlineStore) return undefined;
  const data = { metaTitleKey: 'title' };
  if (fields.some((field) => field.key === 'summary')) data.metaDescriptionKey = 'summary';
  return {
    publishable: { enabled: true },
    renderable: { enabled: true, data },
    onlineStore: { enabled: true, data: { urlHandle: onlineStore.urlHandle } },
  };
}

export function createMetaobjectDefinition(definition) {
  return op(`metaobjectDefinitionCreate ${definition.type}`, `mutation SeedMetaobjectDefinitionCreate($definition: MetaobjectDefinitionCreateInput!) {
  metaobjectDefinitionCreate(definition: $definition) { metaobjectDefinition { id } ${USER_ERRORS} }
}`, {
    definition: {
      type: definition.type,
      name: definition.name,
      displayNameKey: definition.displayNameKey,
      access: { storefront: 'PUBLIC_READ' },
      capabilities: capabilities(definition),
      fieldDefinitions: definition.fields.map((field) => ({ type: field.type, ...fieldInput(field) })),
    },
  });
}

export function updateMetaobjectDefinition(definition, existing) {
  const current = new Map(existing.fieldDefinitions.map((field) => [field.key, field]));
  const fieldDefinitions = [];
  for (const field of definition.fields) {
    const found = current.get(field.key);
    if (!found) {
      fieldDefinitions.push({ create: { type: field.type, ...fieldInput(field) } });
      continue;
    }
    if (found.type.name !== field.type) {
      throw new Error(`${definition.type}.${field.key} is ${found.type.name} in the store and cannot become ${field.type}: delete the field there first`);
    }
    if (found.name !== field.name || found.required !== (field.required === true) || !sameValidations(fieldValidations(field), found.validations)) {
      fieldDefinitions.push({ update: fieldInput(field) });
    }
  }

  const wanted = capabilities(definition);
  const has = existing.capabilities ?? {};
  const capabilitiesMatch =
    !wanted ||
    (has.publishable?.enabled &&
      has.renderable?.enabled &&
      has.onlineStore?.enabled &&
      has.onlineStore.data?.urlHandle === wanted.onlineStore.data.urlHandle);
  const unchanged =
    fieldDefinitions.length === 0 &&
    capabilitiesMatch &&
    existing.name === definition.name &&
    existing.displayNameKey === definition.displayNameKey &&
    existing.access?.storefront === 'PUBLIC_READ';
  if (unchanged) return null;

  return op(`metaobjectDefinitionUpdate ${definition.type}`, `mutation SeedMetaobjectDefinitionUpdate($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
  metaobjectDefinitionUpdate(id: $id, definition: $definition) { metaobjectDefinition { id } ${USER_ERRORS} }
}`, {
    id: existing.id,
    definition: {
      name: definition.name,
      displayNameKey: definition.displayNameKey,
      access: { storefront: 'PUBLIC_READ' },
      capabilities: wanted,
      fieldDefinitions,
    },
  });
}

const serialise = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

export function upsertMetaobject(definition, { type, handle, fields }) {
  // Every defined field is sent, so a value removed from the catalogue is cleared in the store.
  const metaobject = {
    fields: definition.fields.map(({ key }) => ({ key, value: fields[key] === undefined ? '' : serialise(fields[key]) })),
  };
  if (definition.onlineStore) metaobject.capabilities = { publishable: { status: 'ACTIVE' } };
  return op(`metaobjectUpsert ${type}/${handle}`, `mutation SeedMetaobjectUpsert($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
  metaobjectUpsert(handle: $handle, metaobject: $metaobject) { metaobject { id handle } ${USER_ERRORS} }
}`, { handle: { type, handle }, metaobject });
}

export const deleteMetaobject = ({ id, handle }) =>
  op(`metaobjectDelete ${handle}`, `mutation SeedMetaobjectDelete($id: ID!) {
  metaobjectDelete(id: $id) { deletedId ${USER_ERRORS} }
}`, { id });

// ---------------------------------------------------------------- metafield definitions

function metafieldValidations(definition, refs) {
  if (definition.type !== 'metaobject_reference') return [];
  const id = need(refs.metaobjectDefinitionIds, definition.metaobjectType, 'metaobject definition');
  return [{ name: 'metaobject_definition_id', value: id }];
}

function need(map, key, what) {
  const id = map?.[key];
  if (!id) throw new Error(`No id for ${what} "${key}"`);
  return id;
}

export function createMetafieldDefinition(definition, refs) {
  const { ownerType, namespace, key, name, type, description } = definition;
  return op(`metafieldDefinitionCreate ${namespace}.${key}`, `mutation SeedMetafieldDefinitionCreate($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) { createdDefinition { id } ${USER_ERRORS} }
}`, {
    definition: {
      ownerType, namespace, key, name, type, description,
      pin: true,
      access: { storefront: 'PUBLIC_READ' },
      validations: metafieldValidations(definition, refs),
    },
  });
}

export function updateMetafieldDefinition(definition, existing, refs) {
  const { ownerType, namespace, key, name, type, description } = definition;
  if (existing.type.name !== type) {
    throw new Error(`${namespace}.${key} is ${existing.type.name} in the store and cannot become ${type}: delete the definition there first`);
  }
  const validations = metafieldValidations(definition, refs);
  const unchanged =
    existing.name === name &&
    existing.description === description &&
    existing.access?.storefront === 'PUBLIC_READ' &&
    sameValidations(validations, existing.validations);
  if (unchanged) return null;
  return op(`metafieldDefinitionUpdate ${namespace}.${key}`, `mutation SeedMetafieldDefinitionUpdate($definition: MetafieldDefinitionUpdateInput!) {
  metafieldDefinitionUpdate(definition: $definition) { updatedDefinition { id } ${USER_ERRORS} }
}`, { definition: { ownerType, namespace, key, name, description, access: { storefront: 'PUBLIC_READ' }, validations } });
}

// ---------------------------------------------------------------- collections and publishing

function conditionsSource({ title, rule }) {
  const value = { values: [rule.condition], matchType: 'ANY' };
  const condition =
    rule.column === 'TAG'
      ? { productTag: { relation: 'TAGGED_WITH', ...value } }
      : { productType: { relation: 'EQUALS', ...value } };
  return { source: { title, inclusion: { matchType: 'ALL', conditions: [condition] } } };
}

function sourceMatches(sources, rule) {
  const conditions = sources.length === 1 ? sources[0].inclusion?.conditions : undefined;
  if (conditions?.length !== 1) return false;
  const [condition] = conditions;
  const relation = rule.column === 'TAG' ? condition.tagRelation === 'TAGGED_WITH' : condition.typeRelation === 'EQUALS';
  return relation && condition.values.length === 1 && condition.values[0] === rule.condition;
}

export function createCollection(collection) {
  const { handle, title, descriptionHtml } = collection;
  return op(`collectionCreate ${handle}`, `mutation SeedCollectionCreate($collection: CollectionCreateInput!) {
  collectionCreate(collection: $collection) { collection { id } ${USER_ERRORS} }
}`, { collection: { handle, title, descriptionHtml, sources: [conditionsSource(collection)] } });
}

export function updateCollection(collection, existing) {
  const { handle, title, descriptionHtml, rule } = collection;
  const sourceOk = sourceMatches(existing.sources, rule);
  if (sourceOk && existing.title === title && existing.descriptionHtml === descriptionHtml) return null;
  const input = { id: existing.id, title, descriptionHtml };
  if (!sourceOk) {
    input.sourcesToDelete = existing.sources.map((source) => source.id);
    input.sourcesToCreate = [conditionsSource(collection)];
  }
  return op(`collectionUpdate ${handle}`, `mutation SeedCollectionUpdate($collection: CollectionUpdateInput!) {
  collectionUpdate(collection: $collection) { collection { id } ${USER_ERRORS} }
}`, { collection: input });
}

export const publish = (handle, id, publicationId) =>
  op(`publishablePublish ${handle}`, `mutation SeedPublish($id: ID!, $input: [PublicationInput!]!) {
  publishablePublish(id: $id, input: $input) { ${USER_ERRORS} }
}`, { id, input: [{ publicationId }] });

export const deleteCollection = ({ id, handle }) =>
  op(`collectionDelete ${handle}`, `mutation SeedCollectionDelete($input: CollectionDeleteInput!) {
  collectionDelete(input: $input) { deletedCollectionId ${USER_ERRORS} }
}`, { input: { id } });

// ---------------------------------------------------------------- products

/** The file name carries a content hash: it is how a later run knows the image is already there. */
export const imageName = (handle, hash) => (hash ? `${handle}-${hash}` : handle);

function productFiles(product, existing, { imageBase, imageHash }) {
  const name = imageName(product.handle, imageHash);
  const media = existing?.media.nodes ?? [];
  const reuse =
    media.find((node) => node.image?.url.split('?')[0].split('/').pop().startsWith(name)) ??
    // An image still processing has no URL to compare yet: uploading again would duplicate it.
    media.find((node) => node.mediaContentType === 'IMAGE' && !node.image && ['UPLOADED', 'PROCESSING'].includes(node.status));
  if (reuse) return [{ id: reuse.id }];
  return [{
    originalSource: new URL(product.image, imageBase).href,
    filename: `${name}.png`,
    contentType: 'IMAGE',
    alt: product.title,
  }];
}

function metafieldValue(definition, value, refs) {
  if (definition.type === 'metaobject_reference') {
    return need(refs.metaobjectIds, `${definition.metaobjectType}/${value}`, 'metaobject');
  }
  return serialise(value);
}

/** Removes specs the catalogue no longer lists for a product. */
export function deleteStaleSpecs(product, existing) {
  const stale = (existing?.metafields.nodes ?? []).filter(({ key }) => !Object.hasOwn(product.metafields, key));
  if (stale.length === 0) return null;
  return op(`metafieldsDelete ${product.handle}`, `mutation SeedMetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
  metafieldsDelete(metafields: $metafields) { ${USER_ERRORS} }
}`, { metafields: stale.map(({ key }) => ({ ownerId: existing.id, namespace: NAMESPACE, key })) });
}

/**
 * productSet deletes whatever a list field leaves out and recreates entries sent without an id,
 * so ids of existing options, values and variants are carried over.
 */
export function setProduct(product, { definitions, refs, existing = null, imageBase, imageHash }) {
  // A product without options still needs Shopify's single default option.
  const options = product.options.length ? product.options : [{ name: 'Title', values: ['Default Title'] }];
  const valuesOf = (variant) => (product.options.length ? variant.options : ['Default Title']);

  const productOptions = options.map((option, index) => {
    const found = existing?.options.find((candidate) => candidate.name === option.name);
    return {
      ...(found && { id: found.id }),
      name: option.name,
      position: index + 1,
      values: option.values.map((name) => {
        const value = found?.optionValues.find((candidate) => candidate.name === name);
        return value ? { id: value.id, name } : { name };
      }),
    };
  });

  const current = existing?.variants.nodes ?? [];
  const sameOptions = (node, values) =>
    options.every((option, index) => node.selectedOptions.some((selected) => selected.name === option.name && selected.value === values[index]));

  // A node may be claimed once: every SKU match is settled before option combinations are tried.
  const claimed = new Set();
  const claim = (matches) => {
    const node = current.find((candidate) => !claimed.has(candidate) && matches(candidate));
    if (node) claimed.add(node);
    return node;
  };
  const bySku = product.variants.map((variant) => claim((node) => node.sku === variant.sku));
  const matched = product.variants.map((variant, index) => bySku[index] ?? claim((node) => sameOptions(node, valuesOf(variant))));

  const variants = product.variants.map((variant, index) => {
    const values = valuesOf(variant);
    const found = matched[index];
    return {
      ...(found && { id: found.id }),
      position: index + 1,
      optionValues: options.map((option, i) => ({ optionName: option.name, name: values[i] })),
      sku: variant.sku,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      inventoryPolicy: 'DENY',
      inventoryItem: { tracked: true, sku: variant.sku },
      inventoryQuantities: [{ locationId: refs.locationId, name: 'available', quantity: variant.inventory }],
    };
  });

  const metafields = Object.entries(product.metafields).map(([key, value]) => {
    const definition = definitions.find((candidate) => candidate.key === key);
    return { namespace: definition.namespace, key, type: definition.type, value: metafieldValue(definition, value, refs) };
  });

  const { handle, title, descriptionHtml, vendor, productType, tags } = product;
  return op(`productSet ${handle}`, `mutation SeedProductSet($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
  productSet(identifier: $identifier, input: $input, synchronous: true) { product { id } ${USER_ERRORS} }
}`, {
    identifier: { handle },
    input: {
      handle, title, descriptionHtml, vendor, productType, tags,
      status: 'ACTIVE',
      productOptions,
      variants,
      metafields,
      files: productFiles(product, existing, { imageBase, imageHash }),
    },
  });
}

export const deleteProduct = ({ id, handle }) =>
  op(`productDelete ${handle}`, `mutation SeedProductDelete($input: ProductDeleteInput!) {
  productDelete(input: $input) { deletedProductId ${USER_ERRORS} }
}`, { input: { id } });

// ---------------------------------------------------------------- menus

function desiredItem(item, refs, inheritedCollection) {
  const collection = item.collection ?? inheritedCollection;
  let target;
  if (item.product) target = { type: 'PRODUCT', resourceId: need(refs.productIds, item.product, 'product') };
  else if (item.url) target = item.url === '/search' ? { type: 'SEARCH' } : { type: 'HTTP', url: item.url };
  // A heading with no target of its own links to the collection above it.
  else if (collection) target = { type: 'COLLECTION', resourceId: need(refs.collectionIds, collection, 'collection') };
  else target = { type: 'FRONTPAGE' };
  return { title: item.title, ...target, items: (item.items ?? []).map((child) => desiredItem(child, refs, collection)) };
}

const keptItem = (item) => ({
  id: item.id,
  title: item.title,
  type: item.type,
  ...(item.resourceId && { resourceId: item.resourceId }),
  ...(item.type === 'HTTP' && { url: item.url }),
  ...(item.tags?.length && { tags: item.tags }),
  items: (item.items ?? []).map(keptItem),
});

/** Titles identify an item between runs. Items the catalogue does not list survive unless pruning. */
function mergeItems(desired, existing, prune) {
  const unmatched = [...existing];
  const merged = desired.map((item) => {
    const index = unmatched.findIndex((candidate) => candidate.title === item.title);
    const [found] = index === -1 ? [] : unmatched.splice(index, 1);
    return { ...(found && { id: found.id }), ...item, items: mergeItems(item.items, found?.items ?? [], prune) };
  });
  return prune ? merged : [...merged, ...unmatched.map(keptItem)];
}

const shape = (items) =>
  items.map((item) => [item.title, item.type, item.resourceId ?? null, item.type === 'HTTP' ? item.url : null, shape(item.items ?? [])]);

/** Paths of the items a prune would remove. */
export function strayMenuItems(catalogItems, existingItems, path) {
  const unmatched = [...catalogItems];
  return existingItems.flatMap((found) => {
    const index = unmatched.findIndex((item) => item.title === found.title);
    const here = `${path} > ${found.title}`;
    if (index === -1) return [here];
    const [item] = unmatched.splice(index, 1);
    return strayMenuItems(item.items ?? [], found.items ?? [], here);
  });
}

export function createMenu(menu, refs) {
  return op(`menuCreate ${menu.handle}`, `mutation SeedMenuCreate($title: String!, $handle: String!, $items: [MenuItemCreateInput!]!) {
  menuCreate(title: $title, handle: $handle, items: $items) { menu { id } ${USER_ERRORS} }
}`, { title: menu.title, handle: menu.handle, items: menu.items.map((item) => desiredItem(item, refs)) });
}

export function updateMenu(menu, existing, refs, { prune = false } = {}) {
  const items = mergeItems(menu.items.map((item) => desiredItem(item, refs)), existing.items, prune);
  if (existing.title === menu.title && JSON.stringify(shape(items)) === JSON.stringify(shape(existing.items))) return null;
  // The handle is left out: default menus refuse a change of handle.
  return op(`menuUpdate ${menu.handle}`, `mutation SeedMenuUpdate($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
  menuUpdate(id: $id, title: $title, items: $items) { menu { id } ${USER_ERRORS} }
}`, { id: existing.id, title: menu.title, items });
}
