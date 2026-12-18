// The cart: change quantities, remove lines, and check out one stall at a time.
// GET /api/cart, PUT /api/cart/{itemId}, DELETE /api/cart/{itemId},
// GET /api/stalls/{id}/pickup-slots, POST /api/orders
import { get, put, del, post } from '../api.js';
import { html, icon, money, fmtTime, toast, withBusy, loadingState, emptyState, confirmDialog } from '../ui.js';

export const title = 'Cart';

export async function render(root, ctx) {
  root.innerHTML = html`<h1>Your cart</h1>${loadingState('Loading your cart…')}`;

  // What the customer chose per stall, kept when the cart is redrawn.
  const choices = new Map();   // vendorId -> { pickup, method }
  let slotsByStall = new Map();

  async function load() {
    const cart = await get('/cart');
    if (!ctx.alive()) return;
    ctx.setCartCount(cart.count);

    if (!cart.lines.length) {
      root.innerHTML = html`<h1>Your cart</h1>${emptyState('Your cart is empty', 'Browse the stalls and add something you like.',
        html`<a class="btn btn-primary" href="#/">${icon('store')} Browse stalls</a>`)}`;
      return;
    }

    // Group the lines by stall: each stall is its own order.
    const groups = new Map();
    for (const line of cart.lines) {
      if (!groups.has(line.vendorId)) groups.set(line.vendorId, { stallName: line.stallName, lines: [] });
      groups.get(line.vendorId).lines.push(line);
    }

    // Pickup times for every stall in the cart, fetched in parallel.
    const missing = [...groups.keys()].filter((v) => !slotsByStall.has(v));
    const fetched = await Promise.all(missing.map((v) => get(`/stalls/${v}/pickup-slots`).catch(() => [])));
    missing.forEach((v, i) => slotsByStall.set(v, fetched[i]));
    if (!ctx.alive()) return;

    root.innerHTML = html`
      <h1>Your cart <span class="muted">(${cart.count} item${cart.count === 1 ? '' : 's'})</span></h1>
      ${groups.size > 1 ? html`<p class="notice notice-info">${icon('store')}<span>You have food from ${groups.size} stalls. Each stall is a separate order with its own pickup time and payment.</span></p>` : ''}
      ${[...groups].map(([vendorId, g]) => stallBlock(vendorId, g))}`;
  }

  function stallBlock(vendorId, group) {
    const total = group.lines.reduce((sum, l) => sum + Number(l.lineTotal), 0);
    const problems = group.lines.filter((l) => !l.isAvailable || l.quantity > l.stockQty);
    const slots = slotsByStall.get(vendorId) ?? [];
    const choice = choices.get(vendorId) ?? { pickup: '', method: 'gcash' };
    return html`
      <section class="card cart-group" data-vendor="${vendorId}" aria-labelledby="stall-${vendorId}">
        <header class="cart-head">
          <h2 id="stall-${vendorId}">${icon('store')} <a href="#/stall/${vendorId}">${group.stallName}</a></h2>
          <span class="muted">${money(total)}</span>
        </header>
        <ul class="cart-lines">
          ${group.lines.map((l) => html`
            <li class="cart-line${!l.isAvailable || l.quantity > l.stockQty ? ' has-problem' : ''}" data-item="${l.itemId}">
              ${l.imageUrl ? html`<img src="${l.imageUrl}" alt="" width="56" height="56" loading="lazy">` : html`<span class="thumb-empty">${icon('utensils')}</span>`}
              <div class="line-info">
                <strong>${l.itemName}</strong>
                <span class="muted small">${money(l.price)} each</span>
                ${!l.isAvailable ? html`<span class="field-error">No longer available. Please remove it.</span>`
                  : l.quantity > l.stockQty ? html`<span class="field-error">Only ${l.stockQty} left today.</span>` : ''}
              </div>
              <div class="stepper" aria-label="Quantity of ${l.itemName}">
                <button type="button" class="btn-icon-sm" data-qty="${l.quantity - 1}" ${l.quantity <= 1 ? html`disabled` : ''} aria-label="One less">${icon('minus', 'icon-sm')}</button>
                <output aria-live="polite">${l.quantity}</output>
                <button type="button" class="btn-icon-sm" data-qty="${l.quantity + 1}" ${l.quantity >= Math.min(10, l.stockQty) ? html`disabled` : ''} aria-label="One more">${icon('plus', 'icon-sm')}</button>
              </div>
              <strong class="line-total">${money(l.lineTotal)}</strong>
              <button type="button" class="btn btn-ghost btn-icon" data-remove aria-label="Remove ${l.itemName}">${icon('trash')}</button>
            </li>`)}
        </ul>

        <form class="checkout" novalidate>
          <div class="field">
            <label for="pickup-${vendorId}">Pickup time today</label>
            ${slots.length
              ? html`<select id="pickup-${vendorId}" name="pickup" required>
                  <option value="">Choose a time…</option>
                  ${slots.map((s) => html`<option value="${s}" ${s === choice.pickup ? html`selected` : ''}>${fmtTime(s)}</option>`)}
                </select>`
              : html`<p class="muted small" id="pickup-${vendorId}">No pickup times left today (the stall is closed, closing soon, or every time is full).</p>`}
          </div>
          <fieldset class="field">
            <legend>Payment</legend>
            <div class="pay-options">
              <label class="pay-option"><input type="radio" name="method" value="gcash" ${choice.method === 'gcash' ? html`checked` : ''}>
                <span><strong>GCash</strong><small>Send it now, then enter the reference number</small></span></label>
              <label class="pay-option"><input type="radio" name="method" value="cash" ${choice.method === 'cash' ? html`checked` : ''}>
                <span><strong>Cash</strong><small>Pay when you pick it up</small></span></label>
            </div>
          </fieldset>
          <p class="form-error" role="alert" hidden></p>
          <button class="btn btn-primary btn-block" type="submit" ${!slots.length || problems.length ? html`disabled` : ''}>
            Place order · ${money(total)}
          </button>
        </form>
      </section>`;
  }

  // Remember the choices as the customer makes them.
  root.addEventListener('change', (e) => {
    const block = e.target.closest('[data-vendor]');
    if (!block) return;
    const vendorId = Number(block.dataset.vendor);
    const form = block.querySelector('form');
    choices.set(vendorId, { pickup: form.elements.pickup?.value ?? '', method: form.elements.method.value });
  });

  root.addEventListener('click', async (e) => {
    const line = e.target.closest('[data-item]');
    if (!line) return;
    const itemId = Number(line.dataset.item);
    const qtyButton = e.target.closest('[data-qty]');
    const removeButton = e.target.closest('[data-remove]');
    try {
      if (qtyButton) {
        line.classList.add('is-busy');
        await put(`/cart/${itemId}`, { quantity: Number(qtyButton.dataset.qty) });
        await load();
      } else if (removeButton) {
        const name = line.querySelector('strong').textContent;
        if (!(await confirmDialog(`Remove ${name} from your cart?`, { title: 'Remove item', confirmLabel: 'Remove' }))) return;
        line.classList.add('is-busy');
        await del(`/cart/${itemId}`);
        toast(`${name} removed.`);
        await load();
      }
    } catch (error) {
      line.classList.remove('is-busy');
      toast(error.message, 'error');
    }
  });

  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const block = form.closest('[data-vendor]');
    const vendorId = Number(block.dataset.vendor);
    const errorBox = form.querySelector('.form-error');
    const pickup = form.elements.pickup?.value;
    const method = form.elements.method.value;
    errorBox.hidden = true;
    if (!pickup) {
      errorBox.textContent = 'Choose a pickup time.';
      errorBox.hidden = false;
      form.elements.pickup?.focus();
      return;
    }
    try {
      const button = form.querySelector('button[type=submit]');
      const result = await withBusy(button, 'Placing order…', () =>
        post('/orders', { vendorId, method, pickupTime: pickup }));
      toast(result.message);
      ctx.refreshCartCount();
      ctx.go(`/orders/${result.orderId}`);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      // A pickup time may have filled up meanwhile: get fresh times.
      if (error.status === 409 || error.status === 400) {
        slotsByStall.delete(vendorId);
      }
    }
  });

  await load();
}
