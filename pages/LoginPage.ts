import { expect, type Page } from '@playwright/test';

export class LoginPage {
  constructor(private readonly page: Page) {}
  readonly username = () => this.page.getByTestId('username');
  readonly password = () => this.page.getByTestId('password');
  readonly submit = () => this.page.getByTestId('login-button');
  readonly error = () => this.page.getByTestId('error');

  async open() { await this.page.goto('/'); }
  async login(user: { username: string; password: string }) {
    await this.username().fill(user.username);
    await this.password().fill(user.password);
    await this.submit().click();
  }
  async expectError(text: string | RegExp) { await expect(this.error()).toContainText(text); }
}
