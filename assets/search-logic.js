// Pure search helpers, imported as @theme/search-logic. No imports and no DOM: Node tests them.

const trimQuery = (raw) => String(raw ?? '').trim().replace(/\s+/g, ' ');

export const normalizeQuery = (raw) => trimQuery(raw).toLowerCase();

export const shouldSearch = (query, minLength = 2) => normalizeQuery(query).length >= minLength;

export function buildSuggestUrl(root, query, { limit = 4, types = ['query', 'product', 'collection', 'page'] } = {}) {
  const params = new URLSearchParams({
    q: trimQuery(query),
    'resources[type]': types.join(','),
    'resources[limit]': String(limit),
    'resources[limit_scope]': 'each',
    section_id: 'predictive-search',
  });
  return `${root.replace(/\/?$/, '/')}search/suggest?${params}`;
}

/** Index of the active option after a key press; -1 means none. */
export function nextActiveIndex(current, count, key) {
  if (count < 1) return -1;
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return current <= 0 ? count - 1 : current - 1;
  return current;
}
