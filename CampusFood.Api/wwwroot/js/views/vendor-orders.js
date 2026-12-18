// The stall's live order queue (refreshes every 10 seconds) and today's
// finished orders. GET /api/vendor/orders, PATCH /api/vendor/orders/{id}/status,
// POST .../confirm-gcash, POST .../collect-cash, POST .../cancel
import { get, post, patch } from '../api.js';
import { html, icon, money, fmtTime, statusBadge, toast, withBusy, loadingState, confirmDialog } from '../ui.js';

export const title = 'Order queue';

const REFRESH_SECONDS = 10;
const COLUMNS = [
  { status: 'Pending', title: 'New orders' },
  { status: 'Preparing', title: 'Preparing' },
  { status: 'Ready', title: 'Ready for pickup' },
];

function paymentBadge(o) {
  if (o.paymentMethod === 'cash') return html`<span class="badge badge-gray">Cash ${o.paymentStatus === 'Paid' ? '· paid' : 'at pickup'}</span>`;
  if (o.paymentStatus === 'Paid') return html`<span class="badge badge-green">GCash · paid</span>`;
  if (o.paymentStatus === 'Refunded') return html`<span class="badge badge-red">GCash · refund due</span>`;
  if (o.gcashRefNo) return html`<span class="badge badge-amber">GCash · check ref</span>`;
  return html`<span class="badge badge-gray">GCash · not paid yet</span>`;
}

function actions(o) {
  const gcash = o.paymentMethod === 'gcash';
  switch (o.status) {
    case 'Pending':
      return html`
        ${gcash && o.paymentStatus === 'Pending' && o.gcashRefNo
          ? html`<button class="btn btn-green btn-sm" data-act="confirm">${icon('check', 'icon-sm')} Confirm GCash</button>` : ''}
        ${!gcash || o.paymentStatus === 'Paid'
          ? html`<button class="btn btn-primary btn-sm" data-act="status" data-to="Preparing">Start preparing</button>` : ''}
        ${gcash && o.paymentStatus === 'Pending' && !o.gcashRefNo ? html`<span class="muted small">Waiting for the customer's payment</span>` : ''}
        <button class="btn btn-ghost btn-sm btn-danger-text" data-act="cancel">Cancel</button>`;
    case 'Preparing':
      return html`<button class="btn btn-primary btn-sm" data-act="status" data-to="Ready">${icon('check', 'icon-sm')} Mark ready</button>`;
    case 'Ready':
      return gcash
        ? html`<button class="btn btn-green btn-sm" data-act="status" data-to="Completed">${icon('check', 'icon-sm')} Picked up</button>
               <button class="btn btn-ghost btn-sm" data-act="status" data-to="Unclaimed">No-show</button>`
        : html`<form class="cash-form" data-cash novalidate>
                 <label class="sr-only" for="cash-${o.orderId}">Cash received</label>
                 <input id="cash-${o.orderId}" name="amount" type="number" min="${o.total}" step="0.01" inputmode="decimal" placeholder="Cash received" required>
                 <button class="btn btn-green btn-sm" type="submit">Collect</button>
               </form>
               <button class="btn btn-ghost btn-sm" data-act="status" data-to="Unclaimed">No-show</button>`;
    default:
      return '';
  }
}

function ticket(o) {
  return html`
    <article class="card ticket" data-order="${o.orderId}" data-total="${o.total}" aria-label="Order ${o.orderId}">
      <header class="ticket-head">
        <strong>#${o.orderId}</strong>
        <span class="pickup">${icon('clock', 'icon-sm')}${fmtTime(o.pickupTime)}</span>
      </header>
      <p class="ticket-who">${o.customerName}</p>
      <ul class="ticket-lines">${o.lines.map((l) => html`<li><span>${l.quantity}×</span> ${l.itemName}</li>`)}</ul>
      <div class="ticket-pay">${paymentBadge(o)}<strong>${money(o.total)}</strong></div>
      ${o.gcashRefNo && o.paymentStatus === 'Pending' ? html`<p class="small">Ref. <strong class="mono">${o.gcashRefNo}</strong>: check it in your GCash app first.</p>` : ''}
      <div class="ticket-actions">${actions(o)}</div>
    </article>`;
}

export async function render(root, ctx) {
  let view = 'active';
  let lastSeen = new Set();
  let firstLoad = true;

  root.innerHTML = html`
    <div class="page-head">
      <div>
        <h1>Order queue</h1>
        <p class="muted live"><span class="dot"></span>Updates every ${REFRESH_SECONDS} seconds · <span id="updated">…</span></p>
      </div>
      <div class="tabs tabs-inline" role="tablist" aria-label="Which orders">
        <button type="button" role="tab" aria-selected="true" data-view="active">Active</button>
        <button type="button" role="tab" aria-selected="false" data-view="done">Done today</button>
      </div>
    </div>
    <div id="queue">${loadingState('Loading orders…')}</div>`;
  const box = root.querySelector('#queue');

  async function load({ quiet = false } = {}) {
    // Don't redraw while the vendor is typing a cash amount.
    if (quiet && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    const orders = await get(`/vendor/orders?view=${view}`);
    if (!ctx.alive()) return;
    root.querySelector('#updated').textContent = `last checked ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;

    if (view === 'active') {
      const fresh = orders.filter((o) => o.status === 'Pending' && !lastSeen.has(o.orderId));
      if (!firstLoad && fresh.length) toast(`${fresh.length} new order${fresh.length === 1 ? '' : 's'}!`);
      lastSeen = new Set(orders.map((o) => o.orderId));
      firstLoad = false;
      box.innerHTML = html`<div class="queue">${COLUMNS.map((c) => {
        const list = orders.filter((o) => o.status === c.status);
        return html`<section class="queue-col" aria-labelledby="col-${c.status}">
          <h2 id="col-${c.status}">${c.title} <span class="count">${list.length}</span></h2>
          ${list.length ? list.map(ticket) : html`<p class="queue-empty muted">Nothing here.</p>`}
        </section>`;
      })}</div>`;
    } else {
      box.innerHTML = orders.length
        ? html`<div class="card table-wrap"><table class="table">
            <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Items</th><th scope="col">Status</th><th scope="col">Payment</th><th scope="col" class="num">Total</th></tr></thead>
            <tbody>${orders.map((o) => html`<tr>
              <td>#${o.orderId}<br><span class="muted small">${fmtTime(o.pickupTime)}</span></td>
              <td>${o.customerName}</td>
              <td class="small">${o.lines.map((l) => `${l.quantity}× ${l.itemName}`).join(', ')}</td>
              <td>${statusBadge(o.status)}${o.cancelReason ? html`<br><span class="muted small">${o.cancelReason}</span>` : ''}</td>
              <td>${paymentBadge(o)}</td>
              <td class="num">${money(o.total)}</td></tr>`)}</tbody>
          </table></div>`
        : html`<div class="empty card"><p class="muted">No finished orders yet today.</p></div>`;
    }
  }

  root.querySelector('[role=tablist]').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-view]');
    if (!tab || tab.dataset.view === view) return;
    view = tab.dataset.view;
    root.querySelectorAll('[data-view]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    box.innerHTML = loadingState('Loading orders…');
    load().catch((error) => toast(error.message, 'error'));
  });

  // Buttons on the tickets (one listener for all of them).
  box.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-act]');
    if (!button) return;
    const id = Number(button.closest('[data-order]').dataset.order);
    try {
      let result;
      if (button.dataset.act === 'confirm') {
        const ok = await confirmDialog(`Did you see this payment in your GCash app? Confirm order #${id} as paid.`,
          { title: 'Confirm GCash payment', confirmLabel: 'Yes, it is paid', danger: false });
        if (!ok) return;
        result = await withBusy(button, 'Confirming…', () => post(`/vendor/orders/${id}/confirm-gcash`));
      } else if (button.dataset.act === 'status') {
        if (button.dataset.to === 'Unclaimed' && !(await confirmDialog(`Mark order #${id} as not picked up?`, { title: 'No-show', confirmLabel: 'Mark no-show' }))) return;
        result = await withBusy(button, 'Saving…', () => patch(`/vendor/orders/${id}/status`, { status: button.dataset.to }));
      } else if (button.dataset.act === 'cancel') {
        if (!(await confirmDialog(`Cancel order #${id}? The customer will see it as cancelled.`, { title: 'Cancel order', confirmLabel: 'Cancel order' }))) return;
        result = await withBusy(button, 'Cancelling…', () => post(`/vendor/orders/${id}/cancel`, { reason: 'Cancelled by the stall' }));
      }
      toast(result.message);
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const card = form.closest('[data-order]');
    const id = Number(card.dataset.order);
    const total = Number(card.dataset.total);
    const amount = Number(form.elements.amount.value);
    if (!form.elements.amount.value || Number.isNaN(amount) || amount < total) {
      toast(`Enter the cash received: at least ${money(total)}.`, 'error');
      form.elements.amount.focus();
      return;
    }
    try {
      const result = await withBusy(form.querySelector('button'), 'Saving…', () =>
        post(`/vendor/orders/${id}/collect-cash`, { amountTendered: amount }));
      toast(result.message);
      form.elements.amount.blur();
      await load();
    } catch (error) {
      toast(error.message, 'error');
    }
  });

  await load();
  const timer = setInterval(() => {
    if (!document.hidden) load({ quiet: true }).catch(() => {});
  }, REFRESH_SECONDS * 1000);
  return () => clearInterval(timer);
}
