# Project rules for coding agents

This repo is a Playwright + TypeScript test framework for an e-commerce checkout.
UI target: https://www.saucedemo.com (public demo). API target: `mock-api/server.js` (local, started by Playwright `webServer`).

## Layout
- `pages/` page objects. One class per screen. Locators are methods, actions are async methods, assertions start with `expect`.
- `fixtures/test.ts` the only `test` UI specs import. Use `loggedIn` instead of repeating login steps.
- `fixtures/users.ts` test data. Never hardcode credentials in specs.
- `tests/ui/`, `tests/api/` specs. API specs import `test` from `@playwright/test` and use `request`.
- `mock-api/server.js` source of truth for API behavior. Read it before writing an API test; assert the real status codes and error bodies it returns.

## Hard rules (enforced by `npm run guardrails` and `forbidOnly`)
1. Selectors: `getByTestId()` (reads `data-test`) or `getByRole()` with an accessible name. No CSS, no XPath, no `nth()` on generic elements.
2. No `waitForTimeout`, no `setTimeout` or timer-module sleeps, no `retries` in a spec, no `networkidle`, no `force: true`. Wait for a state with web-first assertions (`await expect(locator).toHaveText(...)`).
3. No `test.only`. No `test.skip` without a linked issue in the same line.
4. Each test is independent: own data, no order dependency, no shared mutable state.
5. One behavior per test; the title states the expected outcome.
6. If an element has no `data-test`, do not invent a selector. Propose the attribute with the `add-test-ids` skill and stop.

## Definition of done for a test change
`npm run lint && npm run guardrails && npx playwright test <file> --repeat-each=3` all green, then hand off to the `test-reviewer` agent.

## Workflow
Explore with the Playwright MCP (`.mcp.json`) -> author with `write-test` -> local checks -> `test-reviewer` agent -> human review in PR.
Flaky test: `fix-flaky`. Review: `review-test`. Missing ids: `add-test-ids`.
