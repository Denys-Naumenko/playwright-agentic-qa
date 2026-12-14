import { test as base, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { InventoryPage } from '../pages/InventoryPage';
import { CheckoutPage } from '../pages/CheckoutPage';
import { users } from './users';

type Fixtures = {
  loginPage: LoginPage;
  inventory: InventoryPage;
  checkout: CheckoutPage;
  /** Logged in as standard_user, on the inventory page. */
  loggedIn: InventoryPage;
};

export const test = base.extend<Fixtures>({
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  inventory: async ({ page }, use) => use(new InventoryPage(page)),
  checkout: async ({ page }, use) => use(new CheckoutPage(page)),
  loggedIn: async ({ loginPage, inventory }, use) => {
    await loginPage.open();
    await loginPage.login(users.standard);
    await inventory.expectLoaded();
    await use(inventory);
  },
});
export { expect };
