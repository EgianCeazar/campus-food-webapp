// Customer pages: home, stall menu, checkout, order tracking, my orders,
// account, help, log in and sign up.
import { e, peso, plural, api, qs, fmt, fmtTime, fmtDatetime, fmtHours, now, parse, initials } from '../core.js';
import {
  icon, foodArt, catSlug, itemVisual, stallCard, dishCard, addButton, cartLine, flashHtml, openLabel,
  orderHeadline, orderStepIndex, ORDER_STEPS, statusBadge, paymentBadge, gcashQrUrl, hidden, emptySummary, emptyState,
} from '../ui.js';

const CATEGORIES = {
  'Silog Meals': 'Silog', 'Rice Meals': 'Rice meals', 'Noodles & Pasta': 'Noodles',
  Snacks: 'Snacks', Drinks: 'Drinks', Desserts: 'Desserts',
};
const homeFor = (role) => (role === 'vendor' ? '/vendor' : role === 'admin' ? '/admin' : '/');
const roleOf = (ctx) => (ctx.session.user ? ctx.session.user.role : 'guest');

function searchTerms(ctx) {
  const q = (ctx.query.get('q') || '').trim().slice(0, 60);
  const c = ctx.query.get('cat') || '';
  return { q, cat: CATEGORIES[c] ? c : '' };
}

// ================================================================ home

const home = {
  path: '/',
  mobileSearch: true,
  redirect: (ctx) => (['vendor', 'admin'].includes(roleOf(ctx)) ? homeFor(roleOf(ctx)) : null),
  load: (ctx) => api('/api/pages/home' + qs(searchTerms(ctx))),
  title: (d, ctx) => {
    const { q, cat } = searchTerms(ctx);
    return q ? `“${q}”` : cat ? CATEGORIES[cat] : 'Order ahead from campus stalls';
  },
  poll: (ctx, d) => (d && d.active && d.active.length ? { url: '/api/status?scope=customer', every: 15 } : null),
  render(d, ctx) {
    const { q, cat } = searchTerms(ctx);
    const searching = q !== '' || cat !== '';
    const isCustomer = roleOf(ctx) === 'customer';
    const openStalls = d.stalls.filter((s) => s.is_open_now);
    const closedStalls = d.stalls.filter((s) => !s.is_open_now);
    const firstPickup = (openStalls.find((s) => s.earliest) || {}).earliest;
    let h = '';

    if (d.active.length) {
      h += '<section class="live-orders" aria-label="Your active orders">';
      for (const o of d.active) {
        const [headline, , ic] = orderHeadline(o);
        const step = orderStepIndex(o.order_status);
        h += '<a class="live-order' + (o.order_status === 'Ready' ? ' is-ready' : '') + '" href="/order/' + o.order_id + '">' +
          '<span class="lo-icon">' + icon(ic, 'icon-lg') + '</span><span class="lo-main">' +
          '<span class="lo-title">' + e(headline) + '</span>' +
          '<span class="lo-sub">' + e(o.stall_name) + ' · pickup ' + e(fmtTime(o.pickup_time)) + ' · ' + e(peso(o.total_amount)) + '</span>' +
          '<span class="mini-steps" aria-hidden="true">' + [0, 1, 2, 3].map((i) => '<span' + (i <= step ? ' class="on"' : '') + '></span>').join('') + '</span>' +
          '</span><span class="go">' + icon('right') + '</span></a>';
      }
      h += '</section>';
    }

    if (!searching) {
      h += '<section class="hero"><div>' +
        '<span class="eyebrow"><span class="live-dot"></span>' + openStalls.length + ' of ' + d.stalls.length + ' stalls taking orders now</span>' +
        '<h1>Skip the canteen line. <em>Order ahead.</em></h1>' +
        '<p>Choose your food, pick a pickup time today, and pay with GCash or cash. It will be ready when you get to the stall.</p>' +
        '<div class="hero-actions">' +
        (ctx.session.user
          ? '<a class="btn btn-lg" href="#stalls">Browse stalls ' + icon('arrow') + '</a><a class="btn btn-lg btn-outline" href="/orders">My orders</a>'
          : '<a class="btn btn-lg" href="/register">Create free account ' + icon('arrow') + '</a><a class="btn btn-lg btn-outline" href="#stalls">Browse stalls</a>') +
        '</div><div class="hero-steps" aria-label="How it works">' +
        '<span class="hero-step"><span class="n">1</span>Choose your food</span>' +
        '<span class="hero-step"><span class="n">2</span>Pick a pickup time</span>' +
        '<span class="hero-step"><span class="n">3</span>Pay &amp; pick up</span></div></div>' +
        '<div class="hero-art" aria-hidden="true">' +
        '<span class="bubble b1">' + foodArt('Silog Meals', '') + '</span><span class="bubble b2">' + foodArt('Drinks', '') + '</span>' +
        '<span class="bubble b3">' + foodArt('Noodles & Pasta', '') + '</span><span class="bubble b4">' + foodArt('Desserts', '') + '</span>' +
        (firstPickup ? '<span class="tag">' + icon('clock') + '<span>Earliest pickup<strong>Today, ' + e(fmtTime(firstPickup)) + '</strong></span></span>' : '') +
        '</div></section>';
    }

    h += '<section class="' + (searching ? '' : 'section') + '" aria-label="Categories">' +
      (searching ? '' : '<div class="section-head"><div><h2>What are you craving?</h2></div></div>') + '<nav class="cat-rail">' +
      Object.entries(CATEGORIES).map(([name, label]) =>
        '<a class="cat' + (cat === name ? ' active' : '') + '" href="/' + (cat === name ? '' : qs({ cat: name })) + '"' + (cat === name ? ' aria-current="page"' : '') + '>' +
        '<span class="cat-img tint-' + catSlug(name) + '">' + foodArt(name, '') + '</span>' + e(label) + '</a>').join('') +
      '</nav></section>';

    if (searching) {
      const results = d.results, hits = d.stallHits;
      h += '<section class="section"><div class="section-head"><div><h2>' +
        (q ? 'Results for “' + e(q) + '”' : e(CATEGORIES[cat])) + (q && cat ? ' in ' + e(CATEGORIES[cat]) : '') + '</h2>' +
        '<p>' + results.length + ' ' + plural(results.length, 'dish', 'dishes') + (hits.length ? ' and ' + hits.length + ' ' + plural(hits.length, 'stall') : '') + '</p></div>' +
        '<a class="btn btn-secondary btn-small" href="/">' + icon('x', 'icon-sm') + 'Clear</a></div>';
      if (hits.length) h += '<div class="grid grid-3">' + hits.map(stallCard).join('') + '</div><div class="mt-lg"></div>';
      if (results.length) h += '<div class="dish-grid">' + results.map((x) => dishCard(x, null, isCustomer)).join('') + '</div>';
      else if (!hits.length) h += '<div class="empty"><div class="empty-art tint-other">' + foodArt('Other', '') + '</div><h2>No matches</h2><p>Try another word, like “adobo”, “pancit” or “coffee”.</p></div>';
      h += '</section>';
      return h;
    }

    h += '<section class="section" id="stalls"><div class="section-head"><div><h2>Open now</h2><p>' +
      (openStalls.length ? 'Order now and pick up today.' : 'No stall is taking orders right now.') + '</p></div>' +
      '<span class="chip">' + icon('clock') + e(fmt('g:i A')) + '</span></div>' +
      (openStalls.length
        ? '<div class="grid grid-3">' + openStalls.map(stallCard).join('') + '</div>'
        : '<div class="empty card"><div class="empty-art tint-other">' + foodArt('Other', '') + '</div><h2>Everything is closed</h2><p>Stalls usually open from 7:00 AM. Check back later.</p></div>') +
      '</section>';
    if (d.popular.length) {
      h += '<section class="section"><div class="section-head"><div><h2>Most ordered on campus</h2><p>The dishes students order the most.</p></div></div>' +
        '<div class="dish-rail">' + d.popular.map((x, i) => dishCard(x, i + 1, isCustomer)).join('') + '</div></section>';
    }
    if (closedStalls.length) {
      h += '<section class="section"><div class="section-head"><div><h2>Closed right now</h2><p>You can look at their menus and order when they open.</p></div></div>' +
        '<div class="grid grid-3">' + closedStalls.map(stallCard).join('') + '</div></section>';
    }
    return h;
  },
};

// ================================================================ stall

const stall = {
  path: '/stall/:id',
  load: (ctx) => api('/api/pages/stall/' + encodeURIComponent(ctx.params.id)),
  title: (d) => d.stall.stall_name,
  render(d, ctx) {
    const s = d.stall;
    const sum = s.summary || emptySummary();
    const user = ctx.session.user;
    const isCustomer = roleOf(ctx) === 'customer';
    const byCat = {};
    for (const it of d.items) (byCat[it.category_name] = byCat[it.category_name] || []).push(it);
    // The stall's biggest category first.
    const cats = Object.keys(byCat).sort((a, b) => byCat[b].length - byCat[a].length || a.localeCompare(b));
    const inCart = {};
    for (const l of d.lines) inCart[l.item_id] = Number(l.quantity);
    const cartTotal = d.lines.reduce((t, l) => t + Number(l.line_total), 0);
    const cartQty = Object.values(inCart).reduce((t, q) => t + q, 0);
    const open = !!s.is_open_now;
    const pickup = s.earliest ? fmtTime(s.earliest) : null;

    let h = '<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>' + icon('right') + '<span>' + e(s.stall_name) + '</span></nav>';
    h += '<div class="stall-hero tint-' + catSlug(sum.main) + (sum.photo ? ' has-photo' : '') + '" aria-hidden="true">' +
      (sum.photo ? '<img class="cover-photo" src="' + e(sum.photo) + '" alt="">'
        : foodArt(cats[2] || sum.second, 'art a3') + foodArt(sum.second, 'art a2') + foodArt(sum.main, 'art')) + '</div>';
    h += '<div class="stall-head"><div><h1>' + e(s.stall_name) + '</h1><div class="meta">' +
      '<span>' + e(sum.cats.join(', ') || 'Menu coming soon') + '</span>' +
      (sum.min ? '<span>From ' + e(peso(sum.min)) + '</span>' : '') + '<span>' + d.items.length + ' items</span></div>' +
      '<div class="stall-facts"><span class="chip">' + icon('pin') + e(s.location) + '</span>' +
      '<span class="chip">' + icon('clock') + e(fmtHours(s.opens_at, s.closes_at)) + '</span>' +
      '<span class="chip">' + icon('wallet') + 'GCash or cash</span><span class="chip">' + icon('bag') + 'Pickup only</span></div></div>' +
      '<div class="stall-status"><span class="big-status' + (open ? '' : ' off') + '"><span class="dot"></span>' + e(openLabel(s)) + '</span>' +
      (pickup ? '<span class="small muted">Earliest pickup today: <strong>' + e(pickup) + '</strong></span>' : '') + '</div></div>';

    h += '<div class="mt">';
    if (!open) h += flashHtml('info', 'This stall is not taking orders right now. You can still look at the menu.');
    else if (!user) h += '<div class="flash flash-info" role="status">' + icon('info') + '<div><a href="/login">Log in</a> or <a href="/register">create an account</a> to order from this stall.</div></div>';
    else if (!pickup) h += flashHtml('info', 'No pickup times are left at this stall today: it is close to closing time, or every pickup time is full.');
    h += '</div>';

    if (cats.length) {
      h += '<div class="cat-tabs"><nav aria-label="Menu sections" data-spy>' +
        cats.map((c, i) => '<a href="#sec-' + catSlug(c) + '"' + (i === 0 ? ' class="active"' : '') + '>' + e(c) + '</a>').join('') + '</nav></div>';
    }

    h += '<div class="menu-layout"><div>';
    if (!cats.length) h += '<div class="empty"><div class="empty-art tint-other">' + foodArt('Other', '') + '</div><h2>No items yet</h2><p>This stall has not put anything on its menu.</p></div>';
    for (const c of cats) {
      const list = byCat[c];
      h += '<section class="menu-section" id="sec-' + catSlug(c) + '"><h2>' + e(c) + ' <span class="count">' + list.length + ' ' + plural(list.length, 'item') + '</span></h2><div class="menu-grid">';
      for (const it of list) {
        const left = Number(it.servings_left);
        const orderable = !!it.is_orderable;
        const canAdd = isCustomer && orderable && pickup && (inCart[it.item_id] || 0) < 10;
        h += '<article class="item' + (orderable ? '' : ' unavailable') + '" id="item-' + it.item_id + '">' +
          (inCart[it.item_id] ? '<span class="in-cart" title="In your cart">' + inCart[it.item_id] + '×</span>' : '') +
          '<div class="item-text"><div class="item-name">' + e(it.item_name) + '</div>' +
          '<div class="item-desc clamp-2">' + e(it.description) + '</div><div class="item-foot"><span class="price">' + peso(it.price) + '</span>' +
          (left === 0 ? '<span class="badge badge-soldout">Sold out today</span>'
            : left <= 5 ? '<span class="badge badge-low">Only ' + left + ' left</span>' : '<span class="stock">' + left + ' left today</span>') +
          '</div></div><div class="item-media tint-' + catSlug(c) + '">' + itemVisual(it.image_path, c, it.item_name) +
          (left === 0 ? '<span class="soldout-tag">Sold out</span>' : '') +
          (canAdd ? addButton(it.item_id, it.item_name)
            : !user && orderable ? '<a class="add-btn add-pos" href="/login" aria-label="Log in to add ' + e(it.item_name) + '">' + icon('plus') + '</a>' : '') +
          '</div></article>';
      }
      h += '</div></section>';
    }
    h += '</div>';

    h += '<aside class="order-panel" aria-label="Your order"><div class="order-panel-head"><h2>Your order</h2><p>From ' + e(s.stall_name) + ' · pickup only</p></div>';
    const panelEmpty = (title, text) => '<div class="order-panel-body"><div class="panel-empty"><div class="empty-art tint-' + catSlug(sum.main) + '">' + foodArt(sum.main, '') + '</div><strong>' + title + '</strong>' + text + '</div></div>';
    if (!isCustomer) {
      h += panelEmpty('Hungry?', user ? 'Only customer accounts can order.' : 'Log in to start your order.');
      if (!user) h += '<div class="order-panel-foot"><a class="btn btn-block" href="/login">Log in to order</a></div>';
    } else if (!d.lines.length) {
      h += panelEmpty('Your order is empty', 'Tap <strong class="inline">+</strong> on any dish to add it.');
    } else {
      h += '<div class="order-panel-body">' + d.lines.map(cartLine).join('') + '</div>' +
        '<div class="order-panel-foot"><div class="sum-row"><span>' + cartQty + ' ' + plural(cartQty, 'item') + '</span><span>' + peso(cartTotal) + '</span></div>' +
        '<div class="sum-row total"><span>Total</span><span>' + peso(cartTotal) + '</span></div>' +
        '<a class="btn btn-block btn-lg mt" href="/cart#stall-' + s.vendor_id + '">Go to checkout ' + icon('arrow') + '</a></div>';
    }
    h += '</aside></div>';
    if (d.lines.length) {
      h += '<a class="cart-bar" href="/cart#stall-' + s.vendor_id + '"><span class="n">' + cartQty + '</span><span>View order</span><span>' + peso(cartTotal) + '</span></a>';
    }
    return h;
  },
};

// ================================================================ checkout

const cart = {
  path: '/cart',
  roles: ['customer'],
  load: () => api('/api/pages/checkout'),
  title: () => 'Checkout',
  render(d) {
    const groups = {};
    for (const l of d.lines) (groups[l.vendor_id] = groups[l.vendor_id] || []).push(l);
    const ids = Object.keys(groups);
    const stalls = Object.fromEntries(d.stalls.map((s) => [String(s.vendor_id), s]));
    const cashOk = !!d.profile.cash_allowed;
    let h = '<div class="page-head"><h1>' + (ids.length ? 'Checkout' : 'Your cart') + '</h1>' +
      (ids.length > 1 ? '<p>You have items from ' + ids.length + ' stalls. Each stall is a separate order with its own pickup time and payment.</p>' : '') + '</div>';
    if (!ids.length) {
      return h + emptyState('Rice Meals', 'Your cart is empty', 'Find something good from the stalls on campus.', '<p><a class="btn btn-lg" href="/">Browse stalls</a></p>');
    }
    if (d.activeCount >= 3) h += flashHtml('info', 'You already have 3 active orders. You can place another one when one of them is finished.');

    for (const vid of ids) {
      const items = groups[vid];
      const s = stalls[vid];
      const sum = s.summary || emptySummary();
      const total = items.reduce((t, l) => t + Number(l.line_total), 0);
      const count = items.reduce((t, l) => t + Number(l.quantity), 0);
      const allInStock = items.every((l) => l.in_stock);
      const slots = s.is_open_now ? s.slots : [];
      const canCheckout = s.is_open_now && allInStock && slots.length && d.activeCount < 3;
      const fid = 'co' + vid;

      h += '<div class="checkout" id="stall-' + vid + '"><div>' +
        '<div class="checkout-stall"><span class="thumb tint-' + catSlug(sum.main) + '">' + foodArt(sum.main, '') + '</span><div>' +
        '<h2><a href="/stall/' + vid + '">' + e(s.stall_name) + '</a></h2>' +
        '<div class="meta"><span>' + icon('pin') + e(s.location) + '</span><span>' + e(openLabel(s)) + '</span></div></div></div>' +
        '<form id="' + fid + '" data-api="POST /api/orders" data-then="/order/{orderId}" data-confirm="Place this order for ' + e(peso(total)) + '?">' +
        hidden('vendorId', vid, 'int') + '</form>' +
        '<section class="step-card"><h3><span class="n">1</span>Your items</h3>' + items.map(cartLine).join('') +
        '<p class="small mt mb-0"><a href="/stall/' + vid + '">+ Add more from ' + e(s.stall_name) + '</a></p></section>';

      if (!s.is_open_now) {
        h += flashHtml('info', s.paused_until
          ? 'This stall is busy and takes new orders again at ' + fmtTime(s.paused_until) + '. Your cart is kept.'
          : 'This stall is closed right now, so these items cannot be ordered yet.');
      } else if (!slots.length) {
        h += flashHtml('info', 'No pickup times are left at this stall today: it is close to closing time, or every pickup time is full.');
      } else {
        h += '<section class="step-card"><h3><span class="n">2</span>Pickup time</h3>' +
          '<label class="sr-only" for="pickup' + vid + '">Pickup time today</label>' +
          '<select id="pickup' + vid + '" name="pickupTime" form="' + fid + '">' +
          slots.map((slot, i) => '<option value="' + e(slot) + '">' + (i === 0 ? 'As soon as possible · ' : 'Today · ') + e(fmtTime(slot)) + '</option>').join('') +
          '</select><p class="hint mt mb-0">Pickup is today only, at least ' + Number(s.prep_minutes) + ' minutes from now and before the stall closes at ' + e(fmtTime(s.closes_at)) + '.</p></section>' +
          '<section class="step-card"><h3><span class="n">3</span>Payment</h3><fieldset class="plain mb-0"><legend class="sr-only">Payment method</legend>' +
          '<label class="choice"><input type="radio" name="method" value="gcash" form="' + fid + '" checked><span class="choice-mark"></span><span class="choice-body">' +
          '<span class="choice-title"><span class="pay-logo gcash">' + icon('wallet') + '</span>GCash</span>' +
          '<span class="hint">Send the payment within 15 minutes. The stall starts cooking once it is confirmed.</span></span></label>' +
          '<label class="choice' + (cashOk ? '' : ' disabled') + '"><input type="radio" name="method" value="cash" form="' + fid + '"' + (cashOk ? '' : ' disabled') + '><span class="choice-mark"></span><span class="choice-body">' +
          '<span class="choice-title"><span class="pay-logo cash">' + icon('cash') + '</span>Cash at pickup</span>' +
          '<span class="hint">' + (cashOk
            ? 'Pay at the stall when you collect. Please pick up on time: unclaimed orders count against you.'
            : 'Not available: you had ' + Number(d.profile.unclaimed_cash_30d) + ' unclaimed cash orders in the last 30 days.') + '</span></span></label>' +
          '</fieldset></section>';
      }
      h += '</div><aside class="summary" aria-label="Order summary"><h3>Order summary</h3>' +
        items.map((l) => '<div class="sum-row"><span>' + Number(l.quantity) + ' × ' + e(l.item_name) + '</span><span>' + peso(l.line_total) + '</span></div>').join('') +
        '<div class="sum-row total"><span>Total</span><span>' + peso(total) + '</span></div>' +
        '<button class="btn btn-block btn-lg mt" type="submit" form="' + fid + '"' + (canCheckout ? '' : ' disabled') + '>Place order · ' + peso(total) + '</button>' +
        '<p class="fine">' + count + ' ' + plural(count, 'item') + ' · pickup at ' + e(s.location) + ' · same-day only</p></aside></div>';
    }
    return h;
  },
};

// ================================================================ order tracking

const order = {
  path: '/order/:id',
  roles: ['customer', 'vendor', 'admin'],
  load: (ctx) => api('/api/pages/order/' + encodeURIComponent(ctx.params.id)),
  title: (d) => 'Order #' + d.order.order_id,
  poll: (ctx) => ({ url: '/api/status?order=' + encodeURIComponent(ctx.params.id), every: 10 }),
  handlers: {
    // GCash details: keep only the digits, like the old site did.
    gcash: async (v, form, ctx) => {
      const body = { refNo: String(v.refNo || '').replace(/\D/g, ''), payerMobile: String(v.payerMobile || '').replace(/\D/g, ''), receipt: v.receipt || null };
      return api('/api/orders/' + ctx.params.id + '/gcash', { method: 'POST', body });
    },
  },
  render(d, ctx) {
    const o = d.order;
    const id = o.order_id;
    const head = d.lines[0];
    const isOwner = d.isOwner;
    const status = o.order_status;
    const reached = orderStepIndex(status);
    const deadline = parse(o.created_at) + 15 * 60e3;
    const awaitingGcash = o.method === 'gcash' && o.payment_status === 'Pending' && status === 'Pending';
    const windowClosed = awaitingGcash && !o.gcash_ref_no && now() >= deadline;
    let [headline, lead] = orderHeadline(o);
    if (status === 'Cancelled') {
      lead = 'Cancelled by the ' + o.cancelled_by + (o.cancel_reason ? ': ' + o.cancel_reason : '') + '.' +
        (o.payment_status === 'Refunded' ? ' Your GCash payment will be refunded by the stall.' : '');
    } else if (status === 'Unclaimed' && o.method === 'cash') {
      lead += ' Three unclaimed cash orders within 30 days suspend cash ordering.';
    } else if (windowClosed) {
      [headline, lead] = ['Payment window closed', 'The 15 minutes to pay have passed, so this order is being cancelled automatically. Please do not send money for it.'];
    }
    const heroClass = status === 'Ready' ? ' is-ready' : (['Cancelled', 'Unclaimed'].includes(status) || windowClosed) ? ' is-bad' : status === 'Completed' ? ' is-done' : '';
    const location = d.stall ? d.stall.location : '';

    let h = '<nav class="crumbs" aria-label="Breadcrumb">' +
      (isOwner ? '<a href="/orders">My orders</a>' : '<a href="' + homeFor(roleOf(ctx)) + '">Back to queue</a>') +
      icon('right') + '<span>Order #' + id + '</span></nav><div class="track"><div>';

    h += '<section class="track-hero' + heroClass + '"><div class="status-eyebrow">' + e(o.stall_name) + ' · ' + statusBadge(status) + '</div>' +
      '<h1>' + e(headline) + '</h1>' + (lead ? '<p class="lead">' + e(lead) + '</p>' : '');
    if (reached >= 0) {
      h += '<div class="tracker" aria-label="Order progress">' + ORDER_STEPS.map(([, label, ic], i) =>
        '<div class="tracker-step' + (i <= reached ? ' done' : '') + (i === reached && status !== 'Completed' ? ' current' : '') + '"' + (i === reached ? ' aria-current="step"' : '') + '>' +
        '<span class="bubble">' + icon(ic) + '</span>' + e(label) + '</div>').join('') + '</div>';
    }
    if (['Pending', 'Preparing', 'Ready'].includes(status)) {
      h += '<div class="pickup-code"><div><div class="label">Your order number</div><div class="code">#' + id + '</div>' +
        '<div class="small muted mt">' + (o.method === 'cash' ? 'Show this and pay ' + e(peso(o.total_amount)) + ' in cash at pickup.' : 'Show this at the counter.') + '</div></div>' +
        '<div class="where"><div class="label">Pickup</div><strong>' + e(fmtDatetime(o.pickup_time)) + '</strong>' + e(location) + '</div></div>';
    }
    h += '</section>';

    if (isOwner && awaitingGcash && !o.gcash_ref_no && !windowClosed) {
      const qr = gcashQrUrl(o.vendor_id, o.stall_gcash_qr_at);
      h += '<section class="paybox" aria-label="Pay with GCash"><div class="paybox-head"><h2><span class="pay-logo">' + icon('wallet') + '</span>Pay with GCash</h2>' +
        '<span class="timer">' + icon('clock', 'icon-sm') + 'Time left <span class="countdown" data-deadline="' + deadline + '"></span></span></div><div class="paybox-body">';
      if (ctx.session.demo) {
        h += '<div class="demo-pay"><p><strong>Demo:</strong> don\'t send real money. The QR code is a sample that pays no one. Fill in made-up details, then log in as the stall owner to confirm the payment.</p>' +
          '<button class="btn btn-secondary btn-small" type="button" data-demo-fill>' + icon('check', 'icon-sm') + 'Fill in sample details</button></div>';
      }
      if (qr) {
        h += '<div class="pay-qr"><img src="' + e(qr) + '" alt="GCash QR code of ' + e(o.stall_name) + '"><div class="pay-qr-text"><h3>Scan to pay</h3>' +
          '<p>In GCash, tap <strong>Pay QR</strong>, scan this code and send exactly <strong>' + peso(o.total_amount) + '</strong>.</p>' +
          '<p class="small muted">Paying on this phone? Download the QR code, then in GCash tap <strong>Pay QR</strong>, <strong>Upload QR</strong> and choose the saved image.</p>' +
          '<a class="btn btn-secondary btn-small" href="' + e(gcashQrUrl(o.vendor_id, o.stall_gcash_qr_at, true)) + '" download>' + icon('download', 'icon-sm') + 'Download QR code</a></div></div>';
      }
      h += '<div class="pay-steps"><div class="pay-step"><div class="n">Step 1 · Send</div><strong>' + peso(o.total_amount) + '</strong><span>exact amount</span></div>' +
        '<div class="pay-step"><div class="n">Step 2 · ' + (qr ? 'Scan or send to' : 'To') + '</div><strong>' + e(o.stall_gcash_number) + '</strong><span>' + e(o.stall_gcash_name) + '</span></div>' +
        '<div class="pay-step"><div class="n">Step 3 · Enter</div><strong>Reference no.</strong><span>from your GCash receipt</span></div></div>' +
        '<form data-handler="gcash" data-keep novalidate><div class="field-row">' +
        '<div class="field"><label for="ref_no">GCash reference no. <span class="hint">13 digits</span></label>' +
        '<input type="text" id="ref_no" name="refNo" inputmode="numeric" maxlength="16" placeholder="1234567890123" required></div>' +
        '<div class="field"><label for="payer_mobile">Your GCash number</label>' +
        '<input type="tel" id="payer_mobile" name="payerMobile" inputmode="numeric" maxlength="11" placeholder="09xxxxxxxxx" required></div></div>' +
        (ctx.session.demo ? '' : '<div class="field"><label for="receipt">Receipt screenshot <span class="hint">optional · JPG, PNG or WebP up to 3 MB</span></label>' +
          '<input type="file" id="receipt" name="receipt" accept="image/jpeg,image/png,image/webp"></div>') +
        '<button class="btn btn-blue btn-lg btn-block" type="submit">' + icon('check') + 'I have paid · send details</button>' +
        '<p class="fine">Unpaid orders are cancelled automatically after 15 minutes.</p></form></div></section>';
    } else if (isOwner && awaitingGcash && o.gcash_ref_no) {
      h += '<div class="mt">' + flashHtml('info', 'Payment details sent (ref. ' + o.gcash_ref_no + '). Waiting for the stall to confirm. This page updates by itself.') + '</div>';
    }

    if (isOwner && status === 'Pending') {
      h += '<section class="card mt"><h3>Need to cancel?</h3><p class="muted small">You can cancel while the order is still Pending. Once the stall starts preparing, it can no longer be cancelled.' +
        (o.payment_status === 'Paid' ? ' Your GCash payment will be refunded.' : '') + '</p>' +
        '<form class="row" data-api="POST /api/orders/' + id + '/cancel" data-confirm="Cancel order #' + id + '?">' +
        '<label class="sr-only" for="reason">Reason</label><select id="reason" name="reason" class="w-auto">' +
        '<option>Changed my mind</option><option>Ordered the wrong item</option><option>Cannot pick up today</option></select>' +
        '<button class="btn btn-danger" type="submit">Cancel order</button></form></section>';
    }
    h += '</div>';

    h += '<aside class="summary" aria-label="Receipt"><div class="spread"><h3 class="mb-0">Receipt</h3><span class="small muted">#' + id + '</span></div><div class="receipt-lines mt">' +
      d.lines.map((l) => '<div class="line"><span class="qty">' + Number(l.quantity) + '×</span><div class="line-name">' + e(l.item_name) +
        '<span class="small">' + peso(l.unit_price) + ' each</span></div><span class="price">' + peso(l.line_total) + '</span></div>').join('') +
      '</div><div class="sum-row total"><span>Total</span><span>' + peso(head.total_amount) + '</span></div>' +
      (head.amount_tendered !== null
        ? '<div class="sum-row"><span>Cash received</span><span>' + peso(head.amount_tendered) + '</span></div><div class="sum-row"><span>Change</span><span>' + peso(head.change_given) + '</span></div>'
        : '') +
      '<hr class="sep"><dl class="kv small"><dt>Payment</dt><dd>' + paymentBadge(head.method, head.payment_status) + '</dd>' +
      (head.gcash_ref_no ? '<dt>GCash ref.</dt><dd>' + e(head.gcash_ref_no) + '</dd>' : '') +
      '<dt>Customer</dt><dd>' + e(head.customer) + (head.student_no ? '<br><span class="faint">' + e(head.student_no) + '</span>' : '') + '</dd>' +
      '<dt>Placed</dt><dd>' + e(fmt('M j, Y · g:i A', head.ordered_at)) + '</dd>' +
      '<dt>Stall</dt><dd>' + e(o.stall_name) + '<br><span class="faint">' + e(location) + '</span></dd></dl></aside></div>';
    return h;
  },
};

// ================================================================ my orders

const orders = {
  path: '/orders',
  roles: ['customer'],
  load: (ctx) => api('/api/pages/orders' + qs({ show: ctx.query.get('show') || '', page: ctx.query.get('page') || '' })),
  title: () => 'My orders',
  poll: () => ({ url: '/api/status?scope=customer', every: 15 }),
  render(d) {
    const active = d.show === 'active';
    let h = '<div class="page-head"><h1>My orders</h1></div><nav class="tabs" aria-label="Order filter">' +
      '<a href="/orders"' + (active ? ' class="active" aria-current="page"' : '') + '>Active' + (d.activeTotal ? ' (' + d.activeTotal + ')' : '') + '</a>' +
      '<a href="/orders?show=past"' + (!active ? ' class="active" aria-current="page"' : '') + '>Past orders</a></nav>';
    if (!d.orders.length) {
      return h + emptyState('Silog Meals', active ? 'No active orders' : 'No past orders yet',
        active ? 'Orders you place show up here until you pick them up.' : 'Finished and cancelled orders will be listed here.',
        '<p><a class="btn btn-lg" href="/">Order something</a></p>');
    }
    h += '<div class="order-list">' + d.orders.map((o) => {
      const c = d.mainCat[o.vendor_id] || 'Other';
      const [headline] = orderHeadline(o);
      return '<a class="order-row" href="/order/' + o.order_id + '"><span class="thumb tint-' + catSlug(c) + '">' + foodArt(c, '') + '</span><span>' +
        '<span class="title">' + e(o.stall_name) + '</span><br><span class="sub">#' + o.order_id + ' · ' + e(fmtDatetime(o.created_at)) +
        (active ? ' · pickup ' + e(fmtTime(o.pickup_time)) : '') + '</span>' +
        (active ? '<br><span class="sub strong">' + e(headline) + '</span>' : '') + '</span>' +
        '<span class="badge-col">' + statusBadge(o.order_status) + '</span>' +
        '<span class="amt">' + peso(o.total_amount) + '<br><span class="tiny faint">' + (o.method === 'gcash' ? 'GCash' : 'Cash') + '</span></span>' +
        '<span class="go">' + icon('right') + '</span></a>';
    }).join('') + '</div>';
    if (d.pages > 1) {
      const link = (p) => '/orders' + qs({ show: active ? '' : 'past', page: p });
      h += '<nav class="pager" aria-label="Pages">' +
        (d.page > 1 ? '<a class="btn btn-secondary btn-small" href="' + link(d.page - 1) + '">' + icon('left', 'icon-sm') + 'Newer</a>' : '') +
        '<span class="muted small">Page ' + d.page + ' of ' + d.pages + '</span>' +
        (d.page < d.pages ? '<a class="btn btn-secondary btn-small" href="' + link(d.page + 1) + '">Older' + icon('right', 'icon-sm') + '</a>' : '') + '</nav>';
    }
    return h;
  },
};

// ================================================================ account

const account = {
  path: '/account',
  roles: ['customer', 'vendor', 'admin'],
  load: () => api('/api/pages/account'),
  title: () => 'My account',
  render(d) {
    const p = d.profile;
    const role = p.role.charAt(0).toUpperCase() + p.role.slice(1);
    let h = '<div class="page-head row"><span class="avatar avatar-lg">' + e(initials(p.full_name)) + '</span>' +
      '<div><h1>' + e(p.full_name) + '</h1><p>' + e(role) + ' account · member since ' + e(fmt('F Y', p.created_at)) + '</p></div></div>' +
      '<div class="grid grid-2"><section class="card"><h2>Profile</h2><dl class="kv">' +
      '<dt>Name</dt><dd>' + e(p.full_name) + '</dd><dt>Email</dt><dd>' + e(p.email) + '</dd>' +
      (p.student_no ? '<dt>Student no.</dt><dd>' + e(p.student_no) + '</dd>' : '') +
      '<dt>Mobile</dt><dd>' + e(p.mobile_no || '—') + '</dd><dt>Account type</dt><dd>' + e(role) + '</dd>' +
      '<dt>Member since</dt><dd>' + e(fmt('F j, Y', p.created_at)) + '</dd></dl>';
    if (p.role === 'customer') {
      h += '<hr class="sep"><h3>Cash ordering</h3>' + (p.cash_allowed
        ? '<p class="row"><span class="badge badge-open">Allowed</span><span class="muted small">Unclaimed cash orders in the last 30 days: ' + Number(p.unclaimed_cash_30d) + ' of 3.</span></p>'
        : flashHtml('error', 'Cash ordering is suspended: you had ' + Number(p.unclaimed_cash_30d) + ' unclaimed cash orders in 30 days. You can still order with GCash. Ask the cafeteria office to lift the penalty.'));
    }
    h += '</section><section class="card"><h2>Change password</h2>';
    if (d.demo) {
      h += '<p>Password changes are turned off in this demo, so the sample accounts keep working for everyone.</p>';
    } else {
      h += '<form data-api="POST /api/account/password" data-keep novalidate>' +
        '<div class="field"><label for="current">Current password</label><input type="password" id="current" name="current" autocomplete="current-password" required></div>' +
        '<div class="field"><label for="new">New password <span class="hint">(8+ characters, a letter and a number)</span></label><input type="password" id="new" name="new" autocomplete="new-password" required minlength="8"></div>' +
        '<div class="field"><label for="confirm">Confirm new password</label><input type="password" id="confirm" name="confirm" autocomplete="new-password" required minlength="8"></div>' +
        '<button class="btn" type="submit">Change password</button></form>';
    }
    return h + '</section></div>';
  },
};

// ================================================================ help

const help = {
  path: '/help',
  title: () => 'Help & ordering rules',
  render() {
    const step = (cls, ic, title, text) => '<div class="card"><span class="pay-logo ' + cls + '">' + icon(ic) + '</span><h3 class="mt">' + title + '</h3><p class="muted small mb-0">' + text + '</p></div>';
    return '<div class="medium"><div class="page-head"><h1>How ordering works</h1><p>Everything you need to know about ordering ahead from the stalls on campus.</p></div>' +
      '<div class="grid grid-3 mb-0">' +
      step('gcash', 'search', '1. Choose your food', 'Open a stall that is taking orders and tap + on the dishes you want.') +
      step('cash', 'clock', '2. Pick a pickup time', 'Any time today, at least 10 minutes from now and before the stall closes.') +
      step('gcash', 'bag', '3. Pay &amp; pick up', 'Show your order number at the stall when the order says Ready.') + '</div>' +
      '<section class="section" id="payment"><h2>Paying with GCash</h2><p>After you place a GCash order, send the exact amount to the stall\'s GCash number shown on your order page, then enter the 13-digit reference number from your GCash receipt. You can also attach a screenshot.</p>' +
      '<p>You have <strong>15 minutes</strong> to send your payment details. Orders that are not paid in time are cancelled automatically and the food goes back on the menu. The stall starts cooking only after it confirms your payment.</p></section>' +
      '<section class="section" id="cash"><h2>Paying in cash</h2><p>Choose “Cash at pickup” and pay at the stall when you collect your order. The stall enters the amount you hand over and gives you your change.</p></section>' +
      '<section class="section" id="cancel"><h2>Cancelling an order</h2><p>You can cancel an order yourself while it is still <strong>Pending</strong>. Once the stall starts preparing it, it can no longer be cancelled. If you already paid by GCash, the stall refunds you.</p></section>' +
      '<section class="section" id="unclaimed"><h2>Unclaimed orders</h2><p>If you do not pick up an order, the stall can mark it <strong>Unclaimed</strong>. Three unclaimed <em>cash</em> orders within 30 days turn off cash ordering for your account. You can still order with GCash, and the cafeteria office can lift the restriction.</p></section>' +
      '<section class="section" id="limits"><h2>Limits</h2><ul class="muted"><li>Up to 10 of the same item per order.</li><li>Up to 3 active orders at a time.</li><li>Same-day pickup only. Each stall\'s servings reset every morning.</li></ul></section>' +
      '<section class="section" id="partners"><div class="card"><h2>Run a stall on campus?</h2><p class="muted">Stall partners get a live order queue, menu and servings controls, and daily sales reports. Vendor accounts are created by the cafeteria office.</p>' +
      '<a class="btn" href="/login">' + icon('store') + 'Vendor log in</a></div></section></div>';
  },
};

// ================================================================ log in / sign up

const login = {
  path: '/login',
  shell: 'auth',
  guestOnly: true,
  auth: { heading: 'Welcome back', sub: 'Log in to order ahead and track your food.' },
  title: () => 'Log in',
  load: () => api('/api/auth/demo-accounts').catch(() => null),
  handlers: {
    login: async (v) => {
      if (!v.email || !v.password) throw new Error('Enter your email and password.');
      const user = await api('/api/auth/login', { method: 'POST', body: { email: v.email, password: v.password } });
      let next = sessionStorage.getItem('cf_after_login');
      sessionStorage.removeItem('cf_after_login');
      if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/login')) next = homeFor(user.role);
      return { message: 'Welcome, ' + user.fullName + '!', nav: next };
    },
  },
  render(demo) {
    let h = '<form data-handler="login" data-keep novalidate>' +
      '<div class="field"><label for="email">Email</label><div class="input-icon">' + icon('user') +
      '<input type="email" id="email" name="email" autocomplete="username" placeholder="you@email.com" required autofocus></div></div>' +
      '<div class="field"><label for="password">Password</label><div class="input-icon">' + icon('key') +
      '<input type="password" id="password" name="password" autocomplete="current-password" placeholder="Your password" required></div></div>' +
      '<button class="btn btn-block btn-lg" type="submit">Log in</button></form>';
    if (demo && demo.accounts) {
      const groups = { customer: 'Customers', vendor: 'Stall owners', admin: 'Admin' };
      h += '<div class="demo-logins"><h2>Try a sample account</h2><p>All use the password <code>' + e(demo.password) + '</code>. Tap one to fill in the form.</p>' +
        '<div class="demo-filter"><label class="sr-only" for="demo-search">Search sample accounts</label>' +
        '<input type="search" id="demo-search" placeholder="Search by name or stall" autocomplete="off" data-demo-search>' +
        '<div class="demo-tabs" role="group" aria-label="Show accounts"><button type="button" data-demo-role="" aria-pressed="true">All</button>' +
        Object.entries(groups).map(([g, t]) => '<button type="button" data-demo-role="' + g + '" aria-pressed="false">' + t + '</button>').join('') + '</div></div>' +
        '<ul class="demo-list" data-demo-list>' + demo.accounts.map((a) =>
          '<li data-role="' + e(a.role) + '" data-text="' + e((a.name + ' ' + a.label + ' ' + a.email).toLowerCase()) + '"><button type="button" class="demo-fill" data-email="' + e(a.email) + '" data-password="' + e(demo.password) + '">' +
          '<strong>' + e(a.name) + '</strong><span>' + e(a.role === 'vendor' ? 'Stall owner · ' + a.label : a.label) + '</span></button></li>').join('') + '</ul>' +
        '<p class="demo-none" data-demo-none hidden>No sample account matches.</p></div>';
    }
    return h + '<p class="auth-alt">New here? <a href="/register"><strong>Create an account</strong></a></p>' +
      '<div class="demo-note">' + icon('store', 'icon-sm inline') + ' <strong>Stall owners and cafeteria staff</strong> log in here too. Vendor accounts are created by the cafeteria office.</div>';
  },
};

const register = {
  path: '/register',
  shell: 'auth',
  guestOnly: true,
  auth: { heading: 'Create your account', sub: 'For students and staff. It takes a minute.' },
  title: () => 'Sign up',
  handlers: {
    register: async (v) => {
      const f = {
        fullName: (v.fullName || '').trim(), email: (v.email || '').trim(),
        studentNo: (v.studentNo || '').trim(), mobileNo: (v.mobileNo || '').trim(), password: v.password || '',
      };
      // Friendly checks first; the API and the database check the same rules again.
      if (!f.fullName) throw new Error('Enter your full name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) throw new Error('Enter a valid email address.');
      if (f.mobileNo && !/^09\d{9}$/.test(f.mobileNo)) throw new Error('Mobile number must be 11 digits and start with 09.');
      if (f.studentNo && !/^[0-9A-Za-z-]{4,20}$/.test(f.studentNo)) throw new Error('Student number may only contain letters, digits and dashes.');
      if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) throw new Error('Password must be at least 8 characters with at least one letter and one number.');
      if (f.password !== v.confirm) throw new Error('The two passwords do not match.');
      await api('/api/auth/register', { method: 'POST', body: { ...f, studentNo: f.studentNo || null, mobileNo: f.mobileNo || null } });
      await api('/api/auth/login', { method: 'POST', body: { email: f.email, password: f.password } });
      return { message: 'Account created. Welcome, ' + f.fullName + '!', nav: '/' };
    },
  },
  render() {
    return '<form data-handler="register" data-keep novalidate>' +
      '<div class="field"><label for="full_name">Full name</label><input type="text" id="full_name" name="fullName" autocomplete="name" required maxlength="100"></div>' +
      '<div class="field"><label for="email">Email</label><input type="email" id="email" name="email" autocomplete="email" required maxlength="100"></div>' +
      '<div class="field-row"><div class="field"><label for="student_no">Student number <span class="hint">(optional for staff)</span></label>' +
      '<input type="text" id="student_no" name="studentNo" placeholder="e.g. 2024-00001" maxlength="20"></div>' +
      '<div class="field"><label for="mobile_no">Mobile number <span class="hint">(optional)</span></label>' +
      '<input type="tel" id="mobile_no" name="mobileNo" placeholder="09xxxxxxxxx" inputmode="numeric" maxlength="11" autocomplete="tel"></div></div>' +
      '<div class="field"><label for="password">Password <span class="hint">(8+ characters, a letter and a number)</span></label>' +
      '<input type="password" id="password" name="password" autocomplete="new-password" required minlength="8"></div>' +
      '<div class="field"><label for="confirm">Confirm password</label><input type="password" id="confirm" name="confirm" autocomplete="new-password" required minlength="8"></div>' +
      '<button class="btn btn-block btn-lg" type="submit">Create account</button><p class="fine">Pickup only. GCash or cash. Same-day orders.</p></form>' +
      '<p class="auth-alt">Already have an account? <a href="/login"><strong>Log in</strong></a></p>';
  },
};

export default [home, stall, cart, order, orders, account, help, login, register];
