class ProductQuantity extends HTMLElement {
  connectedCallback() {
    this.addEventListener('click', this.#onClick);
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.#onClick);
  }

  #onClick = (event) => {
    const step = event.target.closest('[data-quantity-step]');
    const input = this.querySelector('input[name="quantity"]');
    if (!step || !input) return;

    if (Number(step.dataset.quantityStep) > 0) input.stepUp();
    else input.stepDown();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
}

customElements.define('product-quantity', ProductQuantity);
