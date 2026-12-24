// URL handling for collection filters, imported as @theme/facets-logic. No imports, no DOM.

// Only needed to parse relative URLs; never part of a result.
const BASE = 'https://theme.invalid';

const relative = (url) => url.pathname + url.search;
const trimSlash = (pathname) => pathname.replace(/(.)\/$/, '$1');

export function buildFilterUrl(pathname, entries) {
  const params = new URLSearchParams();
  for (const [name, value] of entries) {
    // Dropping `page` sends every filter change back to the first page.
    if (value !== '' && name !== 'page' && name !== 'section_id') params.append(name, value);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function withSectionId(url, sectionId) {
  const parsed = new URL(url, BASE);
  parsed.searchParams.set('section_id', sectionId);
  return relative(parsed);
}

export function withoutSectionId(url) {
  const parsed = new URL(url, BASE);
  parsed.searchParams.delete('section_id');
  return relative(parsed);
}

export function isSameCollectionUrl(href, currentPathname) {
  // A scheme or `//host` may lead to another site; Shopify's own links are relative.
  if (!href || href.startsWith('#') || /^([a-z][a-z\d+.-]*:|\/\/)/i.test(href)) return false;
  const { pathname } = new URL(href, BASE + currentPathname);
  return trimSlash(pathname) === trimSlash(currentPathname);
}
