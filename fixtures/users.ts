// Public demo credentials published on https://www.saucedemo.com login page.
export const users = {
  standard: { username: 'standard_user', password: 'secret_sauce' },
  locked: { username: 'locked_out_user', password: 'secret_sauce' },
} as const;

export const customer = { firstName: 'Test', lastName: 'Buyer', postalCode: '01001' };
