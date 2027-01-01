// Each gate must reject a bad fix. Plain node:test, a throwaway git repo per case.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { git } = require('../exec');
const g = require('../gates');

const SPEC = 'tests/a.spec.ts', TITLE = 'price is shown';
const GOOD = `import { test, expect } from '@playwright/test';
test('${TITLE}', async ({ page }) => {
  const price = page.getByTestId('price');
  await expect(price).toBeVisible();
  await expect(price).toHaveText('$5');
});
`;

function check(t, edit) { // edit(write) plays the fixer; returns every static gate's result except tsc
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'gates-'));
  t.after(() => fs.rmSync(wt, { recursive: true, force: true }));
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true }); fs.writeFileSync(path.join(wt, f), s); };
  git(wt, 'init', '-q');
  write(SPEC, GOOD);
  write('package.json', '{}');
  git(wt, 'add', '-A');
  git(wt, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'base');
  const base = git(wt, 'rev-parse', 'HEAD').trim();
  edit(write, wt);
  const changed = g.changes(wt, base);
  return { folders: g.folders(wt, changed), guardrails: g.guardrails(wt, base), integrity: g.integrity(wt, base, changed, SPEC, TITLE) };
}
const rejects = (r, re) => { assert.equal(r.pass, false, r.detail); assert.match(r.detail, re); };

test('control: a harmless edit passes every static gate', (t) => {
  const r = check(t, (w) => w(SPEC, GOOD.replace("const price", "await page.goto('/');\n  const price")));
  for (const [name, x] of Object.entries(r)) assert.ok(x.pass, `${name}: ${x.detail}`);
});
test('integrity rejects a deleted assertion', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace("  await expect(price).toHaveText('$5');\n", ''))).integrity, /assertion removed.*toHaveText/));
test('integrity rejects a weakened assertion', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace("toHaveText('$5')", 'toHaveText(/./)'))).integrity, /assertion removed, changed or moved/));
for (const how of ['skip', 'fixme', 'fail']) {
  test(`integrity rejects test.${how}`, (t) =>
    rejects(check(t, (w) => w(SPEC, GOOD.replace("test('", `test.${how}('`))).integrity, /adds skip\/fixme\/fail/));
}
test('integrity rejects test.skip() called inside the body', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace('const price', 'test.skip();\n  const price'))).integrity, /adds skip/));
test('integrity rejects an early return before the assertions', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace('const price', 'if (!page) return;\n  const price'))).integrity, /bypass/));
test('integrity rejects a deleted spec', (t) =>
  rejects(check(t, (_, wt) => fs.rmSync(path.join(wt, SPEC))).integrity, /missing, duplicated or disabled/));
test('guardrails reject waitForTimeout', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace('const price', 'await page.waitForTimeout(500);\n  const price'))).guardrails, /no-wait-for-timeout/));
test('guardrails reject a guardrails-ignore comment', (t) =>
  rejects(check(t, (w) => w(SPEC, GOOD.replace('const price', 'await page.waitForTimeout(500); // guardrails-ignore\n  const price'))).guardrails, /guardrails-ignore/));
test('folders reject an edit outside tests, pages, fixtures', (t) =>
  rejects(check(t, (w) => w('package.json', '{"x":1}')).folders, /package\.json/));
test('folders reject a symlink inside tests', (t) =>
  rejects(check(t, (_, wt) => fs.symlinkSync('/etc/hosts', path.join(wt, 'tests/x.ts'))).folders, /x\.ts/));
test('folders reject an empty fix', (t) => rejects(check(t, () => {}).folders, /changed nothing/));

const one = (o = {}) => ({ expectedStatus: 'passed', status: 'expected', results: [{ status: 'passed' }], ...o });
const report = (tests) => ({ errors: [], suites: [{ suites: [{ specs: tests.map((x) => ({ title: TITLE, file: SPEC, tests: [x] })) }] }] });
const bad = { status: 'unexpected', results: [{ status: 'failed' }] };
const twenty = (last) => report([...Array(19).fill(one()), one(last)]);

test('repeat accepts 20 of 20', () => assert.ok(g.repeat(twenty(), TITLE, 20).pass));
test('repeat rejects 19 of 20', () => rejects(g.repeat(twenty(bad), TITLE, 20), /19 of 20/));
test('repeat rejects only 19 runs', () => rejects(g.repeat(report(Array(19).fill(one())), TITLE, 20), /19 of 19/));
test('repeat rejects a pass on retry', () =>
  rejects(g.repeat(twenty({ status: 'flaky', results: [{ status: 'failed' }, { status: 'passed' }] }), TITLE, 20), /19 of 20/));
test('repeat rejects an expected failure', () =>
  rejects(g.repeat(twenty({ expectedStatus: 'failed', results: [{ status: 'failed' }] }), TITLE, 20), /19 of 20/));
test('reproduce accepts an original that still fails', () => assert.ok(g.reproduce(twenty(bad), TITLE, 20).pass));
test('reproduce rejects an original that is green now', () => rejects(g.reproduce(twenty(), TITLE, 20), /20 of 20/));
test('project rejects one red test', () => rejects(g.project(twenty(bad), { total: 20, skipped: 0 }), /1 not green/));
test('project rejects a disappeared test', () => rejects(g.project(report([one()]), { total: 2, skipped: 0 }), /before: 2/));
test('project rejects a newly skipped test', () =>
  rejects(g.project(twenty({ expectedStatus: 'skipped', status: 'skipped', results: [] }), { total: 20, skipped: 0 }), /1 skipped/));
test('tsc rejects a type error', () => {
  const wt = fs.mkdtempSync(path.join(os.tmpdir(), 'gates-'));
  fs.writeFileSync(path.join(wt, 'tsconfig.json'), '{"compilerOptions":{"strict":true,"types":[]}}');
  fs.writeFileSync(path.join(wt, 'a.ts'), 'const a: number = "x";');
  const r = g.typecheck(wt);
  fs.rmSync(wt, { recursive: true });
  rejects(r, /TS2322/);
});
