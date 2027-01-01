// The state machine with a scripted stub instead of a model. Playwright and the mock API are real.
const { describe, test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ROOT, git } = require('../exec');

const RED = ['--spec', 'tests/api/restock.spec.ts', '--project', 'api', '--title', 'one t-shirt is added to the cart', '--seed', 'repair/test/seed-red.patch'];
const GREEN = ['--spec', 'tests/api/cart.spec.ts', '--project', 'api', '--title', 'list products'];
const ids = new Set();

async function loop(mode, args) {
  const child = spawn(process.execPath, ['repair/run.js', ...args], { cwd: ROOT,
    env: { ...process.env, REPAIR_RUNNER: 'custom', REPAIR_AGENT_CMD: JSON.stringify([process.execPath, path.join(__dirname, 'stub-agent.js'), mode]) } });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const code = await new Promise((r) => child.once('close', r));
  const id = out.match(/^run (\S+)$/m)?.[1];
  assert.ok(id, out);
  ids.add(id);
  const dir = path.join(ROOT, '.repair/runs', id);
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : undefined);
  return { id, out, code, read, state: JSON.parse(read('state.json')), report: read('report.json') && JSON.parse(read('report.json')) };
}
const gate = (r, name) => r.report.gates.find((g) => g.name === name);

after(() => {
  for (const id of ids) {
    git(ROOT, 'worktree', 'remove', '--force', path.join(ROOT, '.repair/worktrees', id));
    git(ROOT, 'branch', '-qD', `repair/${id}`);
    fs.rmSync(path.join(ROOT, '.repair/runs', id), { recursive: true });
  }
});

describe('loop', { concurrency: 3 }, () => {
  test('a good fix with an approving reviewer ends as a prepared local commit', async () => {
    const r = await loop('approved', RED);
    assert.equal(r.report.status, 'ready-for-human-review', r.out);
    assert.equal(r.code, 0);
    assert.ok(r.report.gates.every((g) => g.pass));
    assert.match(gate(r, 'control').detail, /^2 of 2 assertions went red/);
    const who = git(ROOT, 'log', '-1', '--format=%ae %ce', r.report.commit);
    assert.equal(who.trim(), 'repair-loop@example.invalid repair-loop@example.invalid');
    // Model text is inert in the PR body: outside fenced blocks there is no trace of it.
    const outside = r.read('PR_BODY.md').replace(/^(`{3,})text\n[\s\S]*?\n\1$/gm, '');
    assert.doesNotMatch(outside, /@someone|x\.example|<img/);
    assert.match(r.read('PR_BODY.md'), /@someone/);
  });
  test('a rejecting reviewer stops the run: needs-human, no commit', async () => {
    const r = await loop('rejected', RED);
    assert.deepEqual([r.report.status, r.report.commit, r.code], ['needs-human', undefined, 1]);
    assert.ok(r.report.gates.every((g) => g.pass), 'only the reviewer objected');
    assert.match(r.report.reason, /^reviewer: request_changes/);
  });
  test('--resume continues after a crashed fixer without repeating intake', async () => {
    const first = await loop('crash', RED);
    assert.deepEqual([first.code, first.state.stage, first.report], [3, 'fix', undefined]);
    const second = await loop('approved', ['--resume', first.id]);
    assert.equal(second.report.status, 'ready-for-human-review', second.out);
    assert.doesNotMatch(second.out, /\[intake\]/);
  });
  test('--resume continues after a crashed reviewer without repeating the fix', async () => {
    const first = await loop('reviewer-crash', RED);
    assert.deepEqual([first.code, first.state.stage], [3, 'review']);
    const second = await loop('approved', ['--resume', first.id]);
    assert.equal(second.report.status, 'ready-for-human-review', second.out);
    assert.doesNotMatch(second.out, /\[(intake|fix|gates)\]/);
  });
  test('a deleted assertion is rejected twice, never executed, then a human is asked', async () => {
    const r = await loop('delete-assertion', RED);
    assert.deepEqual([r.report.status, r.report.attempt, r.report.commit, r.code], ['needs-human', 2, undefined, 1]);
    assert.equal(gate(r, 'integrity').pass, false);
    assert.equal(r.read('repeat-1.json'), undefined);
    assert.match(r.read('fix-2.prompt.md'), /assertion removed/);
  });
  test('a change that does not cure the test fails the repeat gate', async () => {
    const r = await loop('no-real-fix', RED);
    assert.equal(r.report.status, 'needs-human');
    assert.equal(gate(r, 'repeat').pass, false);
  });
  test('a product bug is reported and the test is left alone', async () => {
    const r = await loop('product-bug', RED);
    assert.deepEqual([r.report.status, r.report.commit, r.report.gates], ['product-bug', undefined, null]);
    assert.equal(git(path.join(ROOT, '.repair/worktrees', r.id), 'status', '--porcelain'), '');
  });
  test('a green test is not repaired', async () => {
    assert.equal((await loop('approved', GREEN)).report.status, 'not-red');
  });
});
