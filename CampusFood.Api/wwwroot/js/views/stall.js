// One stall's menu, with category filters and "Add to cart".
// GET /api/stalls/{id} and GET /api/stalls/{id}/menu (in parallel), POST /api/cart
import { get, post } from '../api.js';
import { html, icon, money, fmtTime, toast, withBusy, skeletonCards, emptyState } from '../ui.js';

export const title = 'Menu';

export async function render(root, ctx) {
  const id = Number(ctx.params[0]);
  root.innerHTML = html`<div class="crumbs"><a href="#/">Stalls</a> / …</div>${skeletonCards(6)}`;

  // Two requests at the same time: both show in the Network tab.
  const [stall, menu] = await Promise.all([get(`/stalls/${id}`), get(`/stalls/${id}/menu`)]);
  if (!ctx.alive()) return;
  document.title = `${stall.stallName} · Campus Food`;

  const role = ctx.state.user?.role ?? 'guest';
  const categories = [...new Set(menu.map((i) => i.categoryName))];

  root.innerHTML = html`
    <nav class="crumbs" aria-label="Breadcrumb"><a href="#/">Stalls</a> / <span aria-current="page">${stall.stallName}</span></nav>
    <section class="stall-hero card">
      <div>
        <h1>${stall.stallName}</h1>
        <p class="meta">${icon('pin', 'icon-sm')}${stall.location}
          <span class="sep">·</span>${icon('clock', 'icon-sm')}${fmtTime(stall.opensAt)} – ${fmtTime(stall.closesAt)}
          <span class="sep">·</span>Ready in about ${stall.prepMinutes} min</p>
      </div>
      ${stall.isOpenNow
        ? html`<span class="badge badge-green"><span class="dot"></span>Open now</span>`
        : html`<span class="badge badge-gray">${stall.pausedUntil ? `Busy until ${fmtTime(stall.pausedUntil)}` : 'Closed now'}</span>`}
    </section>
    ${!stall.isOpenNow ? html`<p class="notice">${icon('alert')}This stall is not taking orders right now. You can still add food to your cart and order when it opens.</p>` : ''}
    ${role === 'guest' ? html`<p class="notice notice-info">${icon('user')}<span><a href="#/login?next=/stall/${id}">Log in</a> to add food to your cart.</span></p>` : ''}

    <div class="chips" role="group" aria-label="Filter by category">
      <button type="button" class="chip" aria-pressed="true" data-cat="">All <span>${menu.length}</span></button>
      ${categories.map((c) => html`<button type="button" class="chip" aria-pressed="false" data-cat="${c}">${c} <span>${menu.filter((i) => i.categoryName === c).length}</span></button>`)}
    </div>
    <div id="menu"></div>`;

  const menuBox = root.querySelector('#menu');

  function itemCard(item) {
    const soldOut = !item.isAvailable || item.stockQty <= 0;
    const max = Math.min(10, item.stockQty);
    return html`
      <article class="card dish${soldOut ? ' sold-out' : ''}" data-item="${item.itemId}">
        <div class="dish-media">
          ${item.imageUrl ? html`<img src="${item.imageUrl}" alt="" loading="lazy" width="320" height="200">` : html`<span class="dish-placeholder">${icon('utensils', 'icon-lg')}</span>`}
          ${soldOut ? html`<span class="tag tag-dark">${item.isAvailable ? 'Sold out today' : 'Unavailable'}</span>`
            : item.stockQty <= 5 ? html`<span class="tag">${item.stockQty} left</span>` : ''}
        </div>
        <div class="dish-body">
          <h3>${item.itemName}</h3>
          <p class="muted small clamp">${item.description ?? ''}</p>
          <div class="dish-foot">
            <strong class="price">${money(item.price)}</strong>
            ${role === 'customer' && !soldOut ? html`
              <div class="add-row">
                <div class="stepper" aria-label="Quantity">
                  <button type="button" class="btn-icon-sm" data-step="-1" aria-label="Less">${icon('minus', 'icon-sm')}</button>
                  <input type="number" min="1" max="${max}" value="1" aria-label="Quantity of ${item.itemName}" data-qty>
                  <button type="button" class="btn-icon-sm" data-step="1" aria-label="More">${icon('plus', 'icon-sm')}</button>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-add>${icon('cart', 'icon-sm')} Add</button>
              </div>` : ''}
          </div>
        </div>
      </article>`;
  }

  function draw(category) {
    const items = menu.filter((i) => !category || i.categoryName === category);
    menuBox.innerHTML = items.length
      ? html`<div class="grid-cards grid-dishes">${items.map(itemCard)}</div>`
      : emptyState('No items yet', 'This stall has not added any food yet.');
  }
  draw('');

  root.querySelector('.chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    root.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
    draw(chip.dataset.cat);
  });

  // One listener for every card (event delegation).
  menuBox.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-item]');
    if (!card) return;
    const qtyInput = card.querySelector('[data-qty]');
    const step = e.target.closest('[data-step]');
    if (step && qtyInput) {
      const next = Number(qtyInput.value) + Number(step.dataset.step);
      qtyInput.value = Math.max(1, Math.min(Number(qtyInput.max), next));
      return;
    }
    const addButton = e.target.closest('[data-add]');
    if (!addButton) return;

    const quantity = Number(qtyInput.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > Number(qtyInput.max)) {
      toast(`Choose 1 to ${qtyInput.max}.`, 'error');
      qtyInput.focus();
      return;
    }
    try {
      const result = await withBusy(addButton, 'Adding…', () =>
        post('/cart', { itemId: Number(card.dataset.item), quantity }));
      toast(result.message);
      qtyInput.value = 1;
      ctx.refreshCartCount();
    } catch (error) {
      toast(error.message, 'error');
    }
  });
}
