/** An in-memory stand-in for the Admin API: remembers what was written so a second run can read it. */
export function fakeStore({ menus = [], products = [], collections = [], metaobjects = [], fail = null } = {}) {
  const state = {
    definitions: new Map(),
    metafields: new Map(),
    collections: new Map(collections.map((handle) => [handle, { id: `gid://Collection/${handle}`, handle, sources: [] }])),
    products: new Map(products.map((handle) => [handle, { id: `gid://Product/${handle}`, handle }])),
    metaobjects: new Map(metaobjects.map(([type, handle]) => [`${type}/${handle}`, { id: `gid://Metaobject/${handle}`, type, handle }])),
    menus: new Map(menus.map((menu) => [menu.handle, menu])),
  };
  const calls = [];
  let serial = 0;
  const gid = (type) => `gid://${type}/${(serial += 1)}`;
  const page = (nodes) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
  const withIds = (items) => items.map((item) => ({ ...item, id: item.id ?? gid('MenuItem'), items: withIds(item.items ?? []) }));
  const stored = (field) => ({
    key: field.key,
    name: field.name,
    required: field.required,
    type: { name: field.type },
    validations: field.validations,
  });

  const handlers = {
    Locations: () => ({ locations: { nodes: [{ id: 'gid://Location/1', isActive: true, fulfillsOnlineOrders: true }] } }),
    Publications: () => ({ publications: { nodes: [{ id: 'gid://Publication/1', catalog: { title: 'Online Store' } }] } }),
    Menus: () => ({ menus: { nodes: [...state.menus.values()] } }),
    Collections: () => ({ collections: page([...state.collections.values()]) }),
    CollectionDelete: () => ({ collectionDelete: {} }),
    MetafieldsDelete: ({ metafields }) => {
      for (const { ownerId, key } of metafields) {
        const node = [...state.products.values()].find((product) => product.id === ownerId);
        node.metafields.nodes = node.metafields.nodes.filter((found) => found.key !== key);
      }
      return { metafieldsDelete: {} };
    },
    Products: () => ({ products: page([...state.products.values()]) }),
    Metaobjects: ({ type }) => ({ metaobjects: page([...state.metaobjects.values()].filter((node) => node.type === type)) }),
    MetaobjectDefinition: ({ type }) => ({ metaobjectDefinitionByType: state.definitions.get(type) ?? null }),
    MetaobjectDefinitionCreate: ({ definition }) => {
      const id = gid('MetaobjectDefinition');
      state.definitions.set(definition.type, { ...definition, id, fieldDefinitions: definition.fieldDefinitions.map(stored) });
      return { metaobjectDefinitionCreate: { metaobjectDefinition: { id } } };
    },
    MetaobjectDefinitionUpdate: () => ({ metaobjectDefinitionUpdate: {} }),
    MetafieldDefinitionUpdate: () => ({ metafieldDefinitionUpdate: {} }),
    CollectionUpdate: () => ({ collectionUpdate: {} }),
    MetaobjectUpsert: ({ handle }) => {
      const key = `${handle.type}/${handle.handle}`;
      const node = state.metaobjects.get(key) ?? { id: gid('Metaobject'), ...handle };
      state.metaobjects.set(key, node);
      return { metaobjectUpsert: { metaobject: node } };
    },
    MetafieldDefinitions: () => ({ metafieldDefinitions: { nodes: [...state.metafields.values()] } }),
    MetafieldDefinitionCreate: ({ definition }) => {
      state.metafields.set(definition.key, { ...definition, id: gid('MetafieldDefinition'), type: { name: definition.type } });
      return { metafieldDefinitionCreate: {} };
    },
    Collection: ({ identifier }) => ({ collectionByIdentifier: state.collections.get(identifier.handle) ?? null }),
    CollectionCreate: ({ collection }) => {
      const id = gid('Collection');
      const sources = collection.sources.map(({ source }) => ({
        id: gid('Source'),
        inclusion: {
          conditions: source.inclusion.conditions.map(({ productType, productTag }) =>
            productTag ? { tagRelation: productTag.relation, values: productTag.values } : { typeRelation: productType.relation, values: productType.values },
          ),
        },
      }));
      state.collections.set(collection.handle, { ...collection, id, sources });
      return { collectionCreate: { collection: { id } } };
    },
    Publish: () => ({ publishablePublish: {} }),
    Product: ({ identifier }) => ({ productByIdentifier: state.products.get(identifier.handle)?.options ? state.products.get(identifier.handle) : null }),
    ProductSet: ({ input }) => {
      const before = state.products.get(input.handle);
      const node = {
        id: before?.id ?? gid('Product'),
        handle: input.handle,
        // Keeps omitted metafields, the harsher of the two possible behaviours.
        metafields: {
          nodes: [...new Set([...(before?.metafields?.nodes ?? []), ...input.metafields].map(({ key }) => key))].map((key) => ({ key })),
        },
        options: input.productOptions.map((option) => ({
          id: option.id ?? gid('ProductOption'),
          name: option.name,
          optionValues: option.values.map((value) => ({ id: value.id ?? gid('OptionValue'), name: value.name })),
        })),
        variants: {
          nodes: input.variants.map((variant) => ({
            id: variant.id ?? gid('ProductVariant'),
            sku: variant.sku,
            selectedOptions: variant.optionValues.map(({ optionName, name }) => ({ name: optionName, value: name })),
          })),
        },
        media: {
          nodes: input.files.map((file) =>
            file.id ? before.media.nodes.find((node_) => node_.id === file.id) : { id: gid('MediaImage'), status: 'READY', mediaContentType: 'IMAGE', image: { url: `https://cdn.example.com/${file.filename}?v=1` } },
          ),
        },
      };
      state.products.set(input.handle, node);
      return { productSet: { product: { id: node.id } } };
    },
    ProductDelete: () => ({ productDelete: {} }),
    MetaobjectDelete: () => ({ metaobjectDelete: {} }),
    MenuCreate: ({ title, handle, items }) => {
      state.menus.set(handle, { id: gid('Menu'), handle, title, items: withIds(items) });
      return { menuCreate: {} };
    },
    MenuUpdate: ({ id, title, items }) => {
      const menu = [...state.menus.values()].find((candidate) => candidate.id === id);
      Object.assign(menu, { title, items: withIds(items) });
      return { menuUpdate: {} };
    },
  };

  const client = {
    async request(query, variables) {
      const name = /^(?:query|mutation) Seed(\w+)/.exec(query)[1];
      calls.push({ name, query, variables });
      if (fail === name) throw new Error('input.title: is blank');
      return handlers[name](variables);
    },
  };
  return { client, calls, state, names: () => calls.map((call) => call.name) };
}
