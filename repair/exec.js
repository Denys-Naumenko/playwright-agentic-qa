// Process helpers. Children get a small environment: no tokens or keys from the caller's shell.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const KEEP = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'CODEX_HOME', 'PLAYWRIGHT_BROWSERS_PATH'];
const cleanEnv = (extra = {}) => ({
  ...Object.fromEntries(KEEP.filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
  ...extra,
});

function run(cmd, args, { cwd, input, env, timeout = 300_000 } = {}) {
  const r = spawnSync(cmd, args, {
    cwd, input, env: cleanEnv(env), timeout, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: (r.stderr ?? '') + (r.error ? `\n${r.error.message}` : '') };
}

function git(cwd, ...args) {
  const r = run('git', args, { cwd });
  if (r.code !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
}

// Commits by the script carry a neutral identity, never the name of this machine or its user.
const commit = (cwd, ...args) =>
  git(cwd, '-c', 'user.name=repair-loop', '-c', 'user.email=repair-loop@example.invalid', 'commit', '-q', ...args);

// The mock API behind repair/service.js, on a free port. Every run uses it, so test code cannot tell a
// normal run from a faulty one by its environment.
function startService(wt, server, fault) {
  const child = spawn(process.execPath, [path.join(__dirname, 'service.js'), path.join(wt, server), fault ?? 'none'],
    { cwd: wt, env: cleanEnv(), stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`service exited ${code}`)));
    child.stdout.on('data', (d) => {
      out += d;
      const port = out.match(/^port (\d+)$/m)?.[1];
      if (port) resolve({
        port,
        stop: () => new Promise((done) => { // resolves to the number of requests the tests sent
          child.removeAllListeners('exit');
          child.once('close', () => done(Number(out.match(/^requests (\d+)$/m)?.[1] ?? 0)));
          child.stdin.end();
        }),
      });
    });
  });
}

let runs = 0;
// Returns Playwright's JSON report plus the number of requests that reached the service.
async function playwright(wt, args, reportFile, { server = 'mock-api/server.js', fault } = {}) {
  fs.rmSync(reportFile, { force: true });
  const service = await startService(wt, server, fault);
  let log = '';
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/@playwright/test/cli.js'), 'test', ...args,
        '--retries=0', '--reporter=json', `--output=test-results/${process.pid}-${++runs}`],
      { cwd: wt, env: cleanEnv({ API_PORT: service.port, PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile }), timeout: 300_000 });
      child.stdout.on('data', (d) => (log += d));
      child.stderr.on('data', (d) => (log += d));
      child.once('error', reject);
      child.once('close', resolve);
    });
  } finally {
    service.requests = await service.stop();
  }
  if (!fs.existsSync(reportFile)) throw new Error(`Playwright wrote no JSON report: ${log.slice(-800)}`);
  return Object.assign(JSON.parse(fs.readFileSync(reportFile, 'utf8')), { requests: service.requests });
}

module.exports = { ROOT, run, git, commit, playwright };
