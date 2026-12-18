// Small helpers used everywhere: escaping, money, Manila-time dates and the API client.

/** Escape for HTML. Every value that goes into a page goes through this. */
export function e(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function peso(amount) {
  const n = Number(amount) || 0;
  return '₱' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function plural(n, word, many = word + 's') {
  return Number(n) === 1 ? word : many;
}

// ------------------------------------------------------------------ time
// The database keeps every time as Manila wall-clock time ("2026-12-18T12:30:00").
// They are read as if they were UTC, so arithmetic and formatting never depend
// on the visitor's own time zone. The server's clock comes with each page.

let serverNow = null;   // ms, Manila wall clock read as UTC
let fetchedAt = 0;

export function setClock(stamp) {
  if (stamp) {
    serverNow = parse(stamp);
    fetchedAt = Date.now();
  }
}

/** Now, in Manila wall-clock ms. */
export function now() {
  return serverNow === null ? Date.now() + 8 * 3600e3 : serverNow + (Date.now() - fetchedAt);
}

/** "2026-12-18", "2026-12-18T12:30:00", "2026-12-18 12:30" or "12:30:00" (today) -> ms. */
export function parse(s) {
  if (s === null || s === undefined || s === '') return NaN;
  if (typeof s === 'number') return s;
  const t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (t) {
    const d = new Date(now());
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +t[1], +t[2], +(t[3] || 0));
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : NaN;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** PHP-style date format: Y m d j n F M l D g G H i s A. */
export function fmt(pattern, when = now()) {
  const d = new Date(typeof when === 'number' ? when : parse(when));
  if (isNaN(d)) return '';
  const h = d.getUTCHours();
  const two = (n) => String(n).padStart(2, '0');
  const map = {
    Y: d.getUTCFullYear(), m: two(d.getUTCMonth() + 1), n: d.getUTCMonth() + 1, d: two(d.getUTCDate()), j: d.getUTCDate(),
    F: MONTHS[d.getUTCMonth()], M: MONTHS[d.getUTCMonth()].slice(0, 3),
    l: DAYS[d.getUTCDay()], D: DAYS[d.getUTCDay()].slice(0, 3),
    g: h % 12 || 12, G: h, H: two(h), i: two(d.getUTCMinutes()), s: two(d.getUTCSeconds()), A: h < 12 ? 'AM' : 'PM',
  };
  let out = '';
  for (const c of pattern) out += c in map ? map[c] : c;
  return out;
}

export const today = () => fmt('Y-m-d');
export const fmtTime = (s) => (s ? fmt('g:i A', s) : '');

export function fmtDatetime(s) {
  if (!s) return '';
  return fmt('Y-m-d', s) === today() ? 'Today ' + fmt('g:i A', s) : fmt('M j, g:i A', s);
}

export function fmtHours(opens, closes) {
  if (opens === '00:00:00' && closes >= '23:59:00') return 'Open 24 hours';
  return fmtTime(opens) + ' – ' + fmtTime(closes);
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/);
  const first = (parts[0] || '').charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

// ------------------------------------------------------------------ API

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Call the API. Answers are JSON; errors come as { error } and are thrown as ApiError. */
export async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }
  if (!res.ok) {
    throw new ApiError(res.status, (data && data.error) || (res.status === 429 ? 'Too many tries. Please wait a minute.' : 'Something went wrong. Please try again.'));
  }
  if (data && data.now) setClock(data.now);
  return data;
}

/** Query string from an object, leaving out empty values. */
export function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== '' && v !== null && v !== undefined) p.set(k, v);
  }
  const s = p.toString();
  return s ? '?' + s : '';
}
