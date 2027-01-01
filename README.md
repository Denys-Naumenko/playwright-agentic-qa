# playwright-agentic-qa

A Playwright + TypeScript test framework for an e-commerce checkout, with an agentic layer that lets coding agents (Claude Code, Cursor, Copilot) write and maintain tests without degrading the suite.

## Problem

Agents write tests fast, and they write bad tests fast: CSS selectors copied from devtools, `waitForTimeout` to make things pass, invented `data-test` values, API assertions that do not match the handler. This repo shows the setup that keeps that out: project rules, task skills, machine guardrails, and an independent reviewer agent before a human sees the PR.

## The loop

```mermaid
flowchart LR
    S[User story] --> E[Explore app<br/>Playwright MCP]
    E --> A[Author agent<br/>write-test skill]
    A --> G{Checks<br/>tsc + guardrails<br/>repeat-each=3}
    G -- fail --> A
    G -- pass --> R[test-reviewer agent<br/>review-test checklist]
    R -- request changes --> A
    R -- approve / needs human --> H[Human PR review]
    H --> CI[CI: lint, guardrails, tests]
    CI -- flaky --> F[fix-flaky skill<br/>trace -> cause -> fix]
    F --> G
```

## What is inside

| Path | Purpose |
|---|---|
| `tests/ui/` | Login, cart, checkout on saucedemo.com |
| `tests/api/` | Cart and checkout API tests against the local mock |
| `pages/`, `fixtures/` | Page objects, `loggedIn` fixture, test data |
| `mock-api/server.js` | Dependency-free Node mock API; the agent reads it to write accurate API tests |
| `playwright.config.ts` | `data-test` as test id, retries, trace on failure, HTML report, `forbidOnly` |
| `scripts/guardrails.js` | Fails on `waitForTimeout`, sleeps, timer modules, `retries` in a spec, `.only`, CSS/XPath locators, `force: true`, `networkidle` |
| `.githooks/pre-commit` | tsc + guardrails before each commit |
| `.github/workflows/ci.yml` | lint, guardrails, repair gate tests, tests, report artifact |
| `repair/`, `demo/`, `docs/repair-run/` | Repair loop, its seeded flaky test, evidence of one run |
| `CLAUDE.md` | Project rules for agents |
| `.claude/skills/` | `write-test`, `fix-flaky`, `review-test`, `add-test-ids` |
| `.claude/agents/test-reviewer.md` | Read-only reviewer agent |
| `.mcp.json` | Playwright MCP for exploring the app before writing a test |

## Run

```bash
npm install
npx playwright install chromium
npm run check          # tsc + guardrails + all tests
npm run test:api       # API only, no internet needed
npx playwright show-report
```

## Repair loop (step 1: one broken test)

`repair/run.js` takes a red test and prepares a checked fix for human PR review. The script owns the order of steps and every gate. A model only diagnoses and edits, and a second model call with a fresh, read-only context reviews the diff without being given the fixer's notes. Nothing is pushed or merged.

```bash
npm run repair -- --spec tests/api/unknown-cart.spec.ts --project api \
  --title "unknown cart is rejected with 404 by every cart endpoint" \
  --seed demo/unknown-cart.patch     # adds a flaky demo test, in the run's own worktree only
npm run repair -- --resume <run id>  # continue an interrupted run
npm run test:repair                  # known bad fixes must be rejected; scripted stub, no model
```

Path: intake (20 repeats, stops if the test is not red) -> fix -> gates -> review -> report. Each step writes a file to `.repair/runs/<id>/`. Set `REPAIR_FIXER_MODEL` and `REPAIR_REVIEWER_MODEL` to choose the models and have them recorded.

| Gate | Rejects |
|---|---|
| folders | changes outside `tests/`, `pages/`, `fixtures/` |
| tsc, guardrails | type errors; sleeps, timer modules, `retries` in a spec, and the other banned patterns |
| sources | `test`, `expect`, `request` or `page` that are not Playwright's own; new modules; patched or overridden fixtures |
| integrity | the test disabled, or an original assertion whose text or surrounding block changed |
| reproduce | a comparison that proves nothing because the original test is green now too |
| repeat, project | fewer than 20 of 20 without retries; anything red in the whole project |
| control | a test that stays green when the service is broken: one response at a time gets a wrong status or body, and every assertion in the test must go red at least once |

A failed gate gives the fixer one more try, then the run stops as `needs-human`. A failed `reproduce` or `control` stops at once. `product-bug` is also an outcome and leaves the test as it was.

Measured in one run on 2027-01-01 (Codex CLI 0.172.0, `gpt-6.3-astra` for both roles, macOS): 10 of 20 passed before, 20 of 20 after, API project 8 of 8, control 6 of 6 assertions, first fix accepted, reviewer approved, 54 seconds. Evidence: [docs/repair-run](docs/repair-run/PR_BODY.md) (shows the solution). One seeded demo test says nothing about the success rate on other tests.

Known limits:
- Integrity compares text and structure, not meaning. It also rejects honest rewrites of an assertion; a human decides those.
- No gate sees a request changed to a different case that gives the same answer, or a delay hidden in a busy-wait. Both are `todo` tests in `repair/test/cheats.test.js`. Only the reviewer can catch them, and it is a model.
- The control exists for API tests only, so a UI repair always ends as `needs-human`. It breaks status codes and whole bodies, not single fields, timing or business rules.
- 20 of 20 is weak evidence for a rare flake: a test that fails 1 time in 20 passes 20 in a row about 36% of the time.
- Gates run model-edited test code with your user's permissions, outside the agent sandbox.
- Loop code and past evidence are left out of the agents' worktree, but the agents can technically read the rest of the disk and git history.
- `REPAIR_RUNNER=claude` is written but has never been run.

## Using the skills (Claude Code)

- `write-test`: "Use write-test: as a standard user I can remove an item from the cart and the badge disappears." The agent reads rules and fixtures, explores the page through the MCP, writes the spec, runs checks, hands off to the reviewer.
- `fix-flaky`: "fix-flaky for `checkout one item end to end`, failed twice in CI." The agent repeats the test 20 times, reads the trace, names the cause class, fixes it without sleeps, proves 20/20.
- `review-test`: "review-test on this branch." Checklist findings with `file:line` and a verdict.
- `add-test-ids`: "add-test-ids for `src/components/CartItem.tsx`." Proposes a `data-test` diff plus page object methods; does not commit product code.
- Reviewer agent: "Ask test-reviewer to review the change." Runs checks itself; cannot edit files.

## Mapping to other tools

| Here | Cursor | GitHub Copilot |
|---|---|---|
| `CLAUDE.md` | `.cursor/rules/*.mdc` (always apply) | `.github/copilot-instructions.md` |
| `.claude/skills/*/SKILL.md` | rules with description (agent-requested) or `@file` prompts | `.github/prompts/*.prompt.md` |
| `.claude/agents/test-reviewer.md` | separate chat/mode with the reviewer prompt | custom chat mode / coding agent instructions |
| `.mcp.json` | `.cursor/mcp.json` | `.vscode/mcp.json` |

Guardrails and CI are tool-agnostic: whatever the agent is, the same script and pipeline decide.

## Metrics worth tracking

- **Flaky rate**: tests that passed only on retry / total test runs, per week. Source: Playwright JSON reporter `flaky` status.
- **Time to green**: from a red main build to the next green one.
- **Agent-written test acceptance rate**: agent PRs merged without a human rewrite / agent PRs opened.
- **Reviewer catch rate**: findings raised by `test-reviewer` that the human confirmed / all reviewer findings.
- **Guardrail hits per PR**: shows which rule agents break most and which rule or skill needs work.
- **Flaky fix durability**: fixed tests that stay green for 30 days.

No numbers are claimed here; these are the measures to set up on a real project.

## Notes

saucedemo.com is a public demo shop provided for test automation practice. UI tests need internet access; API tests do not.

## Author

Denys Naumenko. MIT License.
