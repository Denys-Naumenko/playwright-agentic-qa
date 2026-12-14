import { test, expect } from '../../fixtures/test';
import { customer } from '../../fixtures/users';

test.describe('cart and checkout', () => {
  test('add two items updates cart badge', async ({ loggedIn }) => {
    await loggedIn.addToCart('sauce-labs-backpack');
    await loggedIn.addToCart('sauce-labs-bike-light');
    await loggedIn.expectCartCount(2);
  });

  test('checkout one item end to end', async ({ loggedIn, checkout }) => {
    await loggedIn.addToCart('sauce-labs-backpack');
    await loggedIn.openCart();
    await expect(checkout.cartItems()).toHaveCount(1);
    await checkout.startFromCart();
    await checkout.fillCustomer(customer);
    await expect(checkout.itemTotal()).toHaveText('Item total: $29.99');
    await checkout.finish();
    await checkout.expectComplete();
  });
});
