/** A small valid catalogue, fresh on every call so tests can mutate it. */
export function sampleCatalog() {
  const spec = (key, type, extra = {}) => ({ ownerType: 'PRODUCT', namespace: 'specs', key, name: key, type, description: key, ...extra });
  const field = (key, type, extra = {}) => ({ key, name: key, type, required: false, ...extra });
  return {
    metafieldDefinitions: [
      spec('material', 'single_line_text_field'),
      spec('max_pressure', 'number_decimal'),
      spec('dimensions', 'dimension'),
      spec('weight', 'weight'),
      spec('warranty_years', 'number_integer'),
      spec('compatible_with', 'list.single_line_text_field'),
      spec('install_guide', 'metaobject_reference', { metaobjectType: 'install_guide' }),
    ],
    metaobjectDefinitions: [
      {
        type: 'install_guide',
        name: 'Install guide',
        displayNameKey: 'title',
        onlineStore: { urlHandle: 'guides' },
        fields: [
          field('title', 'single_line_text_field', { required: true }),
          field('difficulty', 'single_line_text_field', { choices: ['easy', 'moderate'] }),
          field('duration_minutes', 'number_integer'),
          field('steps', 'list.single_line_text_field', { required: true }),
        ],
      },
      {
        type: 'faq_item',
        name: 'FAQ item',
        displayNameKey: 'question',
        fields: [
          field('question', 'single_line_text_field', { required: true }),
          field('answer', 'multi_line_text_field', { required: true }),
        ],
      },
    ],
    metaobjects: [
      { type: 'install_guide', handle: 'fit-a-tap', fields: { title: 'Fit a tap', difficulty: 'easy', duration_minutes: 20, steps: ['Turn off', 'Fit'] } },
      { type: 'faq_item', handle: 'delivery-time', fields: { question: 'When?', answer: 'Soon.' } },
    ],
    collections: [
      { handle: 'plumbing', title: 'Plumbing', descriptionHtml: '<p>Pipes.</p>', rule: { column: 'TYPE', relation: 'EQUALS', condition: 'Plumbing' } },
      { handle: 'sale', title: 'Sale', descriptionHtml: '<p>Less.</p>', rule: { column: 'TAG', relation: 'EQUALS', condition: 'sale' } },
    ],
    products: [
      {
        handle: 'tap',
        title: 'Tap',
        descriptionHtml: '<p>A tap.</p>',
        vendor: 'Fixwell',
        productType: 'Plumbing',
        tags: ['sale'],
        image: 'data/images/tap.png',
        options: [{ name: 'Finish', values: ['Chrome', 'Brass'] }],
        variants: [
          { options: ['Chrome'], sku: 'FW-TAP-CH', price: '8.50', compareAtPrice: '9.50', inventory: 5 },
          { options: ['Brass'], sku: 'FW-TAP-BR', price: '9.00', compareAtPrice: null, inventory: 0 },
        ],
        metafields: {
          material: 'Brass',
          max_pressure: 10,
          dimensions: { value: 60, unit: 'millimeters' },
          weight: { value: 180, unit: 'grams' },
          warranty_years: 2,
          compatible_with: ['Northbay basins'],
          install_guide: 'fit-a-tap',
        },
      },
      {
        handle: 'fuse',
        title: 'Fuse',
        descriptionHtml: '<p>A fuse.</p>',
        vendor: 'Kestrel',
        productType: 'Plumbing',
        tags: [],
        image: 'data/images/fuse.png',
        options: [],
        variants: [{ options: [], sku: 'FW-FUSE', price: '2.00', compareAtPrice: null, inventory: 9 }],
        metafields: { material: 'Ceramic' },
      },
    ],
    menus: [
      {
        handle: 'main-menu',
        title: 'Main menu',
        items: [{ title: 'Plumbing', collection: 'plumbing', items: [{ title: 'Taps', product: 'tap' }, { title: 'More', items: [{ title: 'Fuse', product: 'fuse' }] }] }],
      },
      { handle: 'footer', title: 'Footer', items: [{ title: 'Search', url: '/search' }] },
    ],
  };
}
