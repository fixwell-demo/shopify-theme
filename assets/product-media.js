class ProductMedia extends HTMLElement {
  connectedCallback() {
    this.addEventListener('click', this.#onClick);
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.#onClick);
  }

  // Delegated, and queried on each click: a variant change replaces everything inside.
  #onClick = (event) => {
    const thumbnail = event.target.closest('[data-media-thumbnail]');
    if (!thumbnail) return;
    const id = thumbnail.dataset.mediaThumbnail;

    for (const item of this.querySelectorAll('[data-media-id]')) item.hidden = item.dataset.mediaId !== id;
    for (const button of this.querySelectorAll('[data-media-thumbnail]')) {
      if (button === thumbnail) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  };
}

customElements.define('product-media', ProductMedia);
