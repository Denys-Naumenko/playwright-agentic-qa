---
name: write-test
description: Turn a user story or acceptance criteria into a Playwright test that uses the existing page objects and fixtures. Use when asked to "write a test", "cover this story", "add a test for".
---

# write-test

## Inputs
A user story or acceptance criteria. If the scenario is ambiguous (which user, which product, expected text), list the open questions and stop.

## Steps
1. Read `CLAUDE.md`, `fixtures/test.ts`, `fixtures/users.ts` and the page objects the story touches.
2. For API stories, read `mock-api/server.js` (or the real handler) and note every status code and error body the endpoint returns. Test the happy path plus each documented error branch that the story mentions.
3. For UI stories, explore the screen with the Playwright MCP (`browser_navigate`, `browser_snapshot`) and collect the `data-test` values you need. Do not guess them.
4. If a needed element has no `data-test`, run the `add-test-ids` skill and stop. Never fall back to CSS or XPath.
5. Reuse page object methods. Add a new method to a page object only when no existing one fits; keep it one action or one assertion.
6. Write one `test()` per acceptance criterion. Title = expected outcome ("locked out user sees an error").
7. Assert with web-first assertions. No sleeps.
8. Run: `npm run lint && npm run guardrails && npx playwright test <file> --repeat-each=3`. Fix until green.
9. Hand off to the `test-reviewer` agent with: story, files changed, run output.

## Output
Changed files, the command output, and a short mapping: acceptance criterion -> test title.
