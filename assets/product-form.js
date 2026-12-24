import { CART_UPDATED, CartError, addToCart } from '@theme/cart-api';
import { announce } from '@theme/dom';

const SECTION = 'cart-drawer';
// `name="add"` also covers buttons outside this element that belong to the form (sticky bar).
const ADD_BUTTONS = '[data-add-to-cart], [name="add"]';

// Everything is looked up at submit time: the variant picker may have swapped the markup.
class ProductForm extends HTMLElement {
  connectedCallback() {
    this.addEventListener('submit', this);
  }

  disconnectedCallback() {
    this.removeEventListener('submit', this);
  }

  handleEvent(event) {
    const form = event.target;
    // Other submit buttons in the form (accelerated checkout, app blocks) keep their own behaviour.
    if (event.submitter && !event.submitter.matches(ADD_BUTTONS)) return;
    if (!('fetch' in window)) return;
    event.preventDefault();
    // The variant picker is still fetching: the hidden id names the previous variant.
    if (this.closest('[data-variant-loading]')) return;
    if (!this.busy) this.add(form, event.submitter ?? form.querySelector('[data-add-to-cart]'));
  }

  async add(form, button) {
    const alert = this.querySelector('[data-product-form-error]');
    if (alert) alert.hidden = true;

    this.busy = true;
    button?.setAttribute('aria-busy', 'true');
    if (button) button.disabled = true;

    let cart;
    let failure;
    try {
      cart = await addToCart({ ...readItem(form), sections: [SECTION] });
    } catch (error) {
      if (!(error instanceof CartError)) {
        // Arguments this script cannot send: let Shopify handle the plain form post.
        console.error(error);
        HTMLFormElement.prototype.submit.call(form);
        return;
      }
      failure = error;
    } finally {
      this.busy = false;
      button?.removeAttribute('aria-busy');
      if (button) button.disabled = false;
      // Disabling dropped the focus; the drawer returns it here when it closes.
      if (document.activeElement === document.body) button?.focus();
    }

    if (failure) {
      this.showError(alert, failure);
      // The message sits by the main button, which may be off screen when another one was used.
      if (button && !this.contains(button)) alert?.scrollIntoView({ block: 'center' });
      return;
    }

    // Without the drawer or its HTML there is nothing to show: go to the cart page.
    if (!document.querySelector('cart-drawer') || !cart.sections?.[SECTION]) {
      window.location.assign(`${window.Shopify.routes.root}cart`);
      return;
    }
    document.dispatchEvent(
      new CustomEvent(CART_UPDATED, { detail: { sections: cart.sections, source: 'product-form' } }),
    );
  }

  showError(alert, error) {
    // The drawer is on every page and carries the translated fallback text.
    const fallback = document.querySelector('cart-drawer')?.dataset.errorMessage;
    const message = error.fromShopify ? error.message : fallback || error.message;
    if (alert) {
      alert.textContent = message;
      alert.hidden = false;
    }
    announce(message);
  }
}

function readItem(form) {
  const data = new FormData(form);
  const properties = {};
  for (const [name, value] of data) {
    const property = name.match(/^properties\[(.+)\]$/)?.[1];
    if (!property || value === '') continue;
    // A file cannot travel in a JSON request; the plain form post can carry it.
    if (typeof value !== 'string') {
      if (value.name) throw new TypeError('file properties need a form post');
      continue;
    }
    properties[property] = value;
  }
  return {
    id: data.get('id'),
    quantity: Number(data.get('quantity') || 1),
    properties: Object.keys(properties).length ? properties : undefined,
    sellingPlan: data.get('selling_plan') || undefined,
  };
}

if (!customElements.get('product-form')) customElements.define('product-form', ProductForm);
