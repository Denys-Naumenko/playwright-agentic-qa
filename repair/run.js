#!/usr/bin/env node
// Test repair loop: intake -> fix -> gates -> review -> report. This script owns every decision;
// the model only diagnoses, edits and reviews. It never pushes, merges or opens a PR.
//   node repair/run.js --spec <file> --title <test title> --project <name> [--seed <patch>]
//   node repair/run.js --resume <run id>
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { ROOT, git, commit, playwright } = require('./exec');
const gates = require('./gates');
const { control } = require('./control');
const { ask, describe, runners } = require('./agent');
const { fixSchema, reviewSchema, fixerPrompt, reviewerPrompt } = require('./roles');

const N = 20, WORKERS = 4, MAX_FIXES = 2;

const { values: opt } = parseArgs({ options: {
  spec: { type: 'string' }, title: { type: 'string' }, project: { type: 'string' }, seed: { type: 'string' }, resume: { type: 'string' },
} });
if (!opt.resume && !(opt.spec && opt.title && opt.project)) {
  console.error('usage: node repair/run.js --spec <file> --title <title> --project <name> [--seed <patch>] | --resume <id>');
  process.exit(2);
}

const id = opt.resume ?? new Date().toISOString().replace(/\D/g, '').slice(0, 14) + `-${process.pid}`;
const dir = path.join(ROOT, '.repair/runs', id);
const wt = path.join(ROOT, '.repair/worktrees', id); // inside the repo, so node_modules resolves upwards
const file = (n) => path.join(dir, n);
const load = (n) => JSON.parse(fs.readFileSync(file(n), 'utf8'));
const save = (n, data) => {
  fs.writeFileSync(file(`${n}.tmp`), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  fs.renameSync(file(`${n}.tmp`), file(n));
};
const stagedDiff = (s) => git(wt, 'diff', '--cached', '--binary', s.base);
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const onlyTarget = (s) => [s.spec, `--project=${s.project}`, '-g', `${escape(s.title)}$`];
const repeatArgs = (s) => [...onlyTarget(s), `--repeat-each=${N}`, `--workers=${WORKERS}`];
// Model text goes into a fenced block: no mentions, links, images or HTML. The fence is longer than any run of backticks.
const fenced = (t) => {
  const fence = '`'.repeat(Math.max(2, ...(t.match(/`+/g) ?? []).map((x) => x.length)) + 1);
  return [`${fence}text`, ...t.split(/\r?\n/).map((l) => l.replace(/(.{80,110}) /g, '$1\n')), fence].join('\n');
};

async function rerunOriginal(s) {
  const at = `${wt}-original`;
  if (fs.existsSync(at)) git(ROOT, 'worktree', 'remove', '--force', at);
  git(ROOT, 'worktree', 'add', '-q', '--detach', at, s.base);
  try {
    let result;
    for (let i = 1; i <= 3 && !result?.pass; i++) {
      result = gates.reproduce(await playwright(at, repeatArgs(s), file(`original-${s.attempt}.json`)), s.title, N);
    }
    return result;
  } finally { git(ROOT, 'worktree', 'remove', '--force', at); }
}

const stages = {
  async intake(s) {
    if (fs.existsSync(wt)) git(ROOT, 'worktree', 'remove', '--force', wt);
    git(ROOT, 'worktree', 'add', '-q', '-B', `repair/${id}`, wt, 'HEAD');
    // The fixer should not read this loop, its tests or past evidence.
    git(wt, 'sparse-checkout', 'set', '--no-cone', '/*', '!/repair/', '!/demo/', '!/docs/');
    if (s.seed) {
      git(wt, 'apply', '--index', path.resolve(ROOT, s.seed));
      commit(wt, '-m', `Add ${s.spec}`);
    }
    s.base = git(wt, 'rev-parse', 'HEAD').trim();
    const report = await playwright(wt, repeatArgs(s), file('intake-repeat.json'));
    const before = { ...gates.countTarget(report, s.title), workers: WORKERS };
    const errors = gates.collect(report).flatMap((t) => t.results.flatMap((r) => r.errors.map((e) => e.message)));
    // eslint-disable-next-line no-control-regex
    const samples = [...new Set(errors.map((m) => m.replace(/\x1b\[[0-9;]*m/g, '').replaceAll(`${fs.realpathSync(wt)}/`, '')))].slice(0, 5).join('\n---\n').slice(0, 6000);
    const baseline = gates.countProject(await playwright(wt, [`--project=${s.project}`], file('intake-project.json')));
    save('intake.json', { before, baseline, samples });
    if (before.total !== N) return stop(s, 'needs-human', `intake expected ${N} runs of the test, got ${before.total}`);
    if (before.passed === N) return stop(s, 'not-red', `${N} of ${N} passed, nothing to repair`);
    return 'fix';
  },

  async fix(s) {
    const { before, samples } = load('intake.json');
    git(wt, 'reset', '-q', '--hard', s.base);
    git(wt, 'clean', '-fdxq');
    let feedback;
    if (s.attempt > 1) {
      if (fs.statSync(file(`diff-${s.attempt - 1}.patch`)).size) git(wt, 'apply', file(`diff-${s.attempt - 1}.patch`));
      feedback = load(`gates-${s.attempt - 1}.json`).filter((g) => !g.pass).map((g) => `${g.name}: ${g.detail}`).join('\n');
    }
    const fix = ask({ runner: s.runner.name, model: process.env.REPAIR_FIXER_MODEL, role: 'fixer', wt, dir, name: `fix-${s.attempt}`,
      schema: fixSchema, prompt: fixerPrompt({ ...s, before, samples, feedback }) });
    if (fix.outcome === 'fixed') return 'gates';
    if (gates.changes(wt, s.base).length) return stop(s, 'needs-human', `fixer answered ${fix.outcome} but changed files`);
    return stop(s, fix.outcome === 'product_bug' ? 'product-bug' : 'needs-human', fix.diagnosis);
  },

  async gates(s) {
    const changed = gates.changes(wt, s.base);
    save(`diff-${s.attempt}.patch`, stagedDiff(s));
    const { baseline } = load('intake.json');
    const results = [];
    const check = (name, r) => { results.push({ name, ...r }); log(`  ${r.pass ? 'pass' : 'FAIL'} ${name}: ${r.detail.split('\n')[0]}`); };
    check('folders', gates.folders(wt, changed));
    if (results[0].pass) {
      check('tsc', gates.typecheck(wt));
      check('guardrails', gates.guardrails(wt, s.base));
      check('sources', gates.sources(wt, s.base, changed));
      check('integrity', gates.integrity(wt, s.base, changed, s.spec, s.title));
    }
    let inconclusive;
    if (results.every((r) => r.pass)) {
      // 20 of 20 means nothing if the original would pass here and now too, for example on a loaded machine.
      const original = await rerunOriginal(s);
      check('reproduce', original);
      inconclusive = !original.pass;
    }
    if (results.every((r) => r.pass)) {
      check('repeat', gates.repeat(await playwright(wt, repeatArgs(s), file(`repeat-${s.attempt}.json`)), s.title, N));
      check('project', gates.project(await playwright(wt, [`--project=${s.project}`], file(`project-${s.attempt}.json`)), baseline));
    }
    // Last, and without a second try: the fixer must not learn which faults are injected.
    const clean = results.every((r) => r.pass);
    if (clean) check('control', await control({ ...s, wt, dir, name: `control-${s.attempt}`, args: onlyTarget(s) }));
    save(`gates-${s.attempt}.json`, results);
    if (results.every((r) => r.pass)) return 'review';
    if (inconclusive) return stop(s, 'needs-human', 'the original failure no longer reproduces, so a green run proves nothing');
    if (clean) return stop(s, 'needs-human', 'the negative control did not prove that the repaired test can fail');
    if (s.attempt >= MAX_FIXES) return stop(s, 'needs-human', `gates still failing after ${MAX_FIXES} fixes`);
    s.attempt++;
    return 'fix';
  },

  async review(s) {
    const { before, samples } = load('intake.json');
    const diff = fs.readFileSync(file(`diff-${s.attempt}.patch`), 'utf8');
    git(wt, 'clean', '-fdXq'); // test output is not part of what is reviewed
    const review = ask({ runner: s.runner.name, model: process.env.REPAIR_REVIEWER_MODEL, role: 'reviewer', wt, dir, name: 'review',
      schema: reviewSchema, prompt: reviewerPrompt({ ...s, before, samples, diff, gates: load(`gates-${s.attempt}.json`) }) });
    gates.changes(wt, s.base);
    if (stagedDiff(s) !== diff) return stop(s, 'needs-human', 'files changed after the gates ran');
    if (review.verdict !== 'approve') return stop(s, 'needs-human', `reviewer: ${review.verdict}. ${review.summary}`);
    return stop(s, 'ready-for-human-review', review.summary);
  },

  async report(s) {
    const seconds = (s.seconds += Math.round((Date.now() - started) / 1000));
    const has = (n) => (fs.existsSync(file(n)) ? load(n) : null);
    const intake = has('intake.json'), fix = has(`fix-${s.attempt}.json`), results = has(`gates-${s.attempt}.json`), review = has('review.json');
    const run = s.runner;
    const body = [
      `## Repair: \`${s.title}\``, '',
      `Status: **${s.status}**`, '',
      `- Test: \`${s.spec}\`, project \`${s.project}\``,
      `- Before: ${intake.before.passed} of ${intake.before.total} passed (\`--repeat-each=${N} --workers=${WORKERS} --retries=0\`)`,
      `- Runner: ${run.name}, version \`${run.version}\`, fixer model \`${run.fixerModel}\`, reviewer model \`${run.reviewerModel}\``,
      `- Fix attempts: ${s.attempt}, run time: ${seconds} s`,
      '', fenced(s.reason),
      ...(results ? ['', '### Gates (code)', ...results.map((g) => `- ${g.name}: ${g.pass ? 'pass' : '**FAIL**'}`),
        '', fenced(results.map((g) => `${g.name}: ${g.detail}`).join('\n'))] : []),
      ...(fix ? ['', '### Diagnosis (fixer model, not verified by code)', fenced(`Cause class: ${fix.cause_class}\n\n${fix.diagnosis}\n\n${fix.change}`)] : []),
      ...(review ? ['', `### Independent review (model): ${review.verdict}`, fenced([review.root_cause, '', review.summary,
        ...review.findings.map((f) => `- ${f.where}: ${f.item}. ${f.suggestion}`)].join('\n'))] : []),
      '',
    ].join('\n');
    save('PR_BODY.md', body);
    if (s.status === 'ready-for-human-review') {
      if (git(wt, 'rev-parse', 'HEAD').trim() === s.base) commit(wt, '-m', `Fix flaky test: ${s.title}`, '-m', `Repair run ${id}: ${intake.before.passed}/${N} before, ${N}/${N} after.`);
      s.commit = git(wt, 'rev-parse', 'HEAD').trim();
    }
    save('report.json', { ...s, seconds, before: intake.before, fix, gates: results, review });
    return 'done';
  },
};

function stop(s, status, reason) { Object.assign(s, { status, reason }); return 'report'; }
const log = (m) => console.log(m);
const started = Date.now();

async function main() {
  const runner = process.env.REPAIR_RUNNER ?? (process.env.REPAIR_AGENT_CMD ? 'custom' : 'codex');
  if (!Object.hasOwn(runners, runner)) throw new Error(`unknown REPAIR_RUNNER: ${runner}`);
  fs.mkdirSync(dir, { recursive: true });
  const s = opt.resume ? load('state.json') : { id, spec: opt.spec, title: opt.title, project: opt.project, seed: opt.seed, runner: describe(runner), stage: 'intake', attempt: 1, seconds: 0 };
  save('state.json', s);
  log(`run ${id}`);
  while (s.stage !== 'done') {
    log(`[${s.stage}] attempt ${s.attempt}`);
    s.stage = await stages[s.stage](s);
    save('state.json', s);
  }
  log(`${s.status}: ${s.reason}\nevidence: ${dir}${s.commit ? `\nprepared commit: ${s.commit} on repair/${id} (not pushed)` : ''}`);
  process.exitCode = s.status === 'ready-for-human-review' ? 0 : 1;
}
main().catch((e) => { console.error(`${e.message}\nresume with: node repair/run.js --resume ${id}`); process.exit(3); });
