import { nextIndex, shouldCloseOnFocusOut } from '@theme/menu-logic';

const FOCUSABLE = 'a[href], button, summary';

// Enhances the <details> menus in the header, which already open and close without this script.
class MegaMenu extends HTMLElement {
  connectedCallback() {
    this.listeners = new AbortController();
    const { signal } = this.listeners;

    this.panels = [...this.querySelectorAll('[data-panel]')];
    this.topItems = [...this.querySelectorAll('[data-top-item]')];
    this.drawer = this.querySelector('[data-drawer]');

    for (const details of this.panels) {
      this.syncExpanded(details);
      details.addEventListener('toggle', () => this.onPanelToggle(details), { signal });
      details.addEventListener('focusout', (event) => this.onFocusOut(details, event), { signal });
    }

    if (this.drawer) this.setUpDrawer(signal);

    this.addEventListener('keydown', (event) => this.onTopItemKeydown(event), { signal });
    document.addEventListener('keydown', (event) => this.onEscape(event), { signal });
    document.addEventListener('click', (event) => this.onOutsideClick(event), { signal });
    // The theme editor selects a promo block that sits inside a closed panel.
    document.addEventListener(
      'shopify:block:select',
      (event) => {
        const panel = this.panels.find((details) => details.contains(event.target));
        if (panel) panel.open = true;
      },
      { signal },
    );

    // Each layout hides the other's menu, which would leave it open (and the page locked) out of sight.
    matchMedia('(min-width: 990px)').addEventListener(
      'change',
      () => {
        for (const details of this.panels) details.open = false;
        if (this.drawer) this.drawer.open = false;
      },
      { signal },
    );

    this.dataset.enhanced = '';
  }

  disconnectedCallback() {
    this.listeners.abort();
  }

  setUpDrawer(signal) {
    this.drawerTrigger = this.drawer.querySelector('[data-drawer-trigger]');
    this.drawerPanel = this.drawer.querySelector('[data-drawer-panel]');
    const close = this.drawer.querySelector('[data-drawer-close]');

    close.hidden = false;
    this.drawerPanel.setAttribute('role', 'dialog');
    this.drawerPanel.setAttribute('aria-modal', 'true');
    this.drawer.toggleAttribute('scroll-lock', true);
    this.syncExpanded(this.drawer);

    close.addEventListener('click', () => this.closeDrawer(), { signal });
    this.drawer.querySelector('[data-drawer-backdrop]').addEventListener('click', () => this.closeDrawer(), { signal });
    this.drawer.addEventListener('keydown', (event) => this.trapFocus(event), { signal });
    this.drawer.addEventListener(
      'toggle',
      (event) => {
        // Nested accordions fire their own toggle events.
        if (event.target !== this.drawer) return;
        this.syncExpanded(this.drawer);
        if (this.drawer.open) close.focus();
      },
      { signal },
    );
    // A link to an anchor on the same page would otherwise leave the drawer over it.
    this.drawerPanel.addEventListener(
      'click',
      (event) => {
        if (event.target.closest('a[href]')) this.drawer.open = false;
      },
      { signal },
    );
  }

  syncExpanded(details) {
    details.querySelector(':scope > summary').setAttribute('aria-expanded', String(details.open));
  }

  onPanelToggle(details) {
    this.syncExpanded(details);
    if (!details.open) return;
    for (const other of this.panels) {
      if (other !== details) other.open = false;
    }
  }

  onFocusOut(details, event) {
    const next = event.relatedTarget;
    // No target means a click on something unfocusable, possibly inside the panel: see onOutsideClick.
    if (!details.open || !next) return;
    const trigger = details.querySelector(':scope > summary');
    const panel = details.querySelector('[data-panel-body]');
    if (shouldCloseOnFocusOut(panel.contains(next), next === trigger)) details.open = false;
  }

  onOutsideClick(event) {
    for (const details of this.panels) {
      if (details.open && !details.contains(event.target)) details.open = false;
    }
  }

  onEscape(event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (this.drawer?.open) {
      event.preventDefault();
      this.closeDrawer();
      return;
    }
    const open = this.panels.find((details) => details.open);
    if (!open) return;
    event.preventDefault();
    open.open = false;
    open.querySelector(':scope > summary').focus();
  }

  onTopItemKeydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = this.topItems.indexOf(event.target);
    if (index < 0) return;

    if (event.key === 'ArrowDown') {
      const details = event.target.parentElement;
      if (!details.matches('[data-panel][open]')) return;
      event.preventDefault();
      details.querySelector('[data-panel-body] a[href]')?.focus();
      return;
    }

    const next = nextIndex(index, this.topItems.length, event.key);
    if (next === null) return;
    event.preventDefault();
    this.topItems[next].focus();
  }

  closeDrawer() {
    this.drawer.open = false;
    this.drawerTrigger.focus();
  }

  trapFocus(event) {
    if (event.key !== 'Tab' || !this.drawer.open) return;
    // Links in closed accordions are not visible, so they must not count as the last stop.
    const stops = [...this.drawerPanel.querySelectorAll(FOCUSABLE)].filter((element) => element.checkVisibility());
    const first = stops[0];
    const last = stops.at(-1);
    const inside = stops.includes(document.activeElement);

    if (event.shiftKey && (!inside || document.activeElement === first)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
      event.preventDefault();
      first?.focus();
    }
  }
}

customElements.define('mega-menu', MegaMenu);
