// Pure variant helpers, imported as @theme/variant-logic. No imports and no DOM access.

export function buildVariantUrl(productUrl, sectionId, optionValueIds) {
  const [withoutHash, hash] = productUrl.split('#');
  const [path, query] = withoutHash.split('?');
  const params = new URLSearchParams(query);
  params.delete('option_values');
  params.set('section_id', sectionId);

  // Appended by hand: URLSearchParams would encode the commas.
  const values = optionValueIds.length > 0
    ? `&option_values=${optionValueIds.map((id) => encodeURIComponent(id)).join(',')}`
    : '';
  return `${path}?${params}${values}${hash === undefined ? '' : `#${hash}`}`;
}

export function variantUrlForHistory(currentHref, variantId) {
  const url = new URL(currentHref);
  if (variantId) url.searchParams.set('variant', variantId);
  else url.searchParams.delete('variant');
  return url.href;
}

export function buyButtonState({ exists, available }) {
  if (!exists) return 'unavailable';
  return available ? 'add' : 'sold_out';
}
