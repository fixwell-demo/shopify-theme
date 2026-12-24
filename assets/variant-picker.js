import { announce, fetchHtml, replaceRegion } from '@theme/dom';
import { buildVariantUrl, buyButtonState, variantUrlForHistory } from '@theme/variant-logic';

const REGIONS = ['picker', 'price', 'buy-buttons', 'media', 'sku', 'sticky'];
const BUY_BUTTONS = '[data-add-to-cart], [data-sticky-button]';

class VariantPicker extends HTMLElement {
  #request;
  #locked = new Set();

  connectedCallback() {
    this.addEventListener('change', this.#onChange);
  }

  disconnectedCallback() {
    this.removeEventListener('change', this.#onChange);
    this.#request?.abort();
  }

  #onChange = async () => {
    const section = this.closest('[data-product-section]');
    if (!section) return;

    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;

    const ids = [...this.querySelectorAll('input[type="radio"]:checked')].map((input) => input.dataset.optionValueId);
    const url = buildVariantUrl(this.dataset.productUrl, this.dataset.sectionId, ids);
    this.#lockBuyButtons(section);
    section.toggleAttribute('data-variant-loading', true);

    let html;
    try {
      html = await fetchHtml(url, { signal: request.signal });
      if (!html.querySelector('[data-product-region="buy-buttons"], [data-product-region="price"]')) {
        throw new Error('The response holds no product regions');
      }
    } catch (error) {
      if (request.signal.aborted) return;
      console.error(error);
      // Back to the choice the rest of the page still shows.
      for (const input of this.querySelectorAll('input[type="radio"]')) input.checked = input.defaultChecked;
      this.#unlockBuyButtons();
      section.removeAttribute('data-variant-loading');
      announce(this.dataset.errorMessage);
      return;
    }
    if (request.signal.aborted) return;

    this.#swap(section, html);
  };

  // The hidden id input still names the previous variant until the response arrives.
  // Only buttons that were enabled are remembered, so <product-form> keeps control of its own.
  #lockBuyButtons(section) {
    for (const button of section.querySelectorAll(BUY_BUTTONS)) {
      if (button.disabled) continue;
      this.#locked.add(button);
      button.disabled = true;
    }
  }

  #unlockBuyButtons() {
    for (const button of this.#locked) button.disabled = false;
    this.#locked.clear();
  }

  #swap(section, html) {
    const focusedId = this.contains(document.activeElement) ? document.activeElement.id : '';

    for (const name of REGIONS) replaceRegion(section, html, `[data-product-region="${name}"]`);
    section.removeAttribute('data-variant-loading');
    this.#locked.clear();
    const error = section.querySelector('[data-product-form-error]');
    if (error) error.hidden = true;

    if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });

    const input = section.querySelector('[data-variant-id]');
    const button = section.querySelector('[data-add-to-cart]');
    const variantId = input?.value || null;
    const state = buyButtonState({
      exists: variantId !== null,
      available: button ? !button.disabled : false,
    });

    // Shopify's dynamic checkout buttons follow the id input through its change event.
    input?.dispatchEvent(new Event('change', { bubbles: true }));
    history.replaceState(history.state, '', variantUrlForHistory(location.href, variantId));

    const price = section.querySelector('[data-product-region="price"] .price__current')?.textContent.trim();
    const message = {
      add: this.dataset.availableMessage,
      sold_out: this.dataset.soldOutMessage,
      unavailable: this.dataset.unavailableMessage,
    }[state];
    announce([price, message].filter(Boolean).join(', '));

    document.dispatchEvent(
      new CustomEvent('variant:changed', { detail: { variantId, available: state === 'add' } }),
    );
  }
}

customElements.define('variant-picker', VariantPicker);
