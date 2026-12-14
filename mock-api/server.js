// Tiny e-commerce mock API (no dependencies). Read this file to write accurate API tests.
const http = require('node:http');

const products = [
  { id: 1, name: 'Sauce Labs Backpack', price: 29.99, stock: 5 },
  { id: 2, name: 'Sauce Labs Bike Light', price: 9.99, stock: 0 },
  { id: 3, name: 'Sauce Labs Bolt T-Shirt', price: 15.99, stock: 10 },
];
const carts = new Map(); // cartId -> { id, items: [{ productId, qty }] }
const orders = new Map();
let seq = 0;
const TAX_RATE = 0.08;

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve(null); } });
  });
}
function totals(cart) {
  const subtotal = cart.items.reduce((s, i) => s + products.find((p) => p.id === i.productId).price * i.qty, 0);
  const tax = Math.round(subtotal * TAX_RATE * 100) / 100;
  return { subtotal: Math.round(subtotal * 100) / 100, tax, total: Math.round((subtotal + tax) * 100) / 100 };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && url.pathname === '/products') return send(res, 200, products);
  if (req.method === 'GET' && parts[0] === 'products' && parts.length === 2) {
    const p = products.find((x) => x.id === Number(parts[1]));
    return p ? send(res, 200, p) : send(res, 404, { error: 'product_not_found' });
  }
  if (req.method === 'POST' && url.pathname === '/carts') {
    const cart = { id: `c${++seq}`, items: [] };
    carts.set(cart.id, cart);
    return send(res, 201, cart);
  }
  if (parts[0] === 'carts' && parts.length >= 2) {
    const cart = carts.get(parts[1]);
    if (!cart) return send(res, 404, { error: 'cart_not_found' });
    if (req.method === 'GET' && parts.length === 2) return send(res, 200, { ...cart, ...totals(cart) });
    if (req.method === 'POST' && parts[2] === 'items') {
      const body = await readJson(req);
      if (!body || !Number.isInteger(body.productId) || !Number.isInteger(body.qty) || body.qty < 1)
        return send(res, 400, { error: 'invalid_body' });
      const p = products.find((x) => x.id === body.productId);
      if (!p) return send(res, 404, { error: 'product_not_found' });
      const existing = cart.items.find((i) => i.productId === p.id);
      const newQty = (existing?.qty ?? 0) + body.qty;
      if (newQty > p.stock) return send(res, 409, { error: 'out_of_stock' });
      if (existing) existing.qty = newQty; else cart.items.push({ productId: p.id, qty: body.qty });
      return send(res, 200, { ...cart, ...totals(cart) });
    }
    if (req.method === 'POST' && parts[2] === 'checkout') {
      const body = await readJson(req);
      if (cart.items.length === 0) return send(res, 422, { error: 'cart_empty' });
      if (!body || !body.firstName || !body.lastName || !body.postalCode)
        return send(res, 400, { error: 'missing_customer_info' });
      const order = { id: `o${++seq}`, cartId: cart.id, status: 'confirmed', ...totals(cart) };
      orders.set(order.id, order);
      carts.delete(cart.id);
      return send(res, 201, order);
    }
  }
  send(res, 404, { error: 'not_found' });
});

const port = Number(process.env.PORT ?? 3100);
server.listen(port, () => console.log(`mock-api on http://localhost:${port}`));
