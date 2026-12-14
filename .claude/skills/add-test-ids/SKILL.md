---
name: add-test-ids
description: Propose stable data-test attributes for a React component so tests stop depending on CSS or text. Use when a needed element has no data-test, or when asked to make a component testable.
---

# add-test-ids

## Steps
1. Read the component and list the elements a test interacts with or asserts on: inputs, buttons, links, error messages, list items, totals, status labels.
2. Skip elements that already have a unique accessible role and name (`getByRole('button', { name: 'Checkout' })` is fine).
3. Name ids in kebab-case by meaning, not by look: `checkout-button`, not `blue-btn`. For list items, use a stable key: `` data-test={`cart-item-${item.sku}`} ``. Never use array index.
4. Keep ids out of production bundles only if the team asked for it (e.g. a babel plugin that strips `data-test`); otherwise leave them in.
5. Output a diff for the component and the matching page object methods. Do not commit product code; the human or the dev team applies it.

## Example
```tsx
// before
<button className="btn primary" onClick={pay}>Pay</button>
<span className="total">{formatMoney(total)}</span>

// after
<button className="btn primary" onClick={pay} data-test="pay-button">Pay</button>
<span className="total" data-test="order-total">{formatMoney(total)}</span>
```
```ts
readonly payButton = () => this.page.getByTestId('pay-button');
readonly orderTotal = () => this.page.getByTestId('order-total');
```
