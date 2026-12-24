import { announce, debounce, fetchHtml } from '@theme/dom';
import { buildSuggestUrl, nextActiveIndex, normalizeQuery, shouldSearch } from '@theme/search-logic';

class PredictiveSearch extends HTMLElement {
  #cache = new Map();
  #controller;
  #activeIndex = -1;
  #listening;

  connectedCallback() {
    this.input = this.querySelector('input[type="search"]');
    this.results = this.querySelector('[data-predictive-container]');
    this.toggle = this.querySelector('[data-search-toggle]');
    const fallback = this.querySelector('[data-search-fallback]');
    if (!this.input || !this.results) return;

    this.#listening = new AbortController();
    const { signal } = this.#listening;
    const search = debounce(() => this.#search(), 250);

    this.input.addEventListener('input', () => {
      // A response for the previous text must not arrive on top of the new one.
      this.#abort();
      this.#activate(-1);
      this.dismissed = false;
      if (!shouldSearch(this.input.value)) return this.#close({ clear: true });
      search();
    }, { signal });
    this.input.addEventListener('keydown', (event) => this.#onKeydown(event), { signal });
    this.input.addEventListener('blur', (event) => {
      if (!this.results.contains(event.relatedTarget)) this.#dismiss();
    }, { signal });
    // Keeps focus on the input while a result is being clicked.
    this.results.addEventListener('mousedown', (event) => {
      if (event.target.closest('a')) event.preventDefault();
    }, { signal });
    document.addEventListener('pointerdown', (event) => {
      if (this.contains(event.target)) return;
      this.#dismiss();
      this.#setExpandedPanel(false);
    }, { signal });

    // Focus moving elsewhere by keyboard closes the panel too, so it never sits on top of another overlay.
    this.addEventListener('focusout', (event) => {
      if (!event.relatedTarget || this.contains(event.relatedTarget)) return;
      this.#dismiss();
      this.#setExpandedPanel(false);
    }, { signal });

    if (this.toggle) {
      if (fallback) fallback.hidden = true;
      this.toggle.hidden = false;
      this.toggle.addEventListener('click', () => {
        const open = !this.hasAttribute('open');
        this.#setExpandedPanel(open);
        if (open) this.input.focus();
        else this.#dismiss();
      }, { signal });
    }
  }

  disconnectedCallback() {
    this.#listening?.abort();
    this.#abort();
  }

  get #isOpen() {
    return !this.results.hidden;
  }

  get #options() {
    return [...this.results.querySelectorAll('[role="option"]')];
  }

  #setExpandedPanel(open) {
    this.toggleAttribute('open', open);
    this.toggle?.setAttribute('aria-expanded', String(open));
  }

  #abort() {
    this.#controller?.abort();
    this.removeAttribute('aria-busy');
  }

  // Also cancels whatever is on its way, so the list does not reopen afterwards.
  #dismiss() {
    this.dismissed = true;
    this.#abort();
    this.#close();
  }

  #close({ clear = false } = {}) {
    this.#activate(-1);
    this.results.hidden = true;
    if (clear) this.results.replaceChildren();
    this.input.setAttribute('aria-expanded', 'false');
    this.input.setAttribute('aria-controls', this.results.id);
  }

  async #search() {
    const query = this.input.value;
    if (this.dismissed || !shouldSearch(query)) return;

    const key = normalizeQuery(query);
    if (this.#cache.has(key)) return this.#show(this.#cache.get(key));

    this.#abort();
    const controller = new AbortController();
    this.#controller = controller;
    this.setAttribute('aria-busy', 'true');

    try {
      const root = window.Shopify?.routes?.root ?? '/';
      const page = await fetchHtml(buildSuggestUrl(root, query), { signal: controller.signal });
      if (controller.signal.aborted) return;
      const section = page.querySelector('[data-predictive-results]');
      if (!section) throw new Error('The response has no predictive search results');
      this.#cache.set(key, section);
      this.#show(section);
    } catch (error) {
      if (controller.signal.aborted) return;
      // Suggestions are an extra: the form still searches, so the visitor sees no error.
      console.warn(error);
      this.#close({ clear: true });
    } finally {
      if (this.#controller === controller) this.removeAttribute('aria-busy');
    }
  }

  #show(section) {
    this.#activate(-1);
    this.results.replaceChildren(document.importNode(section, true));
    this.results.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
    const listbox = this.results.querySelector('[role="listbox"]');
    this.input.setAttribute('aria-controls', listbox?.id || this.results.id);
    announce(section.dataset.announcement || section.dataset.resultCount);
  }

  #activate(index) {
    this.#activeIndex = index;
    this.#options.forEach((option, position) => {
      option.setAttribute('aria-selected', String(position === index));
      if (position !== index) return;
      this.input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    });
    if (index < 0) this.input.removeAttribute('aria-activedescendant');
  }

  #onKeydown(event) {
    if (event.isComposing) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!this.#isOpen) {
        const cached = this.#cache.get(normalizeQuery(this.input.value));
        if (!cached) return;
        event.preventDefault();
        this.dismissed = false;
        return this.#show(cached);
      }
      event.preventDefault();
      this.#activate(nextActiveIndex(this.#activeIndex, this.#options.length, event.key));
    } else if (event.key === 'Enter') {
      const option = this.#isOpen && this.#options[this.#activeIndex];
      if (!option) return;
      event.preventDefault();
      option.click();
    } else if (event.key === 'Escape') {
      // A search input clears itself on Escape; the first press must only close the list.
      event.preventDefault();
      if (this.#isOpen) return this.#dismiss();
      this.#dismiss();
      if (this.input.value) {
        this.input.value = '';
        this.results.replaceChildren();
      } else if (this.hasAttribute('open')) {
        this.#setExpandedPanel(false);
        this.toggle?.focus();
      }
    }
  }
}

customElements.define('predictive-search', PredictiveSearch);
