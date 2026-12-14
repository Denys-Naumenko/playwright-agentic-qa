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
| `scripts/guardrails.js` | Fails on `waitForTimeout`, sleeps, `.only`, CSS/XPath locators, `force: true`, `networkidle` |
| `.githooks/pre-commit` | tsc + guardrails before each commit |
| `.github/workflows/ci.yml` | lint, guardrails, tests, report artifact |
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
