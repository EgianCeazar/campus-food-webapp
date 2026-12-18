// Stall owner pages: order queue, order history, menu & servings, sales and settings.
import { e, peso, plural, api, qs, fmt, fmtTime, fmtHours, parse } from '../core.js';
import {
  icon, foodArt, catSlug, itemVisual, itemImage, flashHtml, statusBadge, paymentBadge, gcashQrUrl,
  hidden, barRows, hourLabel, queueColumns,
} from '../ui.js';

const VENDOR = ['vendor'];
const stat = (cls, ic, label, value, sub = '') =>
  '<div class="stat' + (cls ? ' ' + cls : '') + '"><div class="stat-label">' + icon(ic) + label + '</div><div class="stat-value">' + value + '</div>' +
  (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>';
const csvLink = (href, label = 'CSV') => '<a class="btn btn-secondary btn-small" href="' + e(href) + '" download>' + icon('download', 'icon-sm') + e(label) + '</a>';

// ================================================================ order queue

const queue = {
  path: '/vendor',
  roles: VENDOR,
  live: 'live-queue',
  load: () => api('/api/vendor/queue'),
  title: () => 'Order queue',
  poll: () => ({ url: '/api/status?scope=vendor', every: 8 }),
  render(d) {
    const s = d.stall;
    const cols = { Pending: 0, Preparing: 0, Ready: 0 };
    for (const o of d.queue) cols[o.order_status]++;
    const paused = !!s.paused_until;
    const [stateCls, stateText, stateSub] =
      !s.is_open ? ['off', 'Closed', 'Customers cannot order. Open the stall when you are ready.']
        : paused ? ['busy', 'Busy · new orders resume ' + fmtTime(s.paused_until), 'Orders already placed stay in your queue.']
          : !s.is_open_now ? ['off', 'Outside opening hours', 'Ordering starts again at ' + fmtTime(s.opens_at) + '.']
            : ['', 'Taking orders', 'Customers can order now.'];
    const today = d.today || {};

    let h = '<div class="page-head"><div><h1>Order queue</h1><p>' + e(fmt('l, F j')) + ' · ' + e(fmtHours(s.opens_at, s.closes_at)) + ' · updates by itself</p></div>' +
      '<div class="page-actions"><button type="button" class="btn btn-secondary btn-small alerts-toggle" data-alerts-toggle aria-pressed="false" hidden>' + icon('bell', 'icon-sm') + '<span>Sound alerts</span></button></div></div>';

    h += '<section class="card status-bar" aria-label="Stall status"><div><div class="big-status' + (stateCls ? ' ' + stateCls : '') + '"><span class="dot"></span>' + e(stateText) + '</div>' +
      '<div class="status-sub">' + e(stateSub) + '</div></div><div class="page-actions">';
    if (s.is_open && paused) {
      h += '<form data-api="POST /api/vendor/stall/pause">' + hidden('minutes', 0, 'int') + '<button class="btn btn-green btn-small" type="submit">' + icon('bolt', 'icon-sm') + 'Take orders now</button></form>';
    } else if (s.is_open) {
      h += '<details class="dropdown"><summary class="btn btn-secondary btn-small">' + icon('clock', 'icon-sm') + 'Pause new orders' + icon('down', 'icon-sm') + '</summary>' +
        '<form class="dropdown-pop" data-api="POST /api/vendor/stall/pause"><div class="pop-note">Stop new orders for a while, then take them again by itself.</div>' +
        [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([m, t]) => '<button type="submit" name="minutes" value="' + m + '" data-type="int">For ' + t + '</button>').join('') +
        '</form></details>';
    }
    h += '<form data-api="POST /api/vendor/stall/open"' + (s.is_open ? ' data-confirm="Close the stall? Customers will not be able to order until you open it again."' : '') + '>' +
      hidden('open', s.is_open ? 'false' : 'true', 'bool') +
      (s.is_open
        ? '<button class="btn btn-danger btn-small" type="submit">' + icon('power', 'icon-sm') + 'Close stall</button>'
        : '<button class="btn btn-green btn-small" type="submit">' + icon('power', 'icon-sm') + 'Open stall</button>') +
      '</form></div></section>';

    h += '<div id="live-queue" data-live><div class="grid grid-stats">' +
      stat('s-amber', 'receipt', 'New &amp; waiting', cols.Pending) +
      stat('s-blue', 'chef', 'Preparing', cols.Preparing) +
      stat('s-green', 'bell', 'Ready for pickup', cols.Ready) +
      stat('s-brand', 'chart', 'Sales today', peso(today.total_sales || 0), Number(today.completed_orders || 0) + ' picked up') +
      '</div><div class="queue mt">' +
      queueColumns(d.queue, { Pending: 'New & awaiting payment', Preparing: 'Preparing', Ready: 'Ready for pickup' }) +
      '</div></div>';
    return h;
  },
};

// ================================================================ order history

const HISTORY_STATUSES = { all: 'All', Completed: 'Picked up', Cancelled: 'Cancelled', Unclaimed: 'Not picked up', active: 'In the queue' };

const history = {
  path: '/vendor/history',
  roles: VENDOR,
  load: (ctx) => api('/api/vendor/history' + qs(Object.fromEntries(['status', 'from', 'to', 'q', 'page'].map((k) => [k, ctx.query.get(k) || ''])))),
  title: () => 'Order history',
  render(d) {
    const filters = { status: d.status, from: d.from, to: d.to, q: d.q };
    const link = (over) => '/vendor/history' + qs({ ...filters, ...over });
    const csv = '/api/vendor/history' + qs({ ...filters, export: 'csv' });
    const ended = (o) => {
      switch (o.order_status) {
        case 'Completed': return 'Picked up ' + fmtTime(o.last_change_at);
        case 'Cancelled': return 'Cancelled by ' + (o.cancelled_by === 'system' ? 'the system (GCash not paid in time)' : o.cancelled_by) +
          (o.cancel_reason && o.cancelled_by !== 'system' ? ': ' + o.cancel_reason : '');
        case 'Unclaimed': return 'Not picked up';
        default: return 'In the queue';
      }
    };
    const sm = d.summary;
    const max = fmt('Y-m-d');
    let h = '<div class="page-head"><div><h1>Order history</h1><p>Every order your stall received, including finished and cancelled ones.</p></div>' +
      '<div class="page-actions">' + csvLink(csv, 'Download CSV') + '</div></div>' +
      '<nav class="tabs" aria-label="Order status">' + Object.entries(HISTORY_STATUSES).map(([k, label]) =>
        '<a href="' + e(link({ status: k, page: '' })) + '"' + (d.status === k ? ' class="active" aria-current="page"' : '') + '>' + e(label) + '</a>').join('') + '</nav>' +
      '<form class="card filter-bar" data-get="/vendor/history">' + '<input type="hidden" name="status" value="' + e(d.status) + '">' +
      '<div class="field"><label for="from">From</label><input id="from" name="from" type="date" value="' + e(d.from) + '" max="' + max + '"></div>' +
      '<div class="field"><label for="to">To</label><input id="to" name="to" type="date" value="' + e(d.to) + '" max="' + max + '"></div>' +
      '<div class="field grow"><label for="q">Order number or customer</label><input id="q" name="q" type="search" value="' + e(d.q) + '" placeholder="e.g. 4021 or Ana"></div>' +
      '<div class="field span-2"><button class="btn" type="submit">' + icon('search', 'icon-sm') + 'Apply</button></div></form>' +
      '<div class="grid grid-stats">' +
      stat('', 'receipt', 'Orders', Number(sm.n)) +
      stat('s-green', 'check', 'Picked up', Number(sm.done), peso(sm.sales)) +
      stat('s-amber', 'x', 'Cancelled', Number(sm.cancelled)) +
      stat('s-brand', 'alert', 'Not picked up', Number(sm.unclaimed)) + '</div>';
    h += '<div class="table-wrap table-stack mt"><table><thead><tr><th>Order</th><th>Placed</th><th>Customer</th><th>Items</th><th class="num">Total</th><th>Payment</th><th>Outcome</th></tr></thead><tbody>' +
      d.rows.map((o) => '<tr><td class="ts-main"><a href="/order/' + o.order_id + '">#' + o.order_id + '</a> <span class="small muted hide-desktop">· ' + e(o.customer) + '</span></td>' +
        '<td class="nowrap ts-full small muted-m">' + e(fmt('M j', o.created_at)) + ' · ' + e(fmtTime(o.created_at)) + '</td>' +
        '<td class="hide-sm">' + e(o.customer) + '</td><td class="small ts-full">' + e(o.items) + '</td>' +
        '<td class="num ts-end"><strong>' + peso(o.total_amount) + '</strong></td>' +
        '<td class="nowrap ts-pay">' + paymentBadge(o.method, o.payment_status) + (o.gcash_ref_no ? '<div class="small muted">ref ' + e(o.gcash_ref_no) + '</div>' : '') + '</td>' +
        '<td class="ts-pay">' + statusBadge(o.order_status) + ' <span class="small muted">' + e(ended(o)) + '</span></td></tr>').join('') +
      (d.rows.length ? '' : '<tr><td colspan="7" class="muted">No orders match these filters.</td></tr>') + '</tbody></table></div>';
    if (d.pages > 1) {
      h += '<nav class="row mt" aria-label="Pages">' +
        (d.page > 1 ? '<a class="btn btn-secondary btn-small" href="' + e(link({ page: d.page - 1 })) + '">' + icon('left', 'icon-sm') + 'Newer</a>' : '') +
        '<span class="small muted">Page ' + d.page + ' of ' + d.pages + '</span>' +
        (d.page < d.pages ? '<a class="btn btn-secondary btn-small" href="' + e(link({ page: d.page + 1 })) + '">Older' + icon('right', 'icon-sm') + '</a>' : '') + '</nav>';
    }
    return h;
  },
};

// ================================================================ sales

const PRESETS = { today: 'Today', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };

const sales = {
  path: '/vendor/sales',
  roles: VENDOR,
  load: (ctx) => api('/api/vendor/sales' + qs({ range: ctx.query.get('range') || '', from: ctx.query.get('from') || '', to: ctx.query.get('to') || '' })),
  title: () => 'Sales',
  render(d) {
    const here = d.range === 'custom' ? { from: d.from, to: d.to } : { range: d.range };
    const csv = (kind) => '/api/vendor/sales' + qs({ ...here, export: kind });
    const sum = (k) => d.daily.reduce((t, r) => t + Number(r[k] || 0), 0);
    const orders = sum('completed_orders');
    const total = sum('total_sales');
    const gcash = sum('gcash_sales');
    const days = Math.round((parse(d.to) - parse(d.from)) / 86400e3) + 1;
    const ns = d.noshow || {};
    const label = d.range === 'custom'
      ? fmt('M j', d.from) + (d.from === d.to ? '' : ' – ' + fmt('M j', d.to))
      : PRESETS[d.range];
    const max = fmt('Y-m-d');

    return '<div class="page-head"><div><h1>Sales</h1><p>' + e(d.stall.stall_name) + ' · ' + e(label) + ' · picked-up, paid orders only</p></div></div>' +
      '<nav class="tabs" aria-label="Date range">' + Object.entries(PRESETS).map(([k, name]) =>
        '<a href="/vendor/sales?range=' + k + '"' + (d.range === k ? ' class="active" aria-current="page"' : '') + '>' + e(name) + '</a>').join('') +
      '<a href="#range-from"' + (d.range === 'custom' ? ' class="active" aria-current="page"' : '') + '>Custom</a></nav>' +
      '<form class="card filter-bar" data-get="/vendor/sales">' +
      '<div class="field"><label for="range-from">From</label><input id="range-from" name="from" type="date" value="' + e(d.from) + '" max="' + max + '"></div>' +
      '<div class="field"><label for="to">To</label><input id="to" name="to" type="date" value="' + e(d.to) + '" max="' + max + '"></div>' +
      '<div class="field span-2"><button class="btn" type="submit">' + icon('calendar', 'icon-sm') + 'Apply</button></div></form>' +
      '<div class="grid grid-stats">' +
      stat('s-brand', 'chart', 'Sales', peso(total), peso(days ? total / days : 0) + ' a day on average') +
      stat('s-blue', 'receipt', 'Orders picked up', orders, peso(orders ? total / orders : 0) + ' per order on average') +
      stat('s-green', 'wallet', 'GCash / cash', (total > 0 ? Math.round((100 * gcash) / total) : 0) + '%', 'GCash ' + peso(gcash) + ' · cash ' + peso(total - gcash)) +
      stat('s-amber', 'alert', 'No-show rate', e(ns.no_show_rate_pct != null ? Number(ns.no_show_rate_pct).toFixed(2) : '0.00') + '%',
        Number(ns.unclaimed_orders || 0) + ' not picked up · ' + peso(ns.unpaid_food_value || 0) + ' uncollected cash (all time)') + '</div>' +
      '<div class="grid grid-2 mt"><section class="card"><div class="card-head"><h2>Best sellers</h2>' + csvLink(csv('items')) + '</div>' +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Item</th><th class="num">Sold</th><th class="num">Revenue</th></tr></thead><tbody>' +
      d.items.map((b, i) => '<tr><td>' + (i + 1) + '</td><td>' + e(b.item_name) + ' <span class="small muted">· ' + e(b.category_name) + '</span></td><td class="num">' + Number(b.servings_sold) + '</td><td class="num">' + peso(b.revenue) + '</td></tr>').join('') +
      (d.items.length ? '' : '<tr><td colspan="4" class="muted">Nothing sold in this period.</td></tr>') + '</tbody></table></div></section>' +
      '<section class="card"><div class="card-head"><h2>Busiest hours</h2></div><p class="small muted">Picked-up orders by the hour they were placed.</p>' +
      (d.hours.length ? barRows(d.hours, 'hour_of_day', 'orders', hourLabel, (v) => v + ' ' + plural(Number(v), 'order')) : '<p class="muted">No orders in this period.</p>') +
      '</section></div>' +
      '<section class="card mt"><div class="card-head"><h2>Daily sales</h2>' + csvLink(csv('daily')) + '</div><div class="table-wrap table-stack"><table>' +
      '<thead><tr><th>Date</th><th class="num">Orders</th><th class="num">GCash</th><th class="num">Cash</th><th class="num">Total</th></tr></thead><tbody>' +
      d.daily.map((r) => '<tr><td class="nowrap ts-main">' + e(fmt('D, M j', r.sales_date)) + '</td><td class="num ts-meta" data-label="Orders">' + Number(r.completed_orders) + '</td>' +
        '<td class="num ts-meta" data-label="GCash">' + peso(r.gcash_sales) + '</td><td class="num ts-meta" data-label="Cash">' + peso(r.cash_sales) + '</td>' +
        '<td class="num ts-end"><strong>' + peso(r.total_sales) + '</strong></td></tr>').join('') +
      (d.daily.length ? '' : '<tr><td colspan="5" class="muted">No sales in this period.</td></tr>') + '</tbody></table></div></section>';
  },
};

// ================================================================ menu & servings

const menu = {
  path: '/vendor/menu',
  roles: VENDOR,
  load: () => api('/api/vendor/menu-page'),
  title: () => 'Menu & servings',
  handlers: {
    // Add and edit go through the menu API (EF Core); the old site's messages are kept.
    save: async (v, form, ctx) => {
      const editing = ctx.query.get('edit');
      const price = Number(v.price);
      if (!(price > 0 && price <= 9999)) throw new Error('Enter a price between 1 and 9,999 pesos.');
      const body = {
        itemName: (v.itemName || '').trim(), description: v.description || null, categoryId: Number(v.categoryId) || 0,
        price, dailyServings: Number(v.dailyServings) || 0,
      };
      if (editing) {
        const cur = menu.current.find((i) => String(i.item_id) === editing);
        await api('/api/vendor/menu/' + editing, { method: 'PUT', body: { ...body, stockQty: Number(cur.stock_qty), isAvailable: !!cur.is_available } });
        return { message: 'Saved ' + body.itemName + '.', nav: '/vendor/menu' };
      }
      const dto = await api('/api/vendor/menu', { method: 'POST', body: { ...body, stockQty: body.dailyServings, isAvailable: true } });
      return { message: body.itemName + ' is on your menu. Give it a photo so customers can see it.', nav: '/vendor/menu?edit=' + dto.itemId + '#editor' };
    },
    remove: async (v, form, ctx) => {
      const id = ctx.query.get('edit');
      const cur = menu.current.find((i) => String(i.item_id) === id);
      await api('/api/vendor/menu/' + id, { method: 'DELETE' });
      return { message: (cur ? cur.item_name : 'Item') + ' was removed from your menu. Past orders still show it.', nav: '/vendor/menu' };
    },
    photo: async (v, form, ctx) => {
      if (!v.data) throw new Error('Choose a photo to upload.');
      return api('/api/vendor/menu/' + ctx.query.get('edit') + '/photo', { method: 'PUT', body: { data: v.data } });
    },
  },
  current: [],
  render(d, ctx) {
    menu.current = d.items;
    const editId = ctx.query.get('edit');
    const adding = !!ctx.query.get('add');
    const it = editId ? d.items.find((i) => String(i.item_id) === editId) : null;
    const shown = d.items.filter((i) => i.is_available).length;
    const soldOut = d.items.filter((i) => i.is_available && Number(i.stock_qty) === 0).length;

    let h = '<div class="page-head"><div><h1>Menu &amp; servings</h1><p>' + d.items.length + ' items · ' + shown + ' on the menu' + (soldOut ? ' · ' + soldOut + ' sold out' : '') +
      '. Servings go back to each item\'s daily amount at 5:00 AM.</p></div>' +
      (!it && !adding ? '<div class="page-actions"><a class="btn" href="/vendor/menu?add=1#editor">' + icon('plus', 'icon-sm') + 'Add an item</a></div>' : '') + '</div>';

    if (it || adding) {
      const iid = it ? it.item_id : 0;
      const cat = it ? it.category_name : 'Other';
      h += '<section class="card editor mb" id="editor" aria-label="' + (it ? 'Edit ' + e(it.item_name) : 'Add an item') + '"><div class="editor-pic"><h2>' + (it ? 'Photo' : 'New item') + '</h2>';
      if (it) {
        h += '<div class="preview tint-' + catSlug(cat) + '">' + itemVisual(it.image_path, cat, it.item_name) + '</div>';
        h += !d.demo
          ? '<form data-handler="photo" data-keep><label class="label" for="photo">Upload your own photo <span class="hint">JPG, PNG or WebP · up to 2 MB</span></label>' +
            '<input type="file" id="photo" name="data" accept="image/jpeg,image/png,image/webp" required>' +
            '<button class="btn btn-secondary btn-small mt-xs" type="submit">' + icon('image', 'icon-sm') + 'Upload photo</button></form>'
          : '<p class="hint">Uploading your own photo is turned off in this public demo. Pick one of the pictures below.</p>';
        if (it.has_own_photo) {
          h += '<form data-api="DELETE /api/vendor/menu/' + iid + '/photo" data-confirm="Remove your photo of ' + e(it.item_name) + '?">' +
            '<button class="btn btn-ghost btn-small" type="submit">' + icon('x', 'icon-sm') + 'Remove my photo</button></form>';
        }
        h += '<details class="pic-more mt"' + (d.demo ? ' open' : '') + '><summary>Or pick a picture from the library</summary>' +
          '<form data-api="PUT /api/vendor/menu/' + iid + '/picture"><div class="pic-grid" role="radiogroup" aria-label="Pictures">' +
          d.library.map((p) => '<label class="pic" title="' + e(p.label) + '"><input type="radio" name="imagePath" value="' + e(p.path) + '"' +
            (!it.has_own_photo && it.image_path === p.url ? ' checked' : '') + '><img src="' + e(p.url) + '" alt="' + e(p.label) + '" loading="lazy"></label>').join('') +
          '<label class="pic tint-' + catSlug(cat) + '" title="Category drawing (no photo)"><input type="radio" name="imagePath" value=""' +
          (!it.has_own_photo && !it.image_path ? ' checked' : '') + '>' + foodArt(cat) + '</label></div>' +
          '<button class="btn btn-secondary btn-small" type="submit">Use this picture</button></form></details>';
      } else {
        h += '<p class="muted small">Fill in the details first. After you add the item you can upload a photo or pick one from the library.</p>';
      }
      h += '</div><div><h2>' + (it ? 'Edit ' + e(it.item_name) : 'Add an item') + '</h2><form data-handler="save" data-keep>' +
        '<div class="field-row"><div class="field"><label for="name">Name</label><input id="name" name="itemName" type="text" maxlength="80" required value="' + e(it ? it.item_name : '') + '" placeholder="e.g. Tapsilog"></div>' +
        '<div class="field"><label for="cat">Category</label><select id="cat" name="categoryId" required>' + (it ? '' : '<option value="">Choose…</option>') +
        d.categories.map((c) => '<option value="' + c.category_id + '"' + (it && Number(it.category_id) === Number(c.category_id) ? ' selected' : '') + '>' + e(c.category_name) + '</option>').join('') +
        '</select></div></div>' +
        '<div class="field"><label for="desc">Description <span class="hint">(optional)</span></label><input id="desc" name="description" type="text" maxlength="255" value="' + e(it ? it.description || '' : '') + '" placeholder="What comes with it"></div>' +
        '<div class="field-row"><div class="field"><label for="price">Price (₱)</label><input id="price" name="price" type="number" step="0.25" min="1" max="9999" required value="' + e(it ? it.price : '') + '"></div>' +
        '<div class="field"><label for="daily">Servings per day</label><input id="daily" name="dailyServings" type="number" min="0" max="999" required value="' + (it ? Number(it.daily_servings) : 20) + '">' +
        '<p class="hint">' + (it ? 'Today\'s servings reset to this at 5:00 AM.' : 'Today\'s servings start at this number.') + '</p></div></div>' +
        '<div class="row"><button class="btn" type="submit">' + (it ? 'Save changes' : 'Add to menu') + '</button><a class="btn btn-secondary" href="/vendor/menu">Cancel</a></div></form>';
      if (it) {
        h += '<form class="editor-foot mt" data-handler="remove" data-confirm="Remove ' + e(it.item_name) + ' from your menu? Past orders and reports keep it.">' +
          '<span class="hint">Removing takes it off the menu and out of customers\' carts. Old receipts and sales reports still show it.</span>' +
          '<button class="btn btn-danger btn-small" type="submit">' + icon('x', 'icon-sm') + 'Remove item</button></form>';
      }
      h += '</div></section>';
    }

    h += '<section class="card menu-list" aria-label="Your menu">' + d.items.map((i) => {
      const iid = i.item_id;
      const left = Number(i.stock_qty);
      const on = !!i.is_available;
      const badge = !on ? '<span class="badge badge-closed">Hidden</span>'
        : left === 0 ? '<span class="badge badge-soldout">Sold out</span>'
          : left <= 5 ? '<span class="badge badge-low">' + left + ' left</span>' : '<span class="badge badge-open">On menu</span>';
      return '<div class="menu-row' + (on ? '' : ' is-hidden') + (String(iid) === editId ? ' editing' : '') + '">' + itemImage(i.image_path, i.category_name, i.item_name) +
        '<div><div class="mr-name">' + e(i.item_name) + '</div><div class="mr-meta"><span class="price">' + peso(i.price) + '</span> · ' + e(i.category_name) + '</div>' +
        (i.description ? '<div class="mr-desc clamp-2">' + e(i.description) + '</div>' : '') + '</div>' +
        '<div class="mr-stock"><form data-api="PUT /api/vendor/menu/' + iid + '/stock"><label class="sr-only" for="s' + iid + '">Servings left today of ' + e(i.item_name) + '</label>' +
        '<input type="number" min="0" max="999" id="s' + iid + '" name="stockQty" value="' + left + '"><span class="of">left of ' + Number(i.daily_servings) + ' a day</span>' +
        '<button class="btn btn-secondary btn-small" type="submit">Update</button></form></div>' +
        '<div class="mr-side">' + badge +
        (on && left > 0 ? '<form data-api="PUT /api/vendor/menu/' + iid + '/stock">' + hidden('stockQty', 0, 'int') + '<button class="btn btn-ghost btn-small" type="submit">Sold out</button></form>' : '') +
        '<form data-api="PUT /api/vendor/menu/' + iid + '/visibility">' + hidden('show', on ? 'false' : 'true', 'bool') + '<button class="btn btn-ghost btn-small" type="submit">' + (on ? 'Hide' : 'Show') + '</button></form>' +
        '<a class="btn btn-secondary btn-small" href="/vendor/menu?edit=' + iid + '#editor">' + icon('image', 'icon-sm') + 'Edit</a></div></div>';
    }).join('') +
      (d.items.length ? '' : '<div class="menu-empty">Your menu is empty. <a href="/vendor/menu?add=1#editor">Add your first item</a>.</div>') + '</section>';
    return h;
  },
};

// ================================================================ settings

const settings = {
  path: '/vendor/settings',
  roles: VENDOR,
  load: () => api('/api/vendor/settings'),
  title: () => 'Stall settings',
  handlers: {
    qr: async (v) => {
      if (!v.data) throw new Error('Choose a QR code image to upload.');
      return api('/api/vendor/stall/qr', { method: 'PUT', body: { data: v.data } });
    },
  },
  render(d) {
    const s = d.stall;
    const hm = (t) => String(t || '').slice(0, 5);
    const qrSrc = gcashQrUrl(s.vendor_id, s.gcash_qr_at);
    let h = '<div class="page-head"><div><h1>Stall settings</h1><p>' + e(s.stall_name) + ' · every change here is recorded in the cafeteria office\'s audit log.</p></div></div><div class="grid grid-2">';

    h += '<section class="card"><h2>Pause new orders</h2>' + (s.paused_until
      ? '<p><span class="badge badge-low">Paused</span> No new orders until <strong>' + e(fmtTime(s.paused_until)) + '</strong>. Orders already placed stay in your queue.</p>' +
        '<form data-api="POST /api/vendor/stall/pause">' + hidden('minutes', 0, 'int') + '<button class="btn btn-green" type="submit">' + icon('power', 'icon-sm') + 'Take orders again now</button></form>'
      : '<p class="muted">Busy with a rush? Stop new orders for a while without closing the stall. Ordering starts again by itself.</p>' +
        '<form class="pause-options" data-api="POST /api/vendor/stall/pause">' +
        [[15, '15 min'], [30, '30 min'], [60, '1 hour']].map(([m, t]) => '<button class="btn btn-secondary" type="submit" name="minutes" value="' + m + '" data-type="int">' + t + '</button>').join('') + '</form>') +
      '</section>';

    h += '<section class="card"><h2>Order limits</h2><form data-api="PUT /api/vendor/stall/limits">' +
      '<div class="field"><label for="prep">Preparation time</label><select id="prep" name="prepMinutes" data-type="int">' +
      [5, 10, 15, 20, 25, 30, 45, 60, 90, 120].map((m) => '<option value="' + m + '"' + (Number(s.prep_minutes) === m ? ' selected' : '') + '>' + m + ' minutes</option>').join('') +
      '</select><p class="hint">The earliest pickup time customers can pick is this long from now.</p></div>' +
      '<div class="field"><label for="cap">Orders per pickup time</label><select id="cap" name="slotCapacity" data-type="int">' +
      '<option value="0"' + (!s.slot_capacity ? ' selected' : '') + '>No limit</option>' +
      [1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map((n) => '<option value="' + n + '"' + (Number(s.slot_capacity) === n ? ' selected' : '') + '>At most ' + n + ' ' + plural(n, 'order') + ' per 10 minutes</option>').join('') +
      '</select><p class="hint">When a 10-minute pickup time is full, customers are offered the next one.</p></div>' +
      '<button class="btn" type="submit">Save limits</button></form></section></div>';

    h += '<section class="card mt"><h2>Stall details</h2><p class="small muted">The stall name is set by the cafeteria office.</p><form data-api="PUT /api/vendor/stall/details" data-keep>' +
      '<div class="field"><label for="location">Location</label><input id="location" name="location" type="text" maxlength="100" required value="' + e(s.location) + '"></div>' +
      '<div class="field-row"><div class="field"><label for="opens">Opens at</label><input id="opens" name="opensAt" type="time" required value="' + e(hm(s.opens_at)) + '"></div>' +
      '<div class="field"><label for="closes">Closes at</label><input id="closes" name="closesAt" type="time" required value="' + e(hm(s.closes_at)) + '"><p class="hint">Open all day? Use 12:00 AM to 11:59 PM.</p></div></div>' +
      '<div class="field-row"><div class="field"><label for="gnum">GCash number</label><input id="gnum" name="gcashNumber" type="tel" inputmode="numeric" maxlength="13" required placeholder="09XXXXXXXXX" value="' + e(s.gcash_number) + '"></div>' +
      '<div class="field"><label for="gname">Name on the GCash account</label><input id="gname" name="gcashName" type="text" maxlength="100" required value="' + e(s.gcash_name) + '"></div></div>' +
      (d.waitingGcash > 0
        ? flashHtml('info', d.waitingGcash + ' GCash order(s) are waiting for payment to the current number. The GCash account can be changed once they are confirmed or cancelled.')
        : '<p class="hint">Customers send GCash payments to this number, so check it carefully. The cafeteria office sees every change.</p>') +
      '<button class="btn" type="submit">Save details</button></form></section>';

    h += '<section class="card mt" id="gcash-qr"><h2>GCash QR code</h2><div class="qr-setting"><div class="qr-frame">' +
      (qrSrc ? '<img src="' + e(qrSrc) + '" alt="GCash QR code of ' + e(s.stall_name) + '">' : '<div class="qr-empty">' + icon('wallet') + '<span>No QR code yet</span></div>') +
      '</div><div class="qr-side"><p class="muted">Customers paying with GCash see this QR code. They can scan it, or save it and choose <strong>Upload QR</strong> in the GCash app. Use the QR code the GCash app gives you for receiving money, saved as an image.</p>' +
      (d.demo
        ? flashHtml('info', 'Uploading is turned off in the public demo. Every sample stall has a QR marked SAMPLE that pays no one.')
        : '<form class="qr-upload" data-handler="qr" data-keep><div class="field"><label for="qr">Upload ' + (qrSrc ? 'a new' : 'your') + ' QR code <span class="hint">JPG, PNG or WebP · up to 1 MB</span></label>' +
          '<input id="qr" name="data" type="file" accept="image/jpeg,image/png,image/webp" required></div>' +
          '<button class="btn" type="submit">' + icon('check', 'icon-sm') + 'Save QR code</button></form>') +
      (qrSrc && !d.demo
        ? '<form class="mt" data-api="DELETE /api/vendor/stall/qr" data-confirm="Remove your GCash QR code? Customers will only see your GCash number.">' +
          '<button class="btn btn-danger btn-small" type="submit">' + icon('x', 'icon-sm') + 'Remove QR code</button></form>'
        : '') +
      '<p class="hint">Make sure the QR code is for the same GCash account as the number above. The cafeteria office sees every change.</p></div></div></section>';
    return h;
  },
};

export default [queue, history, sales, menu, settings];
