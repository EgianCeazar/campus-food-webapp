// The customer's orders: the list (#/orders) and one order (#/orders/{id})
// with live status, GCash payment and cancel.
// GET /api/orders, GET /api/orders/{id}, POST /api/orders/{id}/gcash, POST /api/orders/{id}/cancel
import { get, post } from '../api.js';
import {
  html, icon, money, fmtTime, fmtDateTime, addMinutes, statusBadge, toast, withBusy,
  loadingState, emptyState, confirmDialog, validateForm, required, pattern,
} from '../ui.js';

export const title = 'My orders';

const ACTIVE = ['Pending', 'Preparing', 'Ready'];
const STEPS = ['Pending', 'Preparing', 'Ready', 'Completed'];
const STEP_LABELS = { Pending: 'Order placed', Preparing: 'Preparing', Ready: 'Ready for pickup', Completed: 'Picked up' };
const REFRESH_SECONDS = 10;

export function render(root, ctx) {
  return ctx.params[0] ? renderOne(root, ctx, Number(ctx.params[0])) : renderList(root, ctx);
}

// ------------------------------------------------------------ list
function paymentText(o) {
  if (o.paymentMethod === 'cash') return o.paymentStatus === 'Paid' ? 'Cash · paid' : 'Cash at pickup';
  if (o.paymentStatus === 'Paid') return 'GCash · paid';
  if (o.paymentStatus === 'Refunded') return 'GCash · refunded';
  if (o.paymentStatus === 'Voided') return 'GCash · not paid';
  return o.gcashRefNo ? 'GCash · waiting for the stall to confirm' : 'GCash · send your payment';
}

async function renderList(root, ctx) {
  root.innerHTML = html`<h1>My orders</h1>${loadingState('Loading your orders…')}`;
  const orders = await get('/orders');
  if (!ctx.alive()) return;

  if (!orders.length) {
    root.innerHTML = html`<h1>My orders</h1>${emptyState('No orders yet', 'Orders from the last 30 days show here.',
      html`<a class="btn btn-primary" href="#/">${icon('store')} Order something</a>`)}`;
    return;
  }
  const active = orders.filter((o) => ACTIVE.includes(o.status));
  const past = orders.filter((o) => !ACTIVE.includes(o.status));
  const row = (o) => html`
    <li><a class="card order-row" href="#/orders/${o.orderId}">
      <span class="order-no">#${o.orderId}</span>
      <span class="order-main">
        <strong>${o.stallName}</strong>
        <span class="muted small">${o.lines.map((l) => `${l.quantity}× ${l.itemName}`).join(', ')}</span>
      </span>
      <span class="order-side">
        ${statusBadge(o.status)}
        <span class="small muted">${ACTIVE.includes(o.status) ? `Pickup ${fmtTime(o.pickupTime)}` : fmtDateTime(o.createdAt)}</span>
      </span>
      <strong class="order-total">${money(o.total)}</strong>
    </a></li>`;

  root.innerHTML = html`
    <h1>My orders</h1>
    ${active.length ? html`<h2 class="section-title">Active</h2><ul class="order-list">${active.map(row)}</ul>` : ''}
    ${past.length ? html`<h2 class="section-title">Past 30 days</h2><ul class="order-list">${past.map(row)}</ul>` : ''}`;
}

// ------------------------------------------------------------ one order
async function renderOne(root, ctx, id) {
  root.innerHTML = html`<nav class="crumbs"><a href="#/orders">My orders</a> / #${id}</nav>${loadingState('Loading the order…')}`;
  let order = await get(`/orders/${id}`);
  if (!ctx.alive()) return undefined;
  draw();

  // Check for changes every 10 seconds while the order is still active.
  // Only redraw when something changed, so a half-typed form is kept.
  const timer = setInterval(async () => {
    if (!ACTIVE.includes(order.status) || document.hidden) return;
    try {
      const fresh = await get(`/orders/${id}`);
      const changed = fresh.status !== order.status || fresh.paymentStatus !== order.paymentStatus || fresh.gcashRefNo !== order.gcashRefNo;
      order = fresh;
      if (changed && ctx.alive()) {
        draw();
        toast(`Order #${id}: ${STEP_LABELS[order.status] ?? order.status}.`);
      }
    } catch { /* try again next time */ }
  }, REFRESH_SECONDS * 1000);

  function tracker() {
    if (order.status === 'Cancelled' || order.status === 'Unclaimed') {
      return html`<div class="notice notice-error">${icon('x')}<span><strong>${order.status === 'Cancelled' ? 'Cancelled' : 'Not picked up'}</strong>
        ${order.cancelReason ? html` · ${order.cancelReason}` : ''}
        ${order.paymentStatus === 'Refunded' ? html`<br>Your GCash payment will be refunded by the stall.` : ''}</span></div>`;
    }
    const at = STEPS.indexOf(order.status);
    return html`<ol class="tracker">${STEPS.map((s, i) => html`
      <li class="${i < at ? 'done' : i === at ? 'current' : ''}" ${i === at ? html`aria-current="step"` : ''}>
        <span class="tracker-dot">${i < at || order.status === 'Completed' ? icon('check', 'icon-sm') : i + 1}</span>${STEP_LABELS[s]}
      </li>`)}</ol>`;
  }

  function paymentPanel() {
    if (order.paymentMethod === 'cash') {
      return order.paymentStatus === 'Paid'
        ? html`<p>${icon('check')} Paid in cash${order.amountTendered ? html` · received ${money(order.amountTendered)}, change ${money(order.changeGiven ?? 0)}` : ''}.</p>`
        : html`<p>Pay <strong>${money(order.total)}</strong> in cash when you pick up your order.</p>`;
    }
    if (order.paymentStatus === 'Paid') return html`<p>${icon('check')} GCash payment confirmed (ref. ${order.gcashRefNo}).</p>`;
    if (order.paymentStatus !== 'Pending') return html`<p>GCash payment: ${order.paymentStatus}.</p>`;
    if (order.gcashRefNo) return html`<p>${icon('clock')} Reference number <strong>${order.gcashRefNo}</strong> sent. The stall will check it in their GCash app and confirm.</p>`;
    if (order.status !== 'Pending') return '';
    const deadline = addMinutes(order.createdAt, 15);
    return html`
      <div class="gcash">
        <div class="gcash-steps">
          <p><strong>1.</strong> Send <strong>${money(order.total)}</strong> to <strong>${order.gcashName}</strong>, GCash number <strong>${order.gcashNumber}</strong>, before <strong>${fmtTime(deadline)}</strong> or the order is cancelled.</p>
          ${order.stallHasQr ? html`
            <figure class="qr">
              <img src="/api/stalls/${order.vendorId}/gcash-qr" alt="GCash QR code of ${order.stallName}" width="180" height="180">
              <figcaption><a href="/api/stalls/${order.vendorId}/gcash-qr?download=true" download>${icon('download', 'icon-sm')} Save QR code</a></figcaption>
            </figure>` : ''}
          <p><strong>2.</strong> Enter the 13-digit reference number from your GCash receipt.</p>
        </div>
        <form class="form gcash-form" novalidate>
          <div class="field">
            <label for="ref">GCash reference number</label>
            <input id="ref" name="refNo" inputmode="numeric" maxlength="13" autocomplete="off" placeholder="13 digits" required>
          </div>
          <div class="field">
            <label for="payer">Your GCash number</label>
            <input id="payer" name="payerMobile" inputmode="numeric" maxlength="11" placeholder="09XXXXXXXXX" required>
          </div>
          <p class="form-error" role="alert" hidden></p>
          <button class="btn btn-primary" type="submit">${icon('check')} Send payment details</button>
        </form>
      </div>`;
  }

  function draw() {
    root.innerHTML = html`
      <nav class="crumbs" aria-label="Breadcrumb"><a href="#/orders">My orders</a> / <span aria-current="page">#${order.orderId}</span></nav>
      <div class="page-head">
        <div>
          <h1>Order #${order.orderId}</h1>
          <p class="muted">${order.stallName} · ${order.location}</p>
        </div>
        ${statusBadge(order.status)}
      </div>
      ${tracker()}
      <div class="grid-2">
        <section class="card">
          <h2>Your food</h2>
          <table class="table">
            <thead><tr><th scope="col">Item</th><th scope="col" class="num">Qty</th><th scope="col" class="num">Amount</th></tr></thead>
            <tbody>${order.lines.map((l) => html`<tr><td>${l.itemName}<br><span class="muted small">${money(l.unitPrice)} each</span></td><td class="num">${l.quantity}</td><td class="num">${money(l.lineTotal)}</td></tr>`)}</tbody>
            <tfoot><tr><th scope="row" colspan="2">Total</th><td class="num"><strong>${money(order.total)}</strong></td></tr></tfoot>
          </table>
        </section>
        <section class="card">
          <h2>Pickup</h2>
          <dl class="facts">
            <div><dt>Pickup time</dt><dd>${fmtTime(order.pickupTime)} today</dd></div>
            <div><dt>Where</dt><dd>${order.location}</dd></div>
            <div><dt>Ordered</dt><dd>${fmtDateTime(order.createdAt)}</dd></div>
          </dl>
          <h2 class="mt">Payment · ${order.paymentMethod === 'gcash' ? 'GCash' : 'Cash'}</h2>
          ${paymentPanel()}
          ${order.status === 'Pending' ? html`<button type="button" class="btn btn-ghost btn-danger-text mt" data-cancel>${icon('x')} Cancel order</button>` : ''}
        </section>
      </div>
      ${ACTIVE.includes(order.status) ? html`<p class="muted small live"><span class="dot"></span>This page updates by itself every ${REFRESH_SECONDS} seconds.</p>` : ''}`;

    root.querySelector('.gcash-form')?.addEventListener('submit', submitGcash);
    root.querySelector('[data-cancel]')?.addEventListener('click', cancel);
  }

  async function submitGcash(e) {
    e.preventDefault();
    const form = e.target;
    const values = validateForm(form, {
      refNo: [required('Enter the reference number.'), pattern(/^\d{13}$/, 'A GCash reference number has exactly 13 digits.')],
      payerMobile: [required('Enter your GCash number.'), pattern(/^09\d{9}$/, 'Your GCash number is 11 digits and starts with 09.')],
    });
    if (!values) return;
    const errorBox = form.querySelector('.form-error');
    errorBox.hidden = true;
    try {
      const result = await withBusy(form.querySelector('button'), 'Sending…', () =>
        post(`/orders/${id}/gcash`, { refNo: values.refNo.trim(), payerMobile: values.payerMobile.trim() }));
      toast(result.message);
      order = await get(`/orders/${id}`);
      draw();
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    }
  }

  async function cancel(e) {
    const ok = await confirmDialog(`Cancel order #${id}? The food goes back on sale.`, { title: 'Cancel order', confirmLabel: 'Cancel order' });
    if (!ok) return;
    try {
      const result = await withBusy(e.target.closest('button'), 'Cancelling…', () => post(`/orders/${id}/cancel`, { reason: 'Cancelled by customer' }));
      toast(result.message);
      order = await get(`/orders/${id}`);
      draw();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  return () => clearInterval(timer);   // stop checking when the user leaves
}
