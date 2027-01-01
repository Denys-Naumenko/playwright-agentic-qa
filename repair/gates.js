// Gates. Pure code, no model. Static gates run first: nothing the fixer wrote is executed until they pass.
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, run, git } = require('./exec');
const ast = require('./ast');

const ALLOWED = ['tests/', 'pages/', 'fixtures/'];
const ok = (detail) => ({ pass: true, detail });
const no = (detail) => ({ pass: false, detail });

// Stages everything and returns [{ status, file }] relative to base. Ignored files are wiped first,
// so a planted node_modules/ or cache cannot influence the gates.
function changes(wt, base) {
  git(wt, 'clean', '-fdXq');
  git(wt, 'add', '-A', '--sparse');
  const f = git(wt, 'diff', '--cached', '--name-status', '--no-renames', '-z', base).split('\0').filter(Boolean);
  return f.flatMap((v, i) => (i % 2 ? [] : [{ status: v, file: f[i + 1] }]));
}

function folders(wt, changed) {
  if (!changed.length) return no('the fixer changed nothing');
  const bad = changed.filter(({ status, file }) => !ALLOWED.some((d) => file.startsWith(d))
    || (status !== 'D' && !fs.lstatSync(path.join(wt, file)).isFile()));
  return bad.length ? no(`outside ${ALLOWED.join(' ')} or not a regular file: ${bad.map((c) => c.file).join(', ')}`)
    : ok(`${changed.length} file(s): ${changed.map((c) => c.file).join(', ')}`);
}

function typecheck(wt) {
  const r = run(process.execPath, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '--noEmit'], { cwd: wt });
  return r.code === 0 ? ok('tsc --noEmit: 0 errors') : no(r.stdout.slice(0, 2000));
}

// Uses the guardrails script of this checkout, not the copy the fixer could see.
function guardrails(wt, base) {
  const added = git(wt, 'diff', '--cached', base).split('\n').filter((l) => /^\+(?!\+\+)/.test(l));
  if (added.some((l) => l.includes('guardrails-ignore'))) return no('the fix adds a guardrails-ignore comment');
  const r = run(process.execPath, [path.join(ROOT, 'scripts/guardrails.js'), 'tests', 'pages', 'fixtures'], { cwd: wt });
  return r.code === 0 ? ok(r.stdout.trim()) : no(r.stderr.slice(0, 2000));
}

const versions = (wt, base, file) => {
  const r = run('git', ['show', `${base}:${file}`], { cwd: wt });
  const now = path.join(wt, file);
  return { file, before: r.code === 0 ? r.stdout : '', after: fs.existsSync(now) ? fs.readFileSync(now, 'utf8') : '' };
};
const code = (wt, base, changed) => changed.filter((c) => /\.[cm]?[jt]sx?$/.test(c.file)).map((c) => versions(wt, base, c.file));

// test, expect, request and page must be Playwright's own.
function sources(wt, base, changed) {
  const bad = ast.sources(code(wt, base, changed));
  return bad.length ? no(bad.join('\n')) : ok('only Playwright\'s own test, expect, request and page');
}

// Every original assertion must still be there, word for word, in the same kind of block. This compares text and
// structure only. Whether the assertions can still fail is the job of the negative control.
function integrity(wt, base, changed, spec, title) {
  const r = ast.integrity(code(wt, base, changed), versions(wt, base, spec), title);
  return r.problems.length ? no(r.problems.join('\n')) : ok(`test present and enabled, text and nesting of ${r.count} assertions unchanged`);
}

// --- results, read from Playwright's JSON report ---
function collect(report) {
  const out = [];
  const visit = (s) => {
    (s.specs ?? []).forEach((sp) => sp.tests.forEach((t) => out.push({ title: sp.title, file: sp.file, ...t })));
    (s.suites ?? []).forEach(visit);
  };
  (report.suites ?? []).forEach(visit);
  return out;
}
// One attempt, really passed, and expected to pass. test.fail(), skip and file-level retries do not count.
const passed = (t) => t.expectedStatus === 'passed' && t.status === 'expected'
  && t.results.length === 1 && t.results[0].status === 'passed';

function countTarget(report, title) {
  const runs = collect(report).filter((t) => t.title === title);
  return { total: runs.length, passed: runs.filter(passed).length, errors: report.errors?.length ?? 0 };
}
function countProject(report) {
  const all = collect(report);
  const skipped = all.filter((t) => t.status === 'skipped').length;
  const good = all.filter(passed).length;
  return { total: all.length, passed: good, skipped, notGreen: all.length - good - skipped, errors: report.errors?.length ?? 0 };
}
function repeat(report, title, n) {
  const c = countTarget(report, title);
  return (c.total === n && c.passed === n && !c.errors ? ok : no)(`${c.passed} of ${c.total} passed, ${n} required`);
}
// The original test, measured again right before the repaired one. It has to be red still.
function reproduce(report, title, n) {
  const c = countTarget(report, title);
  return (c.total === n && c.passed < n && !c.errors ? ok : no)(`original test re-run: ${c.passed} of ${c.total} passed`);
}
function project(report, baseline) {
  const c = countProject(report);
  return (c.notGreen === 0 && !c.errors && c.total >= baseline.total && c.skipped <= baseline.skipped ? ok : no)(
    `${c.passed} of ${c.total} passed, ${c.skipped} skipped, ${c.notGreen} not green (before: ${baseline.total} tests)`);
}

module.exports = { changes, folders, typecheck, guardrails, sources, integrity, reproduce, repeat, project, collect, countTarget, countProject };
