---
name: fix-flaky
description: Diagnose and fix a flaky Playwright test from its trace and failure output. Use when a test fails intermittently, passes on retry, or is reported as flaky.
---

# fix-flaky

## Rule zero
Never add `waitForTimeout`, `setTimeout`, longer global timeouts or extra retries as the fix. Guardrails reject them. A retry that passes is a symptom, not a fix.

## Steps
1. Reproduce: `npx playwright test <file> -g "<title>" --repeat-each=20 --workers=4`. Record failures out of 20.
2. Open the trace of a failed run: `npx playwright show-trace test-results/<dir>/trace.zip`. Read the action log, the DOM snapshot before the failing step, network and console.
3. Classify the cause (pick one, write it down):
   - **selector**: locator matches 0 or more than 1 element, or depends on text/order that changes.
   - **timing**: action ran before the UI reached the state (animation, re-render, async load).
   - **data**: tests share or depend on data another test changes; non-unique test data.
   - **environment**: external service, rate limit, slow CI machine.
   - **product bug**: the app really behaves inconsistently. Do not hide it in the test; report it.
4. Fix by class:
   - selector -> `getByTestId`/`getByRole`; if no stable attribute exists, run `add-test-ids`.
   - timing -> wait for the state: `await expect(locator).toBeVisible()/toHaveText()`, `page.waitForResponse(...)` tied to the action, `expect.poll` for non-DOM state.
   - data -> unique data per test, create it in a fixture, clean up in fixture teardown.
   - environment -> mock the dependency with `page.route` or the local mock API; flag it if it cannot be mocked.
   - product bug -> leave the test failing or mark `test.fail()` with an issue link; tell the human.
5. Verify: same `--repeat-each=20` command, 20/20 green, plus `npm run guardrails`.

## Output
Cause class, evidence from the trace (step and what the DOM showed), the diff, before/after pass counts.
