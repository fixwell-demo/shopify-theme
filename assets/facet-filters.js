import { announce, debounce, fetchHtml, replaceRegion } from '@theme/dom';
import { buildFilterUrl, isSameCollectionUrl, withSectionId, withoutSectionId } from '@theme/facets-logic';

const PRICE_DELAY = 500;
// Matches the breakpoint of the sidebar layout in sections/collection.liquid.
const DESKTOP = '(min-width: 990px)';

const current = () => location.pathname + location.search;

class FacetFilters extends HTMLElement {
  connectedCallback() {
    this.form = this.querySelector('[data-facets-form]');
    this.dialog = this.querySelector('[data-facets-dialog]');
    this.opener = this.querySelector('[data-facets-open]');
    this.grid = this.querySelector('[data-facets-region="grid"]');
    this.url = current();
    this.listeners = new AbortController();
    const { signal } = this.listeners;

    this.addEventListener('click', (event) => this.onClick(event), { signal });
    this.addEventListener('change', (event) => this.onChange(event), { signal });
    this.addEventListener('input', (event) => this.onInput(event), { signal });
    this.addEventListener('submit', (event) => this.onSubmit(event), { signal });
    window.addEventListener('popstate', () => this.onPopState(), { signal });
    this.priceInput = debounce(() => this.applyForm({ typing: true }), PRICE_DELAY);

    if (!this.form) return;

    const apply = this.form.querySelector('[data-facets-apply]');
    apply.classList.add('visually-hidden');
    // Changes apply by themselves now; an invisible button must not be a tab stop.
    apply.tabIndex = -1;

    this.opener.hidden = false;
    this.dialog.addEventListener('close', () => this.onDialogClose(), { signal });
    this.desktop = window.matchMedia(DESKTOP);
    this.desktop.addEventListener('change', () => this.placeForm(), { signal });
    this.placeForm();
  }

  disconnectedCallback() {
    this.listeners.abort();
    this.request?.abort();
  }

  placeForm() {
    const desktop = this.desktop.matches;
    if (desktop && this.dialog.open) this.dialog.close();
    const home = this.querySelector(desktop ? '[data-facets-sidebar]' : '[data-facets-slot]');
    home.append(this.form);
  }

  onDialogClose() {
    this.opener.setAttribute('aria-expanded', 'false');
    // Not on desktop, where the button is hidden.
    if (!this.desktop.matches) this.opener.focus();
  }

  onClick(event) {
    if (event.target.closest('[data-facets-open]')) {
      this.dialog.showModal();
      this.opener.setAttribute('aria-expanded', 'true');
      return;
    }
    // A click whose target is the dialog itself landed on the backdrop.
    if (event.target === this.dialog || event.target.closest('[data-facets-close]')) {
      this.dialog.close();
      return;
    }

    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target) return;
    const href = link.getAttribute('href');
    if (!isSameCollectionUrl(href, this.dataset.collectionUrl)) return;

    event.preventDefault();
    const paging = Boolean(link.closest('.pagination'));
    this.update(withoutSectionId(href), { paging });
  }

  onChange(event) {
    // Number inputs are handled, debounced, by `input`.
    if (event.target.form === this.form && event.target.type !== 'number') this.applyForm();
  }

  onInput(event) {
    if (event.target.form === this.form && event.target.type === 'number') this.priceInput();
  }

  onSubmit(event) {
    if (event.target !== this.form) return;
    event.preventDefault();
    this.applyForm({ typing: true });
  }

  onPopState() {
    // Hash changes fire popstate too; they leave path and query alone.
    if (current() !== this.url) this.update(current(), { history: false });
  }

  applyForm(options) {
    const { pathname } = new URL(this.form.action);
    this.update(buildFilterUrl(pathname, [...new FormData(this.form)]), options);
  }

  async update(url, { history: push = true, typing = false, paging = false } = {}) {
    if (url === this.url) return;
    this.url = url;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    this.grid.setAttribute('aria-busy', 'true');

    try {
      const page = await fetchHtml(withSectionId(url, this.dataset.sectionId), { signal: request.signal });
      if (request.signal.aborted) return;
      if (!page.querySelector('[data-facets-region="grid"]')) throw new Error('No product grid in the response');
      if (push) history.pushState({}, '', url);
      this.render(page, { typing, paging });
    } catch (error) {
      if (request.signal.aborted) return;
      console.error(error);
      // The server-rendered page is the fallback. After back/forward the address is already right.
      if (push) location.assign(url);
      else location.reload();
      return;
    }
    this.grid.removeAttribute('aria-busy');
  }

  render(page, { typing, paging }) {
    const hadFocus = this.contains(document.activeElement);
    // Links rendered for a section request can carry its section_id. Followed outside this
    // script (new tab, copied link) they would open the bare section.
    for (const link of page.querySelectorAll('a[href*="section_id="]')) {
      link.setAttribute('href', withoutSectionId(link.getAttribute('href')));
    }
    if (this.form) this.renderGroups(page, typing);
    for (const name of ['grid', 'active', 'count', 'show']) {
      replaceRegion(this, page, `[data-facets-region="${name}"]`);
    }
    announce(this.querySelector('[data-facets-region="count"]').textContent.trim());

    if (paging) this.grid.scrollIntoView({ block: 'start' });
    // The link that was used (chip, clear all, page number) no longer exists.
    if (!hadFocus || this.contains(document.activeElement)) return;
    const chip = paging ? null : this.querySelector('[data-facets-region="active"] a');
    (chip ?? this.grid).focus({ preventScroll: true });
  }

  renderGroups(page, typing) {
    const selector = '[data-facets-region="groups"]';
    const groups = this.form.querySelector(selector);
    const next = page.querySelector(selector);
    if (!next) return;

    const focused = groups.contains(document.activeElement) ? document.activeElement : null;
    const group = focused?.closest('[data-facet]')?.dataset.facet;
    const findGroup = (root, key) => [...root.querySelectorAll('[data-facet]')].find((el) => el.dataset.facet === key);

    for (const details of groups.querySelectorAll('details[data-facet]')) {
      const match = findGroup(next, details.dataset.facet);
      if (match) match.open = details.open;
    }

    // Replacing a price field while someone types in it would lose the caret and the last keys,
    // so that one group stays as it is.
    if (typing && focused?.type === 'number') {
      for (const old of groups.querySelectorAll('[data-facet]')) {
        const match = findGroup(next, old.dataset.facet);
        if (match && old.dataset.facet !== group) old.replaceWith(match);
      }
      return;
    }

    replaceRegion(this.form, page, selector);
    if (!focused) return;
    const scope = findGroup(groups, group);
    const control = [...(scope?.querySelectorAll('input, select, summary') ?? [])].find(
      (el) => el.tagName === focused.tagName && el.name === focused.name && (el.type !== 'checkbox' || el.value === focused.value),
    );
    control?.focus({ preventScroll: true });
  }
}

customElements.define('facet-filters', FacetFilters);
