// api.js: the only place that calls fetch(). Every request goes to the
// ASP.NET Core API under /api, sends and receives JSON, and turns an error
// answer ({ "error": "..." } with a 4xx/5xx status) into an ApiError.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let inFlight = 0;
const listeners = { unauthorized: [] };

/** Call fn() when the server says we are no longer logged in (401). */
export function onUnauthorized(fn) {
  listeners.unauthorized.push(fn);
}

// The thin bar at the top of the page shows while any request is running.
function setLoading(delta) {
  inFlight += delta;
  document.getElementById('progress')?.classList.toggle('active', inFlight > 0);
}

/**
 * api('POST', '/cart', { itemId: 3, quantity: 1 })  ->  parsed JSON (or null for 204)
 * Throws ApiError(status, message) for any non-2xx answer or a network failure.
 */
export async function api(method, path, body) {
  const options = {
    method,
    headers: { Accept: 'application/json' },
    credentials: 'same-origin', // send the HttpOnly login cookie
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  setLoading(+1);
  let response;
  try {
    response = await fetch('/api' + path, options);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  } finally {
    setLoading(-1);
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/me' && path !== '/auth/login') {
      listeners.unauthorized.forEach((fn) => fn());
    }
    throw new ApiError(response.status, data?.error ?? `Request failed (${response.status}).`);
  }
  return data;
}

export const get = (path) => api('GET', path);
export const post = (path, body = {}) => api('POST', path, body);
export const put = (path, body) => api('PUT', path, body);
export const patch = (path, body) => api('PATCH', path, body);
export const del = (path) => api('DELETE', path);
