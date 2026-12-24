class StickyAddToCart extends HTMLElement {
  #intersection;
  #resize;

  connectedCallback() {
    this.addEventListener('click', this.#onClick);
    // The region around the main button survives variant changes; the button itself does not.
    const main = this.closest('[data-product-section]')?.querySelector('[data-product-region="buy-buttons"]');
    if (!main) return;

    // The root is stretched far below the viewport, so a button that is still below the fold counts
    // as intersecting and the bar only shows once the button has scrolled out above the viewport.
    this.#intersection = new IntersectionObserver((entries) => this.#toggle(!entries.at(-1).isIntersecting), {
      rootMargin: '0px 0px 1000000px 0px',
    });
    this.#intersection.observe(main);
    this.#resize = new ResizeObserver(() => this.#reserveSpace());
    this.#resize.observe(this);
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.#onClick);
    this.#intersection?.disconnect();
    this.#resize?.disconnect();
    document.body.style.removeProperty('padding-bottom');
  }

  // <product-form> only takes over submits made by the main button, so press that one.
  #onClick = (event) => {
    if (!event.target.closest('[data-sticky-button]')) return;
    const main = this.closest('[data-product-section]')?.querySelector('[data-add-to-cart]');
    if (!main) return;
    event.preventDefault();
    main.click();
  };

  #toggle(visible) {
    this.hidden = !visible;
    this.inert = !visible;
    this.#reserveSpace();
  }

  // Keeps the fixed bar off the last lines of the footer.
  #reserveSpace() {
    if (this.hidden) document.body.style.removeProperty('padding-bottom');
    else document.body.style.paddingBottom = `${this.offsetHeight}px`;
  }
}

customElements.define('sticky-add-to-cart', StickyAddToCart);
