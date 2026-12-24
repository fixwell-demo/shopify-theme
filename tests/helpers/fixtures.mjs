const TAG = /<([A-Za-z][^\s/>]*)((?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
const ATTRIBUTE = /\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;

export function themeSources(html) {
  const match = html.match(/<meta\s+name="theme-sources"\s+content="([^"]*)"/);
  return match ? match[1].split(/\s+/).filter(Boolean) : [];
}

/** Custom element names and data-* attribute names used in the markup. */
export function themeContractNames(html) {
  const names = new Set();
  const markup = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/g, '$1');
  for (const [, tag, attributes] of markup.matchAll(TAG)) {
    if (tag.includes('-')) names.add(tag.toLowerCase());
    for (const [, attribute] of attributes.matchAll(ATTRIBUTE)) {
      if (attribute.startsWith('data-')) names.add(attribute.toLowerCase());
    }
  }
  return [...names].sort();
}

export const mentions = (source, name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(source);
