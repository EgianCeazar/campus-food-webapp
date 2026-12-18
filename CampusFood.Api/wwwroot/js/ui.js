// ui.js: small helpers shared by the views: safe HTML templates, number and
// time formats, toasts, a confirm dialog, button loading states, and form
// validation messages.

// ------------------------------------------------------------ safe HTML
// html`<p>${name}</p>` escapes every value, so text from the database can
// never become HTML or script (XSS). raw() marks HTML we built ourselves.
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

class SafeHtml {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
export const raw = (text) => new SafeHtml(text);

function toHtml(value) {
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(toHtml).join('');
  if (value === null || value === undefined || value === false) return '';
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += toHtml(v) + strings[i + 1]; });
  return new SafeHtml(out);
}

// ------------------------------------------------------------ formats
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
export const money = (n) => peso.format(Number(n));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Times come from the database in Manila time without a time zone
// ("2026-12-18T14:20:00" or "14:20:00"), so they are read as text and never
// shifted to the browser's own time zone.
export function fmtTime(value) {
  const m = /(\d{2}):(\d{2})(?::\d{2})?$/.exec(String(value).split('T').pop().split('.')[0]);
  if (!m) return '';
  let hour = Number(m[1]);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${m[2]} ${ampm}`;
}

export function fmtDateTime(value) {
  const [date] = String(value).split('T');
  const [, month, day] = date.split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}, ${fmtTime(value)}`;
}

/** "2026-12-18T14:20:00" + 15 minutes, still as Manila wall-clock text. */
export function addMinutes(value, minutes) {
  const [d, t] = String(value).split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, s] = t.split(':').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, da, h, mi + minutes, Math.floor(s || 0)));
  return dt.toISOString().slice(0, 19);
}

// ------------------------------------------------------------ icons
const ICONS = {
  cart: '<path d="M3 4h2l2.4 10.2a1.5 1.5 0 0 0 1.5 1.1h8.3a1.5 1.5 0 0 0 1.4-1l2-6.3H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  store: '<path d="M4 9.5V20h16V9.5M3 9.5l1.5-5h15l1.5 5zM3 9.5a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M10 20v-5h4v5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  utensils: '<path d="M7 3v8m-2.5-8v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.2 0-3.5 2.5-3.5 6v4H17"/>',
  logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  alert: '<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
  download: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 20h14"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
};
export const icon = (name, cls = '') =>
  raw(`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`);

// ------------------------------------------------------------ status badges
const STATUS_CLASS = {
  Pending: 'badge-amber', Preparing: 'badge-blue', Ready: 'badge-green',
  Completed: 'badge-gray', Cancelled: 'badge-red', Unclaimed: 'badge-red',
};
export const statusBadge = (status) => html`<span class="badge ${STATUS_CLASS[status] ?? 'badge-gray'}">${status}</span>`;

// ------------------------------------------------------------ page states
export const loadingState = (label = 'Loading…') =>
  html`<div class="state" role="status"><span class="spinner"></span>${label}</div>`;

export const skeletonCards = (count = 6) =>
  html`<div class="grid-cards" aria-hidden="true">${Array.from({ length: count }, () => raw('<div class="card skeleton"></div>'))}</div>`;

export const emptyState = (title, text, action = '') =>
  html`<div class="empty card"><h2>${title}</h2><p class="muted">${text}</p>${action}</div>`;

/** Shows an error with a "Try again" button that calls retry(). */
export function renderError(root, error, retry) {
  root.innerHTML = html`
    <div class="empty card error-state" role="alert">
      ${icon('alert', 'icon-lg')}
      <h2>Something went wrong</h2>
      <p class="muted">${error?.message ?? 'Please try again.'}</p>
      ${retry ? html`<button class="btn btn-primary" type="button" data-retry>${icon('refresh')} Try again</button>` : ''}
    </div>`;
  root.querySelector('[data-retry]')?.addEventListener('click', retry);
}

// ------------------------------------------------------------ toasts
export function toast(message, type = 'success') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = html`${icon(type === 'error' ? 'alert' : 'check')}<span>${message}</span>`;
  box.append(el);
  setTimeout(() => el.classList.add('leaving'), 3800);
  setTimeout(() => el.remove(), 4200);
}

// ------------------------------------------------------------ confirm dialog
export function confirmDialog(message, { title = 'Are you sure?', confirmLabel = 'Yes', danger = true } = {}) {
  const dialog = document.getElementById('confirm-dialog');
  dialog.querySelector('#confirm-title').textContent = title;
  dialog.querySelector('#confirm-message').textContent = message;
  const ok = dialog.querySelector('#confirm-ok');
  ok.textContent = confirmLabel;
  ok.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

// ------------------------------------------------------------ busy buttons
/** Disables the button and shows a spinner while task() runs. */
export async function withBusy(button, label, task) {
  const original = button.innerHTML;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.innerHTML = html`<span class="spinner spinner-sm"></span>${label}`;
  try {
    return await task();
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.innerHTML = original;
    }
  }
}

// ------------------------------------------------------------ form validation
/**
 * Checks a form against simple rules and shows the message under each field.
 * rules = { email: [v => v ? '' : 'Enter your email.', ...], ... }
 * Returns the form's values when every rule passes, or null.
 */
export function validateForm(form, rules) {
  const values = Object.fromEntries(new FormData(form).entries());
  let firstBad = null;
  for (const [name, checks] of Object.entries(rules)) {
    const input = form.elements[name];
    const value = typeof values[name] === 'string' ? values[name].trim() : values[name];
    const message = checks.map((check) => check(value ?? '', values)).find(Boolean) ?? '';
    setFieldError(input, message);
    if (message && !firstBad) firstBad = input;
  }
  if (firstBad) {
    firstBad.focus();
    return null;
  }
  return values;
}

export function setFieldError(input, message) {
  if (!input) return;
  const field = input.closest('.field');
  let note = field?.querySelector('.field-error');
  if (!note && field) {
    note = document.createElement('p');
    note.className = 'field-error';
    note.id = `${input.id}-error`;
    field.append(note);
  }
  if (note) note.textContent = message;
  input.toggleAttribute('aria-invalid', Boolean(message));
  if (message) input.setAttribute('aria-describedby', `${input.id}-error`);
}

// Common rules
export const required = (message) => (v) => (v === '' ? message : '');
export const pattern = (regex, message) => (v) => (v !== '' && !regex.test(v) ? message : '');
export const isEmail = pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.');
