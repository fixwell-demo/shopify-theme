// Shared DOM helpers, imported as @theme/dom. Nothing here may touch the DOM at import time:
// the pure parts are tested in Node.

export function debounce(fn, ms) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), ms);
  };
}

export async function fetchHtml(url, { signal } = {}) {
  const response = await fetch(url, { signal, headers: { Accept: 'text/html' } });
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return new DOMParser().parseFromString(await response.text(), 'text/html');
}

// Moves the nodes out of `source`, so a parsed response can fill each region only once.
export function replaceRegion(target, source, selector) {
  const current = target.querySelector(selector);
  const next = source.querySelector(selector);
  if (!current || !next) return false;
  current.replaceChildren(...next.childNodes);
  return true;
}

let announcement;

export function announce(message) {
  const region = document.getElementById('live-region');
  if (!region) return;
  // Emptying first makes screen readers repeat a message identical to the previous one.
  region.textContent = '';
  clearTimeout(announcement);
  announcement = setTimeout(() => {
    region.textContent = message;
  }, 100);
}
