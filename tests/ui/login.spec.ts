import { test, expect } from '../../fixtures/test';
import { users } from '../../fixtures/users';

test.describe('login', () => {
  test('standard user lands on products', async ({ loginPage, inventory, page }) => {
    await loginPage.open();
    await loginPage.login(users.standard);
    await inventory.expectLoaded();
    await expect(page).toHaveURL(/inventory\.html/);
  });

  test('locked out user sees an error', async ({ loginPage }) => {
    await loginPage.open();
    await loginPage.login(users.locked);
    await loginPage.expectError('Sorry, this user has been locked out.');
  });
});
