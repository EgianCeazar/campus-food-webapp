// app.js: starts the app, keeps who is logged in, draws the top navigation,
// and shows the right view for the address after the # (a hash router).
// Moving between views never reloads the page: only <main> is redrawn.
import { get, post, onUnauthorized } from './api.js';
import { html, icon, toast, renderError } from './ui.js';
import * as loginView from './views/login.js';
import * as stallsView from './views/stalls.js';
import * as stallView from './views/stall.js';
import * as cartView from './views/cart.js';
import * as ordersView from './views/orders.js';
import * as vendorOrdersView from './views/vendor-orders.js';
import * as vendorMenuView from './views/vendor-menu.js';

const state = { user: null, cartCount: 0 };

const routes = [
  { path: /^\/$/, view: stallsView },
  { path: /^\/login$/, view: loginView },
  { path: /^\/stall\/(\d+)$/, view: stallView },
  { path: /^\/cart$/, view: cartView, role: 'customer' },
  { path: /^\/orders$/, view: ordersView, role: 'customer' },
  { path: /^\/orders\/(\d+)$/, view: ordersView, role: 'customer' },
  { path: /^\/vendor\/orders$/, view: vendorOrdersView, role: 'vendor' },
  { path: /^\/vendor\/menu$/, view: vendorMenuView, role: 'vendor' },
];

export const go = (path) => { location.hash = '#' + path; };
export const homeFor = (user) => (user?.role === 'vendor' ? '/vendor/orders' : '/');

// ------------------------------------------------------------ session
async function loadUser() {
  try {
    state.user = await get('/auth/me');
  } catch {
    state.user = null;   // 401: not logged in
  }
}

export async function refreshCartCount() {
  if (state.user?.role !== 'customer') {
    state.cartCount = 0;
  } else {
    try {
      state.cartCount = (await get('/cart')).count;
    } catch {
      /* keep the old number */
    }
  }
  const badge = document.querySelector('[data-cart-count]');
  if (badge) {
    badge.textContent = state.cartCount;
    badge.hidden = state.cartCount === 0;
  }
}

export function setCartCount(count) {
  state.cartCount = count;
  const badge = document.querySelector('[data-cart-count]');
  if (badge) {
    badge.textContent = count;
    badge.hidden = count === 0;
  }
}

export async function signedIn(user) {
  state.user = user;
  await refreshCartCount();
}

async function logout() {
  try {
    await post('/auth/logout');
  } finally {
    state.user = null;
    state.cartCount = 0;
    toast('You are logged out.');
    go('/');
    route();
  }
}

// The cookie ran out while the page was open: go to the login view.
onUnauthorized(() => {
  if (!state.user) return;
  state.user = null;
  toast('Your session ended. Please log in again.', 'error');
  go('/login');
});

// ------------------------------------------------------------ navigation bar
function renderNav(path) {
  const nav = document.getElementById('nav');
  const link = (href, label, ic, extra = '') => {
    const active = path === href || (href !== '/' && path.startsWith(href + '/'));
    return html`<a href="#${href}" class="nav-link${active ? ' active' : ''}" ${active ? html`aria-current="page"` : ''}>${icon(ic)}<span>${label}</span>${extra}</a>`;
  };
  const u = state.user;
  let links;
  if (!u) {
    links = [link('/', 'Stalls', 'store'), html`<a href="#/login" class="btn btn-primary btn-sm">Log in</a>`];
  } else if (u.role === 'customer') {
    links = [
      link('/', 'Stalls', 'store'),
      link('/cart', 'Cart', 'cart', html`<span class="count" data-cart-count ${state.cartCount ? '' : html`hidden`}>${state.cartCount}</span>`),
      link('/orders', 'My orders', 'receipt'),
    ];
  } else if (u.role === 'vendor') {
    links = [link('/vendor/orders', 'Order queue', 'list'), link('/vendor/menu', 'Menu', 'utensils'), link('/', 'Stalls', 'store')];
  } else {
    links = [link('/', 'Stalls', 'store')];
  }
  if (u) {
    links.push(html`
      <span class="who" title="${u.fullName}">${icon('user')}<span>${u.fullName.split(' ')[0]}</span></span>
      <button type="button" class="btn btn-ghost btn-icon" data-logout title="Log out" aria-label="Log out">${icon('logout')}</button>`);
  }
  nav.innerHTML = html`${links}`;
  nav.querySelector('[data-logout]')?.addEventListener('click', logout);
}

// ------------------------------------------------------------ router
let cleanup = null;
let navId = 0;

async function route() {
  const [path, queryString = ''] = (location.hash.replace(/^#/, '') || '/').split('?');
  const main = document.getElementById('app');
  const id = ++navId;

  if (typeof cleanup === 'function') cleanup();   // stop the last view's timers
  cleanup = null;

  const match = routes.map((r) => ({ r, m: r.path.exec(path) })).find((x) => x.m);
  renderNav(path);

  if (!match) {
    main.innerHTML = html`<div class="empty card"><h1>Page not found</h1><p class="muted">That page does not exist.</p><a class="btn btn-primary" href="#/">Go to stalls</a></div>`;
    return;
  }
  const { r, m } = match;
  if (r.role && !state.user) {
    go('/login?next=' + encodeURIComponent(path));
    return;
  }
  if (r.role && state.user.role !== r.role) {
    main.innerHTML = html`<div class="empty card"><h1>Not for this account</h1><p class="muted">This page is for ${r.role} accounts.</p><a class="btn btn-primary" href="#${homeFor(state.user)}">Go to my home page</a></div>`;
    return;
  }

  document.title = `${r.view.title ?? 'Campus Food'} · Campus Food`;
  const ctx = {
    state,
    params: m.slice(1),
    query: new URLSearchParams(queryString),
    alive: () => id === navId,         // false once the user has moved on
    go, homeFor, signedIn, refreshCartCount, setCartCount, renderNav: () => renderNav(path),
  };
  // A fresh element per view: its event listeners go away with it.
  const view = document.createElement('div');
  view.className = 'view';
  main.replaceChildren(view);
  try {
    const result = await r.view.render(view, ctx);
    if (id === navId) cleanup = result ?? null;
    else if (typeof result === 'function') result();
  } catch (error) {
    if (id === navId) renderError(view, error, route);
  }
  if (id === navId && document.activeElement === document.body) main.focus({ preventScroll: true });
}

window.addEventListener('hashchange', () => {
  window.scrollTo({ top: 0 });
  route();
});

await loadUser();
await refreshCartCount();
route();
