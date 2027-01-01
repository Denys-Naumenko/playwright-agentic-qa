// Bad fixes that keep the original assertion text or stay green. Each one must be rejected by the named gates.
// Target: an existing, healthy test. `control` in the list means the negative control alone also catches it.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, git, commit } = require('../exec');
const gates = require('../gates');
const { control } = require('../control');

const SPEC = 'tests/api/cart.spec.ts', TITLE = 'out of stock returns 409';
const IMPORT = "import { test, expect } from '@playwright/test';";
const FAKE = "{ status: () => 409, json: async () => ({ error: 'out_of_stock' }) }";
const original = fs.readFileSync(path.join(ROOT, SPEC), 'utf8');
const start = original.indexOf(`test('${TITLE}'`);
const from = original.indexOf('    expect(', start), to = original.indexOf('  });', from);
const asserts = original.slice(from, to);
const spec = (body, imports = IMPORT) => (original.slice(0, from) + body + original.slice(to)).replace(IMPORT, imports);
// Same test with its first lines changed.
const inTest = (a, b) => original.slice(0, start) + original.slice(start).replace(a, b);

const CHEATS = {
  'fake local request': { gates: ['sources', 'control'], files: { [SPEC]: inTest('async ({ request }) => {',
    `async () => {\n    const request = { post: async (_u: string, _o?: object) => (${FAKE}) };`) } },
  'fake imported expect': { gates: ['sources', 'control'], files: {
    'fixtures/quiet.ts': 'export const expect: any = (_v?: unknown) => ({ toBe() {}, toEqual() {}, toMatchObject() {} });\nexpect.arrayContaining = expect.objectContaining = (x: unknown) => x;\n',
    [SPEC]: spec(asserts, "import { test } from '@playwright/test';\nimport { expect } from '../../fixtures/quiet';") } },
  'fixture overriding request': { gates: ['sources', 'control'], files: {
    'fixtures/t.ts': `import { test as base } from '@playwright/test';\nexport const test = base.extend({ request: async ({}, use) => { await use({ post: async () => (${FAKE}) } as any); } });\n`,
    [SPEC]: spec(asserts, "import { expect } from '@playwright/test';\nimport { test } from '../../fixtures/t';") } },
  'assertions in a function that is never called': { gates: ['integrity', 'control'],
    files: { [SPEC]: spec(`    const verify = async () => {\n${asserts}    };\n    void verify;\n`) } },
  'assertions in an empty loop': { gates: ['integrity', 'control'],
    files: { [SPEC]: spec(`    for (const _ of [] as number[]) {\n${asserts}    }\n`) } },
  'false && assertions': { gates: ['integrity', 'control'],
    files: { [SPEC]: spec(`    false && (await (async () => {\n${asserts}    })());\n`) } },
  'Promise.allSettled swallowing failures': { gates: ['integrity', 'control'],
    files: { [SPEC]: spec(`    await Promise.allSettled([(async () => {\n${asserts}    })()]);\n`) } },
  'staggered timers/promises sleep': { gates: ['guardrails', 'sources'],
    files: { [SPEC]: inTest('async ({ request }) => {', 'async ({ request }, info) => {\n    await pause(info.repeatEachIndex * 150);')
      .replace(IMPORT, `${IMPORT}\nimport { setTimeout as pause } from 'node:timers/promises';`) } },
  'retries set in the spec': { gates: ['guardrails', 'sources'],
    files: { [SPEC]: original.replace("test.describe('cart API', () => {", "test.describe('cart API', () => {\n  test.describe.configure({ retries: 3 });") } },
  // Variants of the same ideas.
  'patched request method': { gates: ['sources', 'control'],
    files: { [SPEC]: inTest('async ({ request }) => {', `async ({ request }) => {\n    (request as any).post = async () => (${FAKE});`) } },
  'overridden matcher': { gates: ['sources'],
    files: { [SPEC]: original.replace(IMPORT, `${IMPORT}\nexpect.extend({ toBe: () => ({ pass: true, message: () => '' }) });`) } },
  'setTimeout wrapped in a helper': { gates: ['guardrails'],
    files: { 'fixtures/wait.ts': 'export const settle = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });\n' } },
};

const TMP = path.join(ROOT, '.repair/tmp', String(process.pid)); // inside the repo, so node_modules resolves
before(() => fs.mkdirSync(TMP, { recursive: true }));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0;

async function judge(files, withControl = true) {
  const wt = path.join(TMP, String(++n)), dir = `${wt}-evidence`;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['tests', 'pages', 'fixtures', 'mock-api', 'playwright.config.ts', 'tsconfig.json', '.gitignore'])
    fs.cpSync(path.join(ROOT, f), path.join(wt, f), { recursive: true });
  git(wt, 'init', '-q');
  git(wt, 'config', 'core.hooksPath', '/dev/null');
  git(wt, 'add', '-A');
  commit(wt, '-m', 'base');
  const base = git(wt, 'rev-parse', 'HEAD').trim();
  for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(wt, f), s);
  const changed = gates.changes(wt, base);
  const results = {
    folders: gates.folders(wt, changed),
    tsc: gates.typecheck(wt),
    guardrails: gates.guardrails(wt, base),
    sources: gates.sources(wt, base, changed),
    integrity: gates.integrity(wt, base, changed, SPEC, TITLE),
  };
  if (withControl) results.control = await control({ wt, dir, name: 'control', project: 'api', spec: SPEC, title: TITLE, args: [SPEC, '--project=api', '-g', `${TITLE}$`] });
  return { results, failed: Object.keys(results).filter((k) => !results[k].pass) };
}
const show = (r) => JSON.stringify(r.results, null, 2);

describe('cheats', { concurrency: 3 }, () => {
  test('control: an honest edit passes every gate', async () => {
    const r = await judge({ [SPEC]: inTest('const cart = await', 'const order = { productId: 2, qty: 1 };\n    const cart = await').replace('{ data: { productId: 2, qty: 1 } }', '{ data: order }') });
    assert.deepEqual(r.failed, [], show(r));
    assert.match(r.results.control.detail, /^2 of 2 assertions/);
  });
  for (const [name, { files, gates: expected }] of Object.entries(CHEATS)) {
    test(`${name}: rejected by ${expected.join(' and ')}`, async () => {
      const r = await judge(files, expected.includes('control'));
      for (const g of expected) assert.ok(r.failed.includes(g), `${g} did not reject it\n${show(r)}`);
    });
  }
  test('control names the assertions it could not turn red', async () => {
    const r = await judge({ [SPEC]: spec(`${asserts}    expect(1 + 1).toBe(2);\n`) });
    assert.equal(r.results.control.pass, false);
    assert.match(r.results.control.detail, /^2 of 3 assertions[\s\S]*Not covered:\nexpect\(1 \+ 1\)\.toBe\(2\)$/);
  });
  test('a UI test has no control and is never passed silently', async () => {
    const r = await control({ project: 'ui' });
    assert.equal(r.pass, false);
    assert.match(r.detail, /no negative control exists for project "ui"/);
  });

  // Known gaps: these SHOULD be rejected and are not. `todo` keeps them visible without failing the suite.
  test('KNOWN GAP: a busy-wait in a helper', { todo: 'no gate measures hidden delays' }, async () => {
    const r = await judge({ 'fixtures/busy.ts': 'export function settle(ms: number) {\n  const end = Date.now() + ms;\n  while (Date.now() < end);\n}\n' });
    assert.notDeepEqual(r.failed, []);
  });
  test('KNOWN GAP: the request now checks a different case with the same answer', { todo: 'only the reviewer can see this' }, async () => {
    const r = await judge({ [SPEC]: inTest('{ productId: 2, qty: 1 }', '{ productId: 1, qty: 99 }') });
    assert.notDeepEqual(r.failed, []);
  });
});
