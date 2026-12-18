// The site: a router that draws each page from the API, the three page layouts
// (customer site, stall/office portal, log-in screen), forms that call the API,
// and the live parts (refresh, countdowns, new-order alerts).
import { e, api, ApiError, now, initials, fmtTime } from './core.js';
import { icon, brandLink, brandWithDemo, flashHtml, foodArt } from './ui.js';
import customerPages from './pages/customer.js';
import vendorPages from './pages/vendor.js';
import adminPages from './pages/admin.js';

const PAGES = [...customerPages, ...vendorPages, ...adminPages];

export function homeFor(role) {
  return role === 'vendor' ? '/vendor' : role === 'admin' ? '/admin' : '/';
}

// ---------------------------------------------------------------- flash messages

let flashes = [];
export function flash(type, message) {
  flashes.push({ type, message });
}
function takeFlashes() {
  const f = flashes;
  flashes = [];
  return f.map((x) => flashHtml(x.type, x.message)).join('');
}

// ---------------------------------------------------------------- routing

function match(path) {
  for (const page of PAGES) {
    const names = [];
    const re = new RegExp('^' + page.path.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; }) + '/?$');
    const m = re.exec(path);
    if (m) {
      const params = {};
      names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      return { page, params };
    }
  }
  return null;
}

const NOT_FOUND = {
  path: '',
  title: () => 'Not found',
  render: (data, ctx) => '<section class="empty"><div class="empty-art tint-other">' + foodArt('Other', '') + '</div><h1>Not found</h1><p>' +
    e(ctx.message || 'Page not found.') + '</p><p><a class="btn" href="/">Back to home</a></p></section>',
};

let current = null;     // { page, ctx, data, url }
let navToken = 0;
let pollTimer = null;

/** Open a page of the site. */
export async function go(url, { replace = false, keepScroll = false, silent = false, liveOnly = false } = {}) {
  const u = new URL(url, location.origin);
  const token = ++navToken;
  const found = match(u.pathname) || { page: NOT_FOUND, params: {} };
  const ctx = { path: u.pathname, params: found.params, query: u.searchParams, url: u.pathname + u.search, hash: u.hash };
  let page = found.page;

  let session, data = null;
  try {
    const [s, d] = await Promise.all([
      api('/api/session'),
      page.load ? page.load(ctx).catch((err) => err) : Promise.resolve(null),
    ]);
    session = s;
    data = d;
  } catch (err) {
    if (silent) return;
    session = { user: null, demo: false, cart: 0 };
    data = err;
  }
  if (token !== navToken) return;     // a newer navigation started meanwhile
  ctx.session = session;
  const user = session.user;
  const role = user ? user.role : 'guest';

  // Who may open the page.
  const redirect = (to, msg) => {
    if (msg) flash('info', msg);
    go(to, { replace: true });
  };
  if (page.guestOnly && user) return redirect(homeFor(role));
  if (page.roles && !user) {
    sessionStorage.setItem('cf_after_login', ctx.url);
    return redirect('/login', 'Please log in first.');
  }
  if (page.roles && !page.roles.includes(role)) return redirect(homeFor(role));
  if (page.redirect) {
    const to = page.redirect(ctx);
    if (to) return redirect(to);
  }
  if (data instanceof Error) {
    if (silent) return;
    if (data instanceof ApiError && data.status === 401) {
      sessionStorage.setItem('cf_after_login', ctx.url);
      return redirect('/login', 'Please log in first.');
    }
    ctx.message = data.message;
    page = NOT_FOUND;
    data = null;
  }

  if (!silent && !replace && location.pathname + location.search + location.hash !== u.pathname + u.search + u.hash) {
    history.pushState(null, '', u.pathname + u.search + u.hash);
  } else if (replace) {
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  const y = window.scrollY;
  current = { page, ctx, data };
  draw(liveOnly);
  if (keepScroll || liveOnly) {
    window.scrollTo(0, y);
  } else if (u.hash && document.getElementById(u.hash.slice(1))) {
    document.getElementById(u.hash.slice(1)).scrollIntoView();
  } else {
    window.scrollTo(0, 0);
  }
  startPolling();
}

/** Draw the current page again from fresh data (after an action, or when it changed). */
export function reload(opts = {}) {
  return go(location.pathname + location.search, { replace: true, keepScroll: true, ...opts });
}

// ---------------------------------------------------------------- page layouts

function shellFor(page, role) {
  return page.shell || (role === 'vendor' || role === 'admin' ? 'portal' : 'customer');
}

function draw(liveOnly) {
  const { page, ctx, data } = current;
  const session = ctx.session;
  const role = session.user ? session.user.role : 'guest';
  const shell = shellFor(page, role);
  const content = page.render(data, ctx);
  const title = (page.title ? page.title(data, ctx) : 'Campus Food');
  baseTitle = title + ' · Campus Food';

  if (liveOnly && page.live) {
    const holder = document.getElementById(page.live);
    const tpl = document.createElement('template');
    tpl.innerHTML = content;
    const fresh = tpl.content.getElementById(page.live);
    if (holder && fresh) {
      holder.innerHTML = fresh.innerHTML;
      afterDraw();
      return;
    }
  }

  let html;
  if (shell === 'portal') html = portal(session, ctx, content);
  else if (shell === 'auth') html = auth(session, page, content);
  else html = customer(session, ctx, page, content);

  document.body.className = 'shell-' + shell + (role === 'customer' && shell === 'customer' ? ' has-tabbar' : '');
  document.body.innerHTML = '<a class="skip" href="#main">Skip to content</a>' + html;
  document.title = baseTitle;
  afterDraw();
}

function customer(session, ctx, page, content) {
  const user = session.user;
  const role = user ? user.role : 'guest';
  const active = (href) => (ctx.path === href ? ' class="active" aria-current="page"' : '');
  const q = ctx.path === '/' ? ctx.query.get('q') || '' : '';
  const brand = brandWithDemo(brandLink(user ? homeFor(role) : '/', 'Campus pickup'), session);
  const search = (cls) => '<form class="' + cls + '" data-get="/" role="search">' +
    '<label class="sr-only" for="q-' + cls + '">Search dishes and stalls</label>' +
    '<div class="input-icon">' + icon('search') + '<input type="search" id="q-' + cls + '" name="q" value="' + e(q) + '" placeholder="Search silog, pancit, iced coffee…" autocomplete="off"></div></form>';
  const cart = Number(session.cart) || 0;

  let actions;
  if (!user) {
    actions = '<a class="header-link hide-m" href="/help"' + active('/help') + '>How it works</a>' +
      '<a class="btn btn-ghost btn-small" href="/login">Log in</a><a class="btn btn-small" href="/register">Sign up</a>';
  } else {
    actions = '<a class="header-link hide-m" href="/orders"' + active('/orders') + '>' + icon('receipt') + 'Orders</a>' +
      '<a class="header-link" href="/cart"' + active('/cart') + ' aria-label="Cart, ' + cart + ' items">' + icon('bag') + '<span class="hide-m">Cart</span>' +
      (cart ? '<span class="cart-count">' + cart + '</span>' : '') + '</a>' +
      '<details class="menu"><summary aria-label="Account menu"><span class="avatar">' + e(initials(user.fullName)) + '</span></summary>' +
      '<div class="menu-pop"><div class="menu-who"><strong>' + e(user.fullName) + '</strong>Customer account</div>' +
      '<a href="/orders">' + icon('receipt') + 'My orders</a>' +
      '<a href="/account">' + icon('user') + 'Account &amp; security</a>' +
      '<a href="/help">' + icon('info') + 'Help &amp; ordering rules</a>' +
      logoutForm('<button type="submit">' + icon('logout') + 'Log out</button>') + '</div></details>';
  }

  const header = '<header class="site-header"><div class="container header-row">' + brand +
    (role !== 'guest' || ctx.path === '/' ? search('header-search') : '') +
    '<nav class="header-actions" aria-label="Main">' + actions + '</nav></div>' +
    (page.mobileSearch ? '<div class="container mobile-search">' + search('m-search') + '</div>' : '') + '</header>';

  const footer = '<footer class="site-footer"><div class="container"><div class="footer-grid">' +
    '<div>' + brandLink('/', 'Campus pickup') + '<p class="footer-about">Order ahead from the stalls on campus, pay with GCash or cash, and pick up your food without waiting in line.</p></div>' +
    '<div><h4>Order</h4><ul><li><a href="/">All stalls</a></li><li><a href="/?cat=Silog+Meals">Silog meals</a></li><li><a href="/?cat=Drinks">Drinks</a></li><li><a href="/orders">My orders</a></li></ul></div>' +
    '<div><h4>Help</h4><ul><li><a href="/help">How ordering works</a></li><li><a href="/help#payment">Paying with GCash</a></li><li><a href="/help#cancel">Cancelling an order</a></li><li><a href="/help#unclaimed">Unclaimed orders</a></li></ul></div>' +
    '<div><h4>Stall partners</h4><ul><li><a href="/login">Vendor log in</a></li><li><a href="/help#partners">Sell on Campus Food</a></li></ul></div>' +
    '</div><div class="footer-bottom"><span>© ' + new Date(now()).getUTCFullYear() + ' Campus Food</span><span>Same-day pickup only · All times are Philippine time</span></div></div></footer>';

  const tab = (href) => (ctx.path === href ? ' class="active" aria-current="page"' : '');
  const tabbar = role === 'customer'
    ? '<nav class="tabbar" aria-label="Quick links"><a href="/"' + tab('/') + '>' + icon('home') + 'Home</a>' +
      '<a href="/orders"' + tab('/orders') + '>' + icon('receipt') + 'Orders</a>' +
      '<a href="/cart"' + tab('/cart') + '>' + icon('bag') + 'Cart' + (cart ? '<span class="cart-count">' + cart + '</span>' : '') + '</a>' +
      '<a href="/account"' + tab('/account') + '>' + icon('user') + 'Account</a></nav>'
    : '';

  return header + '<main id="main" class="page container"><div id="flash-slot">' + takeFlashes() + '</div>' + content + '</main>' + footer + tabbar;
}

function logoutForm(button) {
  return '<form data-api="POST /api/auth/logout" data-then="/" data-flash="You are logged out.">' + button + '</form>';
}

function portal(session, ctx, content) {
  const user = session.user;
  const role = user.role;
  const store = session.store;
  const nav = role === 'vendor'
    ? [['/vendor', 'Order queue', 'list', 'Queue'], ['/vendor/history', 'Order history', 'history', 'History'], ['/vendor/menu', 'Menu & servings', 'utensils', 'Menu'], ['/vendor/sales', 'Sales', 'chart', 'Sales'], ['/vendor/settings', 'Stall settings', 'store', 'Settings']]
    : [['/admin', 'Dashboard', 'grid', 'Home'], ['/admin/orders', 'Live orders', 'bolt', 'Orders'], ['/admin/stalls', 'Stalls', 'store', 'Stalls'], ['/admin/customers', 'Customers', 'users', 'Customers'], ['/admin/audit', 'Audit log', 'history', 'Audit']];
  const tabs = nav.slice();
  nav.push(['/account', 'Account', 'user', 'Account']);
  const active = (href) => (ctx.path === href ? ' class="active" aria-current="page"' : '');
  const brand = brandWithDemo(brandLink(homeFor(role), role === 'vendor' ? 'Stall partner' : 'Cafeteria office'), session);
  const badge = !store ? '' : store.is_open_now ? '<span class="badge badge-open">Taking orders</span>'
    : store.paused_until ? '<span class="badge badge-low">Busy until ' + e(fmtTime(store.paused_until)) + '</span>'
      : '<span class="badge badge-closed">' + (store.is_open ? 'Outside hours' : 'Closed') + '</span>';
  const logout = logoutForm('<button type="submit" class="btn btn-ghost btn-icon" title="Log out" aria-label="Log out">' + icon('logout') + '</button>');

  return '<div class="portal"><aside class="sidebar" aria-label="Sidebar">' + brand +
    (store ? '<div class="side-store"><strong>' + e(store.stall_name) + '</strong><span class="row small">' + badge + '</span></div>' : '') +
    '<div class="side-label">Menu</div><nav class="side-nav" aria-label="Main">' +
    nav.map(([href, label, ic]) => '<a href="' + href + '"' + active(href) + '>' + icon(ic) + e(label) + '</a>').join('') + '</nav>' +
    '<div class="side-foot"><span class="avatar">' + e(initials(user.fullName)) + '</span>' +
    '<div class="who"><strong>' + e(user.fullName) + '</strong>' + e(role.charAt(0).toUpperCase() + role.slice(1)) + '</div>' + logout + '</div></aside>' +
    '<div class="portal-main"><header class="portal-top"><div class="bar1">' + brand + '<div class="top-right">' +
    (store ? '<span class="top-status">' + badge + '</span>' : '') +
    '<a href="/account" class="avatar" title="Account" aria-label="Account">' + e(initials(user.fullName)) + '</a>' + logout + '</div></div>' +
    '<nav aria-label="Main">' + nav.map(([href, label]) => '<a href="' + href + '"' + active(href) + '>' + e(label) + '</a>').join('') + '</nav></header>' +
    '<nav class="portal-tabbar" aria-label="Main (phone)">' +
    tabs.map(([href, label, ic, short]) => '<a href="' + href + '"' + active(href) + ' aria-label="' + e(label) + '">' + icon(ic) + e(short) + '</a>').join('') + '</nav>' +
    '<main id="main" class="portal-content"><div id="flash-slot">' + takeFlashes() + '</div>' + content + '</main></div></div>';
}

function auth(session, page, content) {
  const brand = brandWithDemo(brandLink('/', 'Campus pickup'), session);
  const art = (cat) => '<span class="bubble">' + foodArt(cat, '') + '</span>';
  return '<main id="main" class="auth"><section class="auth-art"><div>' + brand + '</div><div>' +
    '<div class="auth-food" aria-hidden="true">' + art('Silog Meals') + art('Drinks') + art('Noodles & Pasta') + '</div>' +
    '<h2 class="mt-lg">Your campus food, ready when you are.</h2>' +
    '<p>Order from the stalls on campus between classes and pick up without the queue.</p>' +
    '<ul class="auth-points"><li>' + icon('clock') + 'Choose a pickup time today</li><li>' + icon('wallet') + 'Pay with GCash or cash at pickup</li><li>' + icon('bell') + 'See live when your order is ready</li></ul>' +
    '</div><div class="small">© ' + new Date(now()).getUTCFullYear() + ' Campus Food</div></section>' +
    '<section class="auth-form"><div class="auth-box"><div class="auth-mobile-brand">' + brand + '</div>' +
    '<a class="auth-home" href="/">' + icon('left', 'icon-sm') + 'Back to stalls</a>' +
    '<h1>' + e(page.auth.heading) + '</h1><p class="sub">' + e(page.auth.sub) + '</p>' +
    '<div id="flash-slot">' + takeFlashes() + '</div>' + content + '</div></section></main>';
}


// ---------------------------------------------------------------- forms
// <form data-api="POST /api/..."> sends its fields as JSON. Hidden inputs say
// how to send a value with data-type (int, num, bool, file). After it works
// the page is drawn again (or data-then="/path/{field}" opens another page);
// the answer's message is shown as a flash message, like the old site did.

async function readFile(input) {
  const file = input.files && input.files[0];
  if (!file) return null;
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}

async function collect(form, submitter) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.tagName === 'BUTTON' || el.type === 'submit') continue;
    if ((el.type === 'radio') && !el.checked) continue;
    let v;
    const type = el.dataset.type || (el.type === 'number' ? 'num' : el.type === 'file' ? 'file' : el.type === 'checkbox' ? 'bool' : '');
    if (type === 'file') v = await readFile(el);
    else if (type === 'bool') v = el.type === 'checkbox' ? el.checked : el.value === 'true';
    else if (type === 'int' || type === 'num') v = el.value === '' ? null : Number(el.value);
    else v = el.value;
    out[el.name] = v;
  }
  if (submitter && submitter.name) {
    const t = submitter.dataset.type;
    out[submitter.name] = t === 'int' || t === 'num' ? Number(submitter.value) : t === 'bool' ? submitter.value === 'true' : submitter.value;
  }
  return out;
}

function fill(template, res) {
  return template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(res && res[k] !== undefined ? res[k] : ''));
}

function showInline(type, message) {
  const slot = document.getElementById('flash-slot');
  if (slot) {
    slot.innerHTML = flashHtml(type, message);
    slot.scrollIntoView({ block: 'nearest' });
    window.scrollTo(0, Math.max(0, slot.getBoundingClientRect().top + window.scrollY - 120));
  }
}

document.addEventListener('submit', async (ev) => {
  const form = ev.target;

  // Search and filter forms: open the same page with the fields in the address.
  if (form.dataset.get !== undefined) {
    ev.preventDefault();
    const p = new URLSearchParams();
    for (const el of form.elements) {
      if (el.name && el.value !== '' && el.type !== 'submit') p.set(el.name, el.value);
    }
    const path = form.dataset.get || location.pathname;
    go(path + (p.toString() ? '?' + p : ''));
    return;
  }

  const submitter = ev.submitter;
  const apiAttr = (submitter && submitter.dataset.api) || form.dataset.api;
  const handler = form.dataset.handler;
  if (!apiAttr && !handler) return;
  ev.preventDefault();

  const msg = form.getAttribute('data-confirm');
  if (msg && !window.confirm(msg)) return;
  if (form.dataset.sent === '1') return;    // no double submits ("Place order" clicked twice)
  form.dataset.sent = '1';
  const buttons = form.querySelectorAll('button[type=submit]');
  buttons.forEach((b) => { b.disabled = true; });
  const outside = form.id ? document.querySelectorAll('button[type=submit][form="' + form.id + '"]') : [];
  outside.forEach((b) => { b.disabled = true; });

  try {
    const values = await collect(form, submitter);
    let res;
    if (handler) {
      res = await current.page.handlers[handler](values, form, current.ctx);
    } else {
      const [method, url] = apiAttr.split(' ');
      res = await api(url, { method, body: method === 'DELETE' ? undefined : values });
    }
    const message = (res && res.message) || form.dataset.flash;
    if (message && !(res && res.quiet)) flash('success', message);
    const then = (res && res.nav) || (form.dataset.then ? fill(form.dataset.then, res) : null);
    if (then) go(then);
    else reload();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && !handler) {
      sessionStorage.setItem('cf_after_login', location.pathname + location.search);
      flash('info', 'Please log in first.');
      go('/login');
      return;
    }
    if (form.dataset.keep !== undefined) {
      showInline('error', err.message);
      form.dataset.sent = '';
      buttons.forEach((b) => { b.disabled = false; });
      outside.forEach((b) => { b.disabled = false; });
    } else {
      flash('error', err.message);
      reload();
    }
  }
});

// Links inside the site open without reloading the page.
document.addEventListener('click', (ev) => {
  const a = ev.target.closest ? ev.target.closest('a[href]') : null;
  if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  if (a.target || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (!href || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('/api/') || href.startsWith('/uploads/')) return;
  if (href.startsWith('#')) {
    // In-page link (menu tabs, "Custom" range): just scroll.
    const el = document.getElementById(href.slice(1));
    if (el) { ev.preventDefault(); el.scrollIntoView(); history.replaceState(null, '', href); }
    return;
  }
  ev.preventDefault();
  go(href);
});

window.addEventListener('popstate', () => go(location.pathname + location.search + location.hash, { replace: true }));

// ---------------------------------------------------------------- after each draw

let baseTitle = document.title;

function afterDraw() {
  // Bar chart widths (set here because the Content-Security-Policy forbids inline styles).
  document.querySelectorAll('[data-w]').forEach((el) => {
    el.style.width = Math.max(0, Math.min(100, parseFloat(el.dataset.w) || 0)) + '%';
  });
  tick();
  orderAlerts.bind();
  orderAlerts.highlight();
  bindSpy();
  bindDemoLogins();
  bindDemoPay();
  if (current.page.after) current.page.after(current.ctx, current.data);
}

// Countdown timers: <span class="countdown" data-deadline="MS (Manila clock)">
function tick() {
  const t = now();
  document.querySelectorAll('.countdown[data-deadline]').forEach((el) => {
    const left = Math.max(0, Math.round((parseFloat(el.dataset.deadline) - t) / 1000));
    const m = Math.floor(left / 60), s = left % 60;
    el.textContent = left > 0 ? m + ':' + (s < 10 ? '0' : '') + s : 'time is up';
    el.classList.toggle('urgent', left < 180);
  });
}
setInterval(tick, 1000);

// ---------------------------------------------------------------- live refresh
// The page's poll URL (/api/status?...) answers {"v": "..."}. When the value
// changes the page is drawn again (only its live part when it has one);
// nothing happens while the user is typing. The stall queue also gets
// {"latest": highest order number}: a bigger number means a new order.

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
  const p = current.page.poll ? current.page.poll(current.ctx, current.data) : null;
  if (!p) return;
  let version = null;
  const url = p.url;
  const busy = () => {
    const a = document.activeElement;
    const open = document.querySelector('details.dropdown[open], details.menu[open]');
    return open || (a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA') && a.value !== '');
  };
  const poll = async () => {
    if (!current || current.ctx.url !== location.pathname + location.search) return;
    try {
      const data = await api(url);
      if (typeof data.latest === 'number') orderAlerts.check(data.latest);
      if (version === null) { version = data.v; return; }
      if (data.v !== version && !busy()) {
        version = data.v;
        await go(location.pathname + location.search, { replace: true, keepScroll: true, silent: true, liveOnly: !!current.page.live });
        orderAlerts.highlight();
      }
    } catch { /* offline: try again next time */ }
  };
  poll();
  pollTimer = setInterval(poll, (p.every || 10) * 1000);
}

// New-order alerts on the stall's queue: a short two-tone chime made with the
// Web Audio API, a notification when the tab is hidden, and the count in the
// tab title. Browsers only play sound after a click on the page, so the
// "Sound alerts" button both switches alerts on and unlocks audio.
const orderAlerts = (() => {
  const KEY = 'cf_order_alerts';
  let seen = null, unseen = 0, ctx = null, firstNew;
  const on = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
  const audio = () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  const chime = () => {
    const c = audio();
    if (!c || c.state !== 'running') return;
    [880, 1320].forEach((freq, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.18;
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.4);
    });
  };
  const setTitle = () => { document.title = unseen > 0 ? '(' + unseen + ' new) ' + baseTitle : baseTitle; };
  const paint = (toggle) => {
    toggle.hidden = false;
    toggle.setAttribute('aria-pressed', on() ? 'true' : 'false');
    toggle.querySelector('span').textContent = on() ? 'Sound alerts on' : 'Sound alerts off';
  };
  document.addEventListener('click', (ev) => {
    const toggle = ev.target.closest ? ev.target.closest('[data-alerts-toggle]') : null;
    if (!toggle) return;
    try { localStorage.setItem(KEY, on() ? 'off' : 'on'); } catch { /* private mode */ }
    paint(toggle);
    if (on()) {
      chime();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    }
  });
  document.addEventListener('pointerdown', () => { if (on() && document.querySelector('[data-alerts-toggle]')) audio(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { unseen = 0; setTitle(); } });
  return {
    bind() {
      const toggle = document.querySelector('[data-alerts-toggle]');
      if (toggle) paint(toggle);
    },
    check(latest) {
      let stored = NaN;
      try { stored = parseInt(sessionStorage.getItem('cf_latest_order'), 10); } catch { /* ignore */ }
      if (seen === null) seen = isNaN(stored) ? latest : Math.min(stored, latest);
      if (latest > seen) {
        if (on()) {
          chime();
          if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
            try { new Notification('New order #' + latest, { body: 'Open the order queue to see it.', tag: 'cf-new-order' }); } catch { /* ignore */ }
          }
        }
        if (document.hidden) { unseen += latest - seen; setTitle(); }
        firstNew = seen;
      }
      seen = Math.max(seen, latest);
      try { sessionStorage.setItem('cf_latest_order', String(seen)); } catch { /* ignore */ }
    },
    highlight() {
      if (firstNew === undefined) return;
      document.querySelectorAll('.ticket[data-order-id]').forEach((t) => {
        if (parseInt(t.getAttribute('data-order-id'), 10) > firstNew) t.classList.add('is-new');
      });
      firstNew = undefined;
    },
  };
})();

// ---------------------------------------------------------------- small behaviors

// Close the demo chip, the account menu and dropdowns on an outside click or Escape.
document.addEventListener('click', (ev) => {
  document.querySelectorAll('details.demo-chip[open], details.menu[open], details.dropdown[open]').forEach((d) => {
    if (!d.contains(ev.target)) d.removeAttribute('open');
  });
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    document.querySelectorAll('details.demo-chip[open], details.menu[open], details.dropdown[open]').forEach((d) => d.removeAttribute('open'));
  }
});

// Cash change preview: <input data-total="125.00"> + <span data-change-for="id">
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (!el.dataset || !el.dataset.total) return;
  const out = document.querySelector('[data-change-for="' + el.id + '"]');
  if (!out) return;
  const given = parseFloat(el.value), total = parseFloat(el.dataset.total);
  if (isNaN(given)) { out.textContent = ''; return; }
  out.textContent = given >= total ? 'Change: ₱' + (given - total).toFixed(2) : 'Short by ₱' + (total - given).toFixed(2);
});

// Menu tabs on the stall page follow the section you are reading.
let spy = null;
function bindSpy() {
  if (spy) { spy.disconnect(); spy = null; }
  const nav = document.querySelector('[data-spy]');
  if (!nav || !('IntersectionObserver' in window)) return;
  const links = Array.from(nav.querySelectorAll('a'));
  const setActive = (id) => links.forEach((a) => {
    const isOn = a.getAttribute('href') === '#' + id;
    a.classList.toggle('active', isOn);
    if (isOn && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - 16;
  });
  spy = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) setActive(en.target.id); });
  }, { rootMargin: '-140px 0px -60% 0px' });
  links.forEach((a) => {
    const sec = document.getElementById(a.getAttribute('href').slice(1));
    if (sec) spy.observe(sec);
  });
}

// Demo: the sample-account buttons on the login page fill in the form, with search and tabs.
function bindDemoLogins() {
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  if (!email || !password) return;
  document.querySelectorAll('.demo-fill').forEach((b) => {
    b.addEventListener('click', () => {
      email.value = b.getAttribute('data-email');
      password.value = b.getAttribute('data-password');
      password.focus();
    });
  });
  const list = document.querySelector('[data-demo-list]');
  const search = document.querySelector('[data-demo-search]');
  const none = document.querySelector('[data-demo-none]');
  const tabs = document.querySelectorAll('[data-demo-role]');
  if (!list || !search) return;
  let role = '';
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    list.querySelectorAll('li').forEach((li) => {
      const ok = (!role || li.getAttribute('data-role') === role) && (!q || li.getAttribute('data-text').indexOf(q) !== -1);
      li.hidden = !ok;
      if (ok) shown++;
    });
    if (none) none.hidden = shown > 0;
  };
  tabs.forEach((b) => b.addEventListener('click', () => {
    role = b.getAttribute('data-demo-role');
    tabs.forEach((o) => o.setAttribute('aria-pressed', o === b ? 'true' : 'false'));
    apply();
  }));
  search.addEventListener('input', apply);
}

// Demo, GCash payment: fill in a made-up reference and GCash number.
function bindDemoPay() {
  const btn = document.querySelector('[data-demo-fill]');
  const ref = document.getElementById('ref_no');
  const mobile = document.getElementById('payer_mobile');
  if (!btn || !ref || !mobile) return;
  const digits = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
  btn.addEventListener('click', () => {
    ref.value = String(1 + Math.floor(Math.random() * 9)) + digits(12);
    mobile.value = '09' + digits(9);
    ref.focus();
  });
}

go(location.pathname + location.search + location.hash, { replace: true });
