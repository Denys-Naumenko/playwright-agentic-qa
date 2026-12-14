---
name: review-test
description: Review a Playwright test change against the project checklist. Use before merging a test, or when asked to "review this test".
---

# review-test

Go through every item. Report each failed item as `file:line - item - suggested fix`. End with a verdict: approve, request changes, or needs human.

## Checklist
1. **Intent**: the title states the expected outcome; the test checks that outcome, not just that steps ran.
2. **Assertions**: at least one meaningful assertion on business state (text, count, total, status code, response body). No assertion-free tests.
3. **Selectors**: only `getByTestId`/`getByRole`. No CSS, XPath, `nth()` on generic nodes, text that is likely to change.
4. **Waits**: web-first assertions only. No sleeps, `networkidle`, `force: true`.
5. **Reuse**: uses fixtures and page objects; no duplicated login or setup; no hardcoded credentials.
6. **Independence**: no order dependency, own data, safe under `fullyParallel`.
7. **API tests**: status code and body both asserted; error branches match the handler source; no assertions on fields the handler does not return.
8. **Scope**: one behavior per test; no unrelated changes in the diff.
9. **Evidence**: author ran `--repeat-each=3` (or more) and guardrails; output attached.
10. **Hallucination check**: every `data-test` value, URL, product name and expected text exists in the app or handler. Verify a sample with the Playwright MCP or by reading the source.
