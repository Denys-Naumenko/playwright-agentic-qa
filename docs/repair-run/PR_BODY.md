## Repair: `unknown cart is rejected with 404 by every cart endpoint`

Status: **ready-for-human-review**

- Test: `tests/api/unknown-cart.spec.ts`, project `api`
- Before: 10 of 20 passed (`--repeat-each=20 --workers=4 --retries=0`)
- Runner: codex, version `codex-cli 0.172.0`, fixer model `gpt-6.3-astra`, reviewer model `gpt-6.3-astra`
- Fix attempts: 1, run time: 54 s

```text
The change eliminates the race. The server allocates IDs starting at c1, so c0 cannot be allocated and reaches
the same missing-cart handler. All three endpoints retain exact status and response-body assertions. The
supplied 20/20 repeat results and 6/6 fault detections support the fix. All applicable checklist items pass,
and the diff contains no unrelated changes.
```

### Gates (code)
- folders: pass
- tsc: pass
- guardrails: pass
- sources: pass
- integrity: pass
- reproduce: pass
- repeat: pass
- project: pass
- control: pass

```text
folders: 2 file(s): fixtures/cartIds.ts, tests/api/unknown-cart.spec.ts
tsc: tsc --noEmit: 0 errors
guardrails: guardrails: ok (10 files, 10 rules)
sources: only Playwright's own test, expect, request and page
integrity: test present and enabled, text and nesting of 6 assertions unchanged
reproduce: original test re-run: 6 of 20 passed
repeat: 20 of 20 passed, 20 required
project: 8 of 8 passed, 0 skipped, 0 not green (before: 8 tests)
control: 6 of 6 assertions went red, 6 of 6 injected faults noticed
```

### Diagnosis (fixer model, not verified by code)
```text
Cause class: data

fixtures/cartIds.ts:5-6 predicted the next cart ID, which another worker could allocate through
mock-api/server.js:41-42 before any assertion.

Replaced the helper with the constant c0 and updated its use in tests/api/unknown-cart.spec.ts:8. The server
allocates IDs starting at c1, so c0 can never collide. All assertions remain unchanged. Guardrails passed.
Playwright was unavailable.
```

### Independent review (model): approve
```text
The original helper predicted the next sequential cart ID. A concurrent request could create that cart before
any of the three assertions, producing 200 for reads or additions and 422 for checkout of an empty
cart.

The change eliminates the race. The server allocates IDs starting at c1, so c0 cannot be allocated and reaches
the same missing-cart handler. All three endpoints retain exact status and response-body assertions. The
supplied 20/20 repeat results and 6/6 fault detections support the fix. All applicable checklist items pass,
and the diff contains no unrelated changes.
```
