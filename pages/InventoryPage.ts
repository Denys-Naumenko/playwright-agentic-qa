import { expect, type Page } from '@playwright/test';

export class InventoryPage {
  constructor(private readonly page: Page) {}
  readonly title = () => this.page.getByTestId('title');
  readonly cartBadge = () => this.page.getByTestId('shopping-cart-badge');
  readonly cartLink = () => this.page.getByTestId('shopping-cart-link');

  /** slug: product name in kebab case, e.g. "sauce-labs-backpack" */
  async addToCart(slug: string) { await this.page.getByTestId(`add-to-cart-${slug}`).click(); }
  async expectLoaded() { await expect(this.title()).toHaveText('Products'); }
  async expectCartCount(n: number) { await expect(this.cartBadge()).toHaveText(String(n)); }
  async openCart() { await this.cartLink().click(); }
}
