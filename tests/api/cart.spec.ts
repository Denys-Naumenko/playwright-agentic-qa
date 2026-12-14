import { test, expect } from '@playwright/test';
import { customer } from '../../fixtures/users';

// Contract source: mock-api/server.js
test.describe('cart API', () => {
  test('list products', async ({ request }) => {
    const res = await request.get('/products');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 1, price: 29.99 })]),
    );
  });

  test('add item computes subtotal, tax and total', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    const res = await request.post(`/carts/${cart.id}/items`, { data: { productId: 1, qty: 2 } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ subtotal: 59.98, tax: 4.8, total: 64.78 });
  });

  test('out of stock returns 409', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    const res = await request.post(`/carts/${cart.id}/items`, { data: { productId: 2, qty: 1 } });
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: 'out_of_stock' });
  });

  test('invalid qty returns 400', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    const res = await request.post(`/carts/${cart.id}/items`, { data: { productId: 1, qty: 0 } });
    expect(res.status()).toBe(400);
  });
});

test.describe('checkout API', () => {
  test('empty cart cannot be checked out', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    const res = await request.post(`/carts/${cart.id}/checkout`, { data: customer });
    expect(res.status()).toBe(422);
  });

  test('checkout creates order and closes cart', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    await request.post(`/carts/${cart.id}/items`, { data: { productId: 3, qty: 1 } });
    const res = await request.post(`/carts/${cart.id}/checkout`, { data: customer });
    expect(res.status()).toBe(201);
    expect(await res.json()).toMatchObject({ status: 'confirmed', total: 17.27 });
    expect((await request.get(`/carts/${cart.id}`)).status()).toBe(404);
  });

  test('missing customer info returns 400', async ({ request }) => {
    const cart = await (await request.post('/carts')).json();
    await request.post(`/carts/${cart.id}/items`, { data: { productId: 3, qty: 1 } });
    const res = await request.post(`/carts/${cart.id}/checkout`, { data: { firstName: 'A' } });
    expect(res.status()).toBe(400);
  });
});
