import { CART_UPDATED, CartError, changeItem } from '@theme/cart-api';
import { announce, replaceRegion } from '@theme/dom';

const SECTION = 'cart-drawer';
const COPIED = ['data-item-count', 'data-toggle-label', 'data-announcement', 'data-error-message'];

class CartDrawer extends HTMLElement {
  connectedCallback() {
    this.listeners = new AbortController();
    const { signal } = this.listeners;

    document.addEventListener(CART_UPDATED, (event) => this.onCartUpdated(event), { signal });
    document.addEventListener('click', (event) => this.onToggleClick(event), { signal });
    this.addEventListener('click', (event) => this.onClick(event), { signal });
    this.addEventListener('change', (event) => this.onChange(event), { signal });
    this.addEventListener('pointerdown', (event) => (this.pressed = event.target), { signal });
    // `close` does not bubble, hence the capture phase.
    this.addEventListener('close', () => this.opener?.focus(), { signal, capture: true });

    for (const toggle of document.querySelectorAll('[data-cart-toggle]')) {
      if (!isCurrentPage(toggle)) toggle.setAttribute('aria-haspopup', 'dialog');
    }
  }

  disconnectedCallback() {
    this.listeners.abort();
  }

  get dialog() {
    return this.querySelector('dialog');
  }

  open(opener = document.activeElement) {
    if (this.dialog.open) return;
    this.opener = opener;
    this.dialog.showModal();
  }

  onToggleClick(event) {
    const toggle = event.target.closest('[data-cart-toggle]');
    const modified = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    // On the cart page the drawer would only repeat the page: the link just works.
    if (!toggle || modified || event.defaultPrevented || isCurrentPage(toggle)) return;
    event.preventDefault();
    this.open(toggle);
  }

  onClick(event) {
    // A drag that starts inside the panel and ends on the backdrop must not close it.
    const backdrop = event.target === this.dialog && this.pressed === this.dialog;
    if (backdrop || event.target.closest('[data-cart-close]')) {
      this.dialog.close();
      return;
    }

    const button = event.target.closest('button[data-cart-control]');
    if (!button) return;
    const line = button.closest('[data-line-key]');
    const quantity = Number(line.querySelector('input[data-cart-control="quantity"]').value);
    const next = { decrease: quantity - 1, increase: quantity + 1, remove: 0 }[button.dataset.cartControl];
    this.update(line, button.dataset.cartControl, next);
  }

  onChange(event) {
    const input = event.target.closest('input[data-cart-control="quantity"]');
    if (!input) return;
    const quantity = input.value.trim() === '' ? NaN : Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 0) {
      input.value = input.defaultValue;
      return;
    }
    this.update(input.closest('[data-line-key]'), 'quantity', quantity);
  }

  // One change at a time: responses arriving out of order would render a stale cart.
  async update(line, control, quantity) {
    if (this.busy) return;
    this.busy = true;

    const controls = [...this.querySelectorAll('[data-line-key] [data-cart-control]')].filter((el) => !el.disabled);
    const focused = this.contains(document.activeElement);
    this.pending = { key: line.dataset.lineKey, control };
    this.querySelector('[data-cart-drawer-error]').hidden = true;
    line.setAttribute('aria-busy', 'true');
    for (const el of controls) el.disabled = true;

    try {
      const cart = await changeItem({ key: line.dataset.lineKey, quantity, sections: [SECTION] });
      if (!cart.sections?.[SECTION]) {
        // The cart changed but cannot be redrawn here; a reload shows the truth.
        window.location.reload();
        return;
      }
      document.dispatchEvent(
        new CustomEvent(CART_UPDATED, { detail: { sections: cart.sections, source: 'cart-drawer' } }),
      );
    } catch (error) {
      line.removeAttribute('aria-busy');
      for (const el of controls) el.disabled = false;
      const input = line.querySelector('input[data-cart-control="quantity"]');
      input.value = input.defaultValue;
      if (focused) line.querySelector(`[data-cart-control="${control}"]`).focus();
      this.showError(error);
    } finally {
      this.busy = false;
      this.pending = null;
    }
  }

  showError(error) {
    if (!(error instanceof CartError)) console.error(error);
    const alert = this.querySelector('[data-cart-drawer-error]');
    alert.textContent = error.fromShopify ? error.message : this.dataset.errorMessage;
    alert.hidden = false;
  }

  onCartUpdated(event) {
    const { sections, source } = event.detail;
    const html = sections?.[SECTION];
    if (!html) return;
    const next = new DOMParser().parseFromString(html, 'text/html').querySelector('cart-drawer');
    if (!next) return;

    this.render(next);
    this.updateToggles();
    if (source === 'product-form') this.open();
    this.say(this.dataset.announcement);
  }

  // A modal dialog makes the rest of the page inert, including the shared live region.
  say(message) {
    if (!this.dialog.open) {
      announce(message);
      return;
    }
    const status = this.querySelector('[data-cart-drawer-status]');
    status.textContent = '';
    clearTimeout(this.statusTimer);
    this.statusTimer = setTimeout(() => (status.textContent = message), 100);
  }

  render(next) {
    const active = this.contains(document.activeElement) ? document.activeElement : null;
    const target = this.pending ?? {
      key: active?.closest('[data-line-key]')?.dataset.lineKey,
      control: active?.dataset.cartControl,
    };
    const hadFocus = Boolean(this.pending || active);

    for (const name of COPIED) this.setAttribute(name, next.getAttribute(name) ?? '');
    // Only the content is swapped: the dialog stays open and the status region stays in place.
    replaceRegion(this, next, '[data-cart-drawer-content]');

    if (hadFocus) this.restoreFocus(target);
  }

  restoreFocus({ key, control }) {
    const line = [...this.querySelectorAll('[data-line-key]')].find((el) => el.dataset.lineKey === key);
    let element = line?.querySelector(`[data-cart-control="${control}"]`);
    // "-" is disabled at quantity 1: stay on the same line.
    if (element?.disabled) element = line.querySelector('input[data-cart-control="quantity"]');
    (element ?? this.querySelector('#CartDrawerTitle')).focus();
  }

  updateToggles() {
    const count = Number(this.dataset.itemCount);
    for (const badge of document.querySelectorAll('[data-cart-count]')) {
      badge.textContent = count;
      badge.hidden = count === 0;
    }
    for (const label of document.querySelectorAll('[data-cart-toggle-label]')) {
      label.textContent = this.dataset.toggleLabel;
    }
  }
}

function isCurrentPage(link) {
  return new URL(link.href, window.location.href).pathname === window.location.pathname;
}

if (!customElements.get('cart-drawer')) customElements.define('cart-drawer', CartDrawer);
