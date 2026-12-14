import { expect, type Page } from '@playwright/test';

export class CheckoutPage {
  constructor(private readonly page: Page) {}
  readonly cartItems = () => this.page.getByTestId('inventory-item');
  readonly itemTotal = () => this.page.getByTestId('subtotal-label');
  readonly complete = () => this.page.getByTestId('complete-header');

  async startFromCart() { await this.page.getByTestId('checkout').click(); }
  async fillCustomer(c: { firstName: string; lastName: string; postalCode: string }) {
    await this.page.getByTestId('firstName').fill(c.firstName);
    await this.page.getByTestId('lastName').fill(c.lastName);
    await this.page.getByTestId('postalCode').fill(c.postalCode);
    await this.page.getByTestId('continue').click();
  }
  async finish() { await this.page.getByTestId('finish').click(); }
  async expectComplete() { await expect(this.complete()).toHaveText('Thank you for your order!'); }
}
