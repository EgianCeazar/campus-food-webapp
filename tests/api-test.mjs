// End-to-end test of the ASP.NET Core API (Node 18+, no packages).
// Run it against a LOCAL copy loaded with the sample data:
//   node tests/api-test.mjs                           (API on http://localhost:5284)
//   BASE=http://localhost:8090 node tests/api-test.mjs
// It places a real order at Night Owl 24/7 Kiosk (open all day) and adds,
// edits and removes a menu item, so use a database you can rebuild.
const BASE = process.env.BASE ?? 'http://localhost:5284';
const PASSWORD = process.env.SAMPLE_PASSWORD ?? 'Campus@2026';

let failed = 0, passed = 0;
function check(name, ok, info = '') {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${info}`); }
}

// A tiny client that keeps its own cookie, like one browser.
function client() {
  let cookie = '';
  return async function call(method, path, body) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: res.status, json, headers: res.headers };
  };
}

const anon = client();
const ana = client();
const marco = client();
const ben = client();

// ---------------------------------------------------------------- public
let r = await anon('GET', '/api/stalls');
check('GET /api/stalls -> 200 with 6 stalls', r.status === 200 && r.json.length === 6, JSON.stringify(r.json).slice(0, 100));
const owl = r.json.find(s => s.stallName.startsWith('Night Owl'));
check('Night Owl is open now', owl?.isOpenNow === true);

r = await anon('GET', `/api/stalls/${owl.vendorId}/menu`);
check('GET menu -> 200 with items', r.status === 200 && r.json.length > 0);
const coffee = r.json.find(i => i.itemName === 'Canned Coffee');
check('menu item has image URL', !!coffee?.imageUrl);

r = await anon('GET', '/api/stalls/9999');
check('GET unknown stall -> 404 JSON', r.status === 404 && r.json?.error);
r = await anon('GET', '/api/nope');
check('GET unknown API route -> 404 JSON', r.status === 404 && r.json?.error);
r = await anon('GET', `/api/stalls/${owl.vendorId}/gcash-qr`);
check('GET stall GCash QR -> 200 image', r.status === 200 && r.headers.get('content-type')?.startsWith('image/'));
r = await anon('GET', `/api/stalls/${owl.vendorId}/gcash-qr?download=true`);
check('QR download has a file name', /attachment;.*gcash-qr-night-owl/.test(r.headers.get('content-disposition') ?? ''));
r = await anon('GET', '/api/categories');
check('GET categories -> 200', r.status === 200 && r.json.length >= 5);

// ---------------------------------------------------------------- auth
r = await anon('GET', '/api/cart');
check('cart without login -> 401', r.status === 401);
r = await ana('POST', '/api/auth/login', { email: 'ana.reyes@email.com', password: 'wrong-password' });
check('wrong password -> 401', r.status === 401 && r.json.error === 'Wrong email or password.');
r = await ana('POST', '/api/auth/login', { email: 'nobody@email.com', password: 'whatever1' });
check('unknown email -> 401 (same message)', r.status === 401 && r.json.error === 'Wrong email or password.');
r = await ana('POST', '/api/auth/login', { email: 'not-an-email', password: 'x' });
check('invalid email format -> 400', r.status === 400);
r = await ana('POST', '/api/auth/login', { email: 'ana.reyes@email.com', password: PASSWORD });
check('Ana logs in -> 200', r.status === 200 && r.json.role === 'customer', JSON.stringify(r.json));
r = await ana('GET', '/api/auth/me');
check('GET /api/auth/me -> Ana', r.status === 200 && r.json.fullName === 'Ana Reyes');
r = await ana('GET', '/api/vendor/menu');
check('customer on vendor API -> 403', r.status === 403);

// ---------------------------------------------------------------- cart CRUD
for (const line of (await ana('GET', '/api/cart')).json.lines) {
  await ana('DELETE', `/api/cart/${line.itemId}`);
}
r = await ana('POST', '/api/cart', { itemId: coffee.itemId, quantity: 2 });
check('POST /api/cart (new line) -> 201', r.status === 201, JSON.stringify(r.json));
r = await ana('POST', '/api/cart', { itemId: coffee.itemId, quantity: 1 });
check('POST again (adds quantity) -> 200, qty 3', r.status === 200 && r.json.quantity === 3);
r = await ana('PUT', `/api/cart/${coffee.itemId}`, { quantity: 2 });
check('PUT /api/cart/{id} -> 200, qty 2', r.status === 200 && r.json.quantity === 2);
r = await ana('PUT', `/api/cart/${coffee.itemId}`, { quantity: 11 });
check('PUT quantity 11 -> 400', r.status === 400, JSON.stringify(r.json));
r = await ana('POST', '/api/cart', { itemId: coffee.itemId, quantity: 9 });
check('more than 10 of one item -> 400', r.status === 400 && /at most 10/.test(r.json.error));
r = await ana('POST', '/api/cart', { itemId: 999999, quantity: 1 });
check('unknown item -> 404', r.status === 404);
r = await ana('GET', '/api/cart');
check('GET /api/cart shows the line and total', r.status === 200 && r.json.count === 2 && Number(r.json.total) === 2 * Number(coffee.price));
r = await ana('DELETE', '/api/cart/999999');
check('DELETE item not in cart -> 404', r.status === 404);

// ---------------------------------------------------------------- checkout
const slots = (await ana('GET', `/api/stalls/${owl.vendorId}/pickup-slots`)).json;
check('pickup slots available', Array.isArray(slots) && slots.length > 0);
r = await ana('POST', '/api/orders', { vendorId: owl.vendorId, method: 'gcash', pickupTime: '2020-01-01T10:00:00' });
check('pickup in the past -> 400 from the database', r.status === 400 && /today/.test(r.json.error), JSON.stringify(r.json));
r = await ana('POST', '/api/orders', { vendorId: owl.vendorId, method: 'bitcoin', pickupTime: slots[0] });
check('bad payment method -> 400', r.status === 400);
r = await ana('POST', '/api/orders', { vendorId: owl.vendorId, method: 'gcash', pickupTime: slots[0] });
check('POST /api/orders (checkout) -> 201 + Location', r.status === 201 && r.json.orderId > 0 && !!r.headers.get('location'), JSON.stringify(r.json));
const orderId = r.json.orderId;
r = await ana('GET', '/api/cart');
check('cart is empty after checkout', r.json.count === 0);
r = await ana('GET', `/api/orders/${orderId}`);
check('GET /api/orders/{id} -> Pending GCash order', r.status === 200 && r.json.status === 'Pending' && r.json.paymentMethod === 'gcash' && r.json.lines.length === 1);
r = await ana('POST', `/api/orders/${orderId}/gcash`, { refNo: '123', payerMobile: '09171234567' });
check('short GCash ref -> 400', r.status === 400 && /13 digits/.test(r.json.error));
const ref = String(Date.now()).padStart(13, '7').slice(-13);
r = await ana('POST', `/api/orders/${orderId}/gcash`, { refNo: ref, payerMobile: '09171234567' });
check('POST /api/orders/{id}/gcash -> 200', r.status === 200, JSON.stringify(r.json));
r = await ana('GET', '/api/orders');
check('GET /api/orders lists it', r.status === 200 && r.json.some(o => o.orderId === orderId && o.gcashRefNo === ref));

// ---------------------------------------------------------------- vendor
r = await marco('POST', '/api/auth/login', { email: 'marco.garcia@email.com', password: PASSWORD });
check('Marco (vendor) logs in', r.status === 200 && r.json.vendorId === owl.vendorId, JSON.stringify(r.json));
r = await marco('POST', '/api/cart', { itemId: coffee.itemId, quantity: 1 });
check('vendor on customer cart API -> 403', r.status === 403);
r = await marco('GET', '/api/vendor/orders');
check('vendor queue has the new order with customer name', r.status === 200 && r.json.some(o => o.orderId === orderId && o.customerName === 'Ana Reyes'));
r = await marco('PATCH', `/api/vendor/orders/${orderId}/status`, { status: 'Completed' });
check('skip ahead to Completed -> 409 (trigger)', r.status === 409 && /Invalid status change/.test(r.json.error), JSON.stringify(r.json));
r = await marco('POST', `/api/vendor/orders/${orderId}/confirm-gcash`);
check('confirm GCash -> 200', r.status === 200, JSON.stringify(r.json));
for (const s of ['Preparing', 'Ready', 'Completed']) {
  r = await marco('PATCH', `/api/vendor/orders/${orderId}/status`, { status: s });
  check(`status -> ${s} -> 200`, r.status === 200, JSON.stringify(r.json));
}
r = await ana('GET', `/api/orders/${orderId}`);
check('customer sees Completed + Paid', r.json.status === 'Completed' && r.json.paymentStatus === 'Paid');

// Ben (another stall) cannot touch Marco's order
r = await ben('POST', '/api/auth/login', { email: 'ben.cruz@email.com', password: PASSWORD });
r = await ben('POST', `/api/vendor/orders/${orderId}/cancel`, { reason: 'x' });
check("another stall cannot cancel Marco's order", r.status >= 400 && r.status < 500, `${r.status} ${JSON.stringify(r.json)}`);

// ---------------------------------------------------------------- menu CRUD
const name = 'Test Turon ' + Date.now().toString().slice(-5);
r = await marco('POST', '/api/vendor/menu', { itemName: name, description: 'Banana roll', categoryId: 3, price: 25, dailyServings: 20, stockQty: 20, isAvailable: false });
check('POST /api/vendor/menu -> 201', r.status === 201 && r.json.itemName === name, JSON.stringify(r.json));
const newId = r.json.itemId;
check('new item saved as unavailable (false kept)', r.json.isAvailable === false);
r = await marco('POST', '/api/vendor/menu', { itemName: name.toUpperCase(), categoryId: 3, price: 25, dailyServings: 20, stockQty: 20, isAvailable: true });
check('duplicate name (any case) -> 409', r.status === 409);
r = await marco('POST', '/api/vendor/menu', { itemName: 'Free food', categoryId: 3, price: 0, dailyServings: 1, stockQty: 1, isAvailable: true });
check('price 0 -> 400', r.status === 400 && /Price/.test(r.json.error));
r = await marco('PUT', `/api/vendor/menu/${newId}`, { itemName: name, description: 'Banana roll with langka', categoryId: 3, price: 30, dailyServings: 20, stockQty: 15, isAvailable: true });
check('PUT /api/vendor/menu/{id} -> 200 with new price', r.status === 200 && Number(r.json.price) === 30 && r.json.isAvailable === true, JSON.stringify(r.json));
r = await ben('PUT', `/api/vendor/menu/${newId}`, { itemName: 'Hacked', categoryId: 3, price: 1, dailyServings: 1, stockQty: 1, isAvailable: true });
check("another stall cannot edit Marco's item -> 404", r.status === 404);
r = await anon('GET', `/api/stalls/${owl.vendorId}/menu`);
check('public menu shows the new item', r.json.some(i => i.itemId === newId && Number(i.price) === 30));
r = await marco('DELETE', `/api/vendor/menu/${newId}`);
check('DELETE /api/vendor/menu/{id} -> 204', r.status === 204);
r = await anon('GET', `/api/stalls/${owl.vendorId}/menu`);
check('removed item is gone from the menu', !r.json.some(i => i.itemId === newId));
r = await marco('DELETE', `/api/vendor/menu/${newId}`);
check('DELETE again -> 404', r.status === 404);

// ---------------------------------------------------------------- cash order + cancel
r = await ana('POST', '/api/cart', { itemId: coffee.itemId, quantity: 1 });
r = await ana('POST', '/api/orders', { vendorId: owl.vendorId, method: 'cash', pickupTime: slots[slots.length > 1 ? 1 : 0] });
check('cash checkout -> 201', r.status === 201, JSON.stringify(r.json));
const cashId = r.json.orderId;
r = await ana('POST', `/api/orders/${cashId}/cancel`, { reason: 'Changed my mind' });
check('customer cancels a Pending order -> 200', r.status === 200, JSON.stringify(r.json));
r = await ana('POST', `/api/orders/${cashId}/cancel`, {});
check('cancel twice -> 4xx', r.status >= 400 && r.status < 500, `${r.status}`);

// ---------------------------------------------------------------- page data (the website's screens)
r = await anon('GET', '/api/session');
check('session for a visitor -> no user', r.status === 200 && r.json.user === null);
r = await anon('GET', '/api/pages/home?q=silog');
check('home search -> dishes', r.status === 200 && r.json.results.length > 0);
r = await anon('GET', `/api/pages/stall/${owl.vendorId}`);
check('stall page -> stall + items', r.status === 200 && r.json.stall.vendor_id === owl.vendorId && r.json.items.length > 0);
r = await anon('GET', '/api/pages/checkout');
check('checkout without login -> 401', r.status === 401);
r = await ana('GET', '/api/session');
check('session for Ana -> customer', r.json.user?.role === 'customer');
r = await ana('GET', '/api/pages/checkout');
check('checkout page -> 200', r.status === 200 && Array.isArray(r.json.lines));
r = await ana('GET', `/api/pages/order/${cashId}`);
check('order page for its customer -> 200', r.status === 200 && r.json.isOwner === true);
r = await ben('GET', `/api/pages/order/${cashId}`);
check('another stall cannot open the order -> 404', r.status === 404);
r = await ana('GET', '/api/pages/orders?show=past');
check('my past orders -> 200', r.status === 200 && r.json.orders.length > 0);
r = await ana('GET', '/api/vendor/queue');
check('customer cannot open the stall queue -> 403', r.status === 403);
r = await marco('GET', '/api/vendor/queue');
check('stall queue -> 200', r.status === 200 && Array.isArray(r.json.queue));
r = await marco('GET', '/api/status?scope=vendor');
check('stall live status has the latest order', r.status === 200 && typeof r.json.latest === 'number');
r = await marco('GET', '/api/vendor/sales?range=30');
check('sales report -> 200', r.status === 200 && r.json.range === '30');
r = await marco('GET', '/api/vendor/history?export=csv');
check('order history CSV', r.status === 200 && r.headers.get('content-type')?.startsWith('text/csv'));
r = await marco('GET', '/api/admin/dashboard');
check('stall owner cannot open the admin dashboard -> 403', r.status === 403);
r = await anon('GET', '/vendor/sales');
check('website page address -> index.html', r.status === 200 && String(r.json).includes('<!DOCTYPE html>'));

// ---------------------------------------------------------------- logout
r = await ana('POST', '/api/auth/logout');
check('logout -> 204', r.status === 204);
r = await ana('GET', '/api/cart');
check('after logout -> 401', r.status === 401);

console.log(`\nSUMMARY: ${failed} FAIL of ${passed + failed}`);
process.exit(failed ? 1 : 0);
