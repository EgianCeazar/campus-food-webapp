// Cafeteria office pages: dashboard, live orders, stalls, customers and the audit log.
import { e, peso, api, qs, fmt, fmtDatetime, fmtHours } from '../core.js';
import { icon, foodArt, catSlug, barRows, hourLabel, queueColumns, hidden, emptySummary } from '../ui.js';

const ADMIN = ['admin'];
const num = (n) => Number(n || 0).toLocaleString('en-US');

// ================================================================ dashboard

const dashboard = {
  path: '/admin',
  roles: ADMIN,
  load: (ctx) => api('/api/admin/dashboard' + qs({ days: ctx.query.get('days') || '' })),
  title: () => 'Dashboard',
  render(d) {
    // Totals per stall over the period, and per day for the chart.
    const perStall = {};
    const perDay = {};
    for (const r of d.revenue) {
      const s = perStall[r.stall_name] || (perStall[r.stall_name] = { stall_name: r.stall_name, orders: 0, gcash: 0, cash: 0, total: 0 });
      s.orders += Number(r.completed_orders);
      s.gcash += Number(r.gcash_sales);
      s.cash += Number(r.cash_sales);
      s.total += Number(r.total_sales);
      perDay[r.sales_date] = (perDay[r.sales_date] || 0) + Number(r.total_sales);
    }
    const stalls = Object.values(perStall).sort((a, b) => b.total - a.total);
    const dayRows = Object.keys(perDay).sort().map((k) => ({ d: k, v: perDay[k] }));
    const total = stalls.reduce((t, s) => t + s.total, 0);
    const gcash = stalls.reduce((t, s) => t + s.gcash, 0);
    const orders = stalls.reduce((t, s) => t + s.orders, 0);

    return '<div class="spread page-head"><div><h1>Cafeteria dashboard</h1><p>Completed, paid orders · ' + e(fmt('l, F j, Y')) + '</p></div>' +
      '<form class="row" data-get="/admin"><label class="sr-only" for="days">Period</label><select id="days" name="days" class="w-auto">' +
      [7, 14, 30].map((n) => '<option value="' + n + '"' + (n === Number(d.days) ? ' selected' : '') + '>Last ' + n + ' days</option>').join('') + '</select>' +
      '<button class="btn btn-secondary btn-small" type="submit">Show</button>' +
      '<a class="btn btn-secondary btn-small" href="/api/admin/dashboard' + qs({ days: d.days, export: 'csv' }) + '" download>' + icon('download', 'icon-sm') + 'Export CSV</a></form></div>' +
      '<div class="grid grid-stats">' +
      '<div class="stat s-brand"><div class="stat-label">' + icon('chart') + 'Sales, last ' + Number(d.days) + ' days</div><div class="stat-value">' + peso(total) + '</div></div>' +
      '<div class="stat s-blue"><div class="stat-label">' + icon('receipt') + 'Completed orders</div><div class="stat-value">' + num(orders) + '</div></div>' +
      '<div class="stat"><div class="stat-label">' + icon('wallet') + 'Paid by GCash</div><div class="stat-value">' + (total > 0 ? Math.round((100 * gcash) / total) : 0) + '%</div></div>' +
      '<div class="stat s-green"><div class="stat-label">' + icon('bolt') + 'Today so far</div><div class="stat-value">' + peso(d.today) + '</div>' +
      '<div class="small muted"><a href="/admin/orders">' + Number(d.live) + ' live orders</a></div></div></div>' +
      '<div class="grid grid-2 mt"><section class="card"><h2>Sales per day</h2>' +
      barRows(dayRows, 'd', 'v', (x) => fmt('M j', x), (v) => '₱' + Math.round(Number(v)).toLocaleString('en-US')) + '</section>' +
      '<section class="card"><h2>Peak ordering hours <span class="small muted">(avg orders per day, all time)</span></h2>' +
      barRows(d.peak, 'hour_of_day', 'avg_orders_per_day', hourLabel, (v) => String(v)) + '</section></div>' +
      '<section class="card mt"><h2>Sales per stall</h2><div class="table-wrap"><table>' +
      '<thead><tr><th>Stall</th><th class="num">Orders</th><th class="num">GCash</th><th class="num">Cash</th><th class="num">Total</th></tr></thead><tbody>' +
      stalls.map((s) => '<tr><td>' + e(s.stall_name) + '</td><td class="num">' + s.orders + '</td><td class="num">' + peso(s.gcash) + '</td><td class="num">' + peso(s.cash) + '</td><td class="num"><strong>' + peso(s.total) + '</strong></td></tr>').join('') +
      '</tbody><tfoot><tr><td>All stalls</td><td class="num">' + orders + '</td><td class="num">' + peso(gcash) + '</td><td class="num">' + peso(total - gcash) + '</td><td class="num">' + peso(total) + '</td></tr></tfoot></table></div></section>' +
      '<div class="grid grid-2 mt"><section class="card"><h2>Top 10 items <span class="small muted">(all time)</span></h2><div class="table-wrap"><table>' +
      '<thead><tr><th>Item</th><th>Stall</th><th class="num">Sold</th><th class="num">Revenue</th></tr></thead><tbody>' +
      d.best.map((b) => '<tr><td>' + e(b.item_name) + '</td><td class="small">' + e(b.stall_name) + '</td><td class="num">' + Number(b.servings_sold) + '</td><td class="num">' + peso(b.revenue) + '</td></tr>').join('') +
      '</tbody></table></div></section>' +
      '<section class="card"><h2>No-shows per stall <span class="small muted">(all time)</span></h2><div class="table-wrap"><table>' +
      '<thead><tr><th>Stall</th><th class="num">Due</th><th class="num">Unclaimed</th><th class="num">Rate</th><th class="num">Unpaid food</th></tr></thead><tbody>' +
      d.noshow.map((n) => '<tr><td>' + e(n.stall_name) + '</td><td class="num">' + Number(n.orders_due_for_pickup) + '</td><td class="num">' + Number(n.unclaimed_orders) + '</td>' +
        '<td class="num">' + (n.no_show_rate_pct != null ? Number(n.no_show_rate_pct).toFixed(2) : '0.00') + '%</td><td class="num">' + peso(n.unpaid_food_value) + '</td></tr>').join('') +
      '</tbody></table></div></section></div>';
  },
};

// ================================================================ live orders

const orders = {
  path: '/admin/orders',
  roles: ADMIN,
  live: 'live-admin',
  load: () => api('/api/admin/orders'),
  title: () => 'Live orders',
  poll: () => ({ url: '/api/status?scope=admin', every: 10 }),
  render(d) {
    return '<div class="page-head"><h1>Live orders, all stalls</h1><p>Admins can confirm, move or cancel any order. Every action is recorded in the audit log under your name.</p></div>' +
      '<div id="live-admin"><div class="queue">' + queueColumns(d.queue, { Pending: 'Pending', Preparing: 'Preparing', Ready: 'Ready for pickup' }, true) + '</div></div>';
  },
};

// ================================================================ stalls

const stalls = {
  path: '/admin/stalls',
  roles: ADMIN,
  load: () => api('/api/admin/stalls'),
  title: () => 'Stalls',
  render(d) {
    return '<div class="page-head"><h1>Stalls</h1><p>Close a stall for the day (for example during an inspection or an event). Existing orders are not affected.</p></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Stall</th><th>Location</th><th>Hours</th><th>GCash</th><th class="num">Items</th><th class="num">Live orders</th><th>Status</th><th></th></tr></thead><tbody>' +
      d.stalls.map((s) => {
        const m = (s.summary || emptySummary()).main;
        return '<tr><td><div class="menu-cell"><span class="menu-thumb tint-' + catSlug(m) + '">' + foodArt(m, '') + '</span><a href="/stall/' + s.vendor_id + '"><strong>' + e(s.stall_name) + '</strong></a></div></td>' +
          '<td>' + e(s.location) + '</td><td class="nowrap">' + e(fmtHours(s.opens_at, s.closes_at)) + '</td>' +
          '<td class="nowrap small">' + e(s.gcash_number) + '<br>' + e(s.gcash_name) + '</td>' +
          '<td class="num">' + Number(s.items_on_menu) + '</td><td class="num">' + Number(s.live_orders || 0) + '</td>' +
          '<td>' + (s.is_open_now ? '<span class="badge badge-open">Open now</span>' : s.is_open ? '<span class="badge badge-closed">Outside hours</span>' : '<span class="badge badge-cancelled">Closed by switch</span>') + '</td>' +
          '<td><form data-api="POST /api/admin/stalls/' + s.vendor_id + '/open"' + (s.is_open ? ' data-confirm="Close ' + e(s.stall_name) + ' for new orders?"' : '') + '>' +
          hidden('open', s.is_open ? 'false' : 'true', 'bool') +
          '<button class="btn btn-small ' + (s.is_open ? 'btn-danger' : 'btn-green') + '" type="submit">' + (s.is_open ? 'Close' : 'Open') + '</button></form></td></tr>';
      }).join('') + '</tbody></table></div>';
  },
};

// ================================================================ customers

const customers = {
  path: '/admin/customers',
  roles: ADMIN,
  load: (ctx) => api('/api/admin/customers' + qs({ q: ctx.query.get('q') || '', show: ctx.query.get('show') || '' })),
  title: () => 'Customers',
  render(d) {
    return '<div class="page-head"><h1>Customers</h1><p>Three unclaimed cash orders within 30 days suspend cash ordering. Lifting the penalty forgives the unclaimed orders up to now.</p></div>' +
      '<form class="toolbar" data-get="/admin/customers"><div class="field"><label for="q">Search</label><input type="search" id="q" name="q" value="' + e(d.q) + '" placeholder="Name, email or student no."></div>' +
      '<div class="field"><label for="show">Show</label><select id="show" name="show">' +
      '<option value="watch"' + (d.show === 'watch' ? ' selected' : '') + '>Watch list (unclaimed orders)</option>' +
      '<option value="all"' + (d.show === 'all' ? ' selected' : '') + '>All customers</option></select></div>' +
      '<button class="btn" type="submit">Filter</button></form>' +
      '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Student no.</th><th>Email</th><th class="num">Unclaimed (30 days)</th><th>Cash ordering</th><th></th></tr></thead><tbody>' +
      d.customers.map((c) => '<tr><td>' + e(c.full_name) + (c.is_active ? '' : ' <span class="badge badge-closed">disabled</span>') + '</td>' +
        '<td class="nowrap">' + e(c.student_no || '—') + '</td><td>' + e(c.email) + '</td><td class="num">' + Number(c.unclaimed_cash_30d) + '</td>' +
        '<td>' + (c.cash_allowed ? '<span class="badge badge-open">Allowed</span>' : '<span class="badge badge-cancelled">Suspended</span>') + '</td><td>' +
        (Number(c.unclaimed_cash_30d) > 0
          ? '<form data-api="POST /api/admin/customers/' + c.user_id + '/lift-penalty" data-confirm="Lift the cash penalty for ' + e(c.full_name) + '?"><button class="btn btn-secondary btn-small" type="submit">Lift penalty</button></form>'
          : '') + '</td></tr>').join('') +
      (d.customers.length ? '' : '<tr><td colspan="6" class="muted">No customers found.</td></tr>') + '</tbody></table></div>';
  },
};

// ================================================================ audit log

const audit = {
  path: '/admin/audit',
  roles: ADMIN,
  load: (ctx) => api('/api/admin/audit' + qs({ table: ctx.query.get('table') || '', record: ctx.query.get('record') || '', page: ctx.query.get('page') || '' })),
  title: () => 'Audit log',
  render(d) {
    const keep = { table: d.table || '', record: d.record || '' };
    let h = '<div class="page-head"><h1>Audit log</h1><p>Written by database triggers and cannot be edited or deleted. "SYSTEM" means a scheduled job (for example the 15-minute GCash auto-cancel).</p></div>' +
      '<form class="toolbar" data-get="/admin/audit"><div class="field"><label for="table">Table</label><select id="table" name="table"><option value="">All</option>' +
      d.tables.map((t) => '<option' + (t === d.table ? ' selected' : '') + '>' + e(t) + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="record">Record ID</label><input type="number" id="record" name="record" value="' + e(d.record || '') + '" min="1" placeholder="e.g. order no."></div>' +
      '<button class="btn" type="submit">Filter</button><span class="muted small">' + num(d.total) + ' entries</span></form>' +
      '<div class="table-wrap"><table><thead><tr><th>When</th><th>Table</th><th class="num">Record</th><th>Action</th><th>Before</th><th>After</th><th>By</th></tr></thead><tbody>' +
      d.rows.map((r) => '<tr><td class="nowrap">' + e(fmtDatetime(r.changed_at)) + '</td><td>' + e(r.table_name) + '</td>' +
        '<td class="num">' + (r.table_name === 'orders' ? '<a href="/order/' + Number(r.record_id) + '">' + Number(r.record_id) + '</a>' : Number(r.record_id)) + '</td>' +
        '<td><code>' + e(r.action) + '</code></td><td>' + e(r.old_value) + '</td><td>' + e(r.new_value) + '</td>' +
        '<td>' + e(r.changed_by_name) + (r.changed_by_role ? ' <span class="small muted">(' + e(r.changed_by_role) + ')</span>' : '') + '</td></tr>').join('') +
      (d.rows.length ? '' : '<tr><td colspan="7" class="muted">No entries yet. Changes made through the site appear here.</td></tr>') + '</tbody></table></div>';
    if (d.pages > 1) {
      h += '<nav class="pager" aria-label="Pages">' +
        (d.page > 1 ? '<a class="btn btn-secondary btn-small" href="/admin/audit' + qs({ ...keep, page: d.page - 1 }) + '">← Newer</a>' : '') +
        '<span class="muted small">Page ' + d.page + ' of ' + d.pages + '</span>' +
        (d.page < d.pages ? '<a class="btn btn-secondary btn-small" href="/admin/audit' + qs({ ...keep, page: d.page + 1 }) + '">Older →</a>' : '') + '</nav>';
    }
    return h;
  },
};

export default [dashboard, orders, stalls, customers, audit];
