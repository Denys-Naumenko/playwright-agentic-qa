// Negative control: a repaired test must go red when the service is broken. Breaks one response at a time
// and records which assertion notices. Owned by the script; the fixer is not told about it.
const fs = require('node:fs');
const path = require('node:path');
const { playwright } = require('./exec');
const { assertions } = require('./ast');

// Projects that have a control. Others (ui) end as needs-human.
const CONTROLS = { api: { server: 'mock-api/server.js' } };
const MAX_REQUESTS = 20, PARALLEL = 4;
const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

async function control({ wt, dir, name, project, spec, title, args }) {
  const no = (detail) => ({ pass: false, detail });
  if (!Object.hasOwn(CONTROLS, project)) return no(`no negative control exists for project "${project}", a human must check that this test can fail`);
  const { server } = CONTROLS[project];
  const list = assertions(fs.readFileSync(path.join(wt, spec), 'utf8'), title);
  const once = async (fault) => {
    const file = path.join(dir, `${name}-${fault ?? 'clean'}.json`);
    const report = await playwright(wt, args, file, { server, fault });
    const results = [];
    const visit = (s) => { (s.specs ?? []).forEach((x) => x.tests.forEach((t) => results.push(...t.results))); (s.suites ?? []).forEach(visit); };
    visit(report);
    return { fault, requests: report.requests, results, broken: report.errors?.length > 0 };
  };

  const clean = await once();
  if (clean.broken || clean.results.length !== 1 || clean.results[0].status !== 'passed') return no('the test does not pass once against the healthy service');
  if (!clean.requests) return no('the test sent no request to the service');
  const faults = Array.from({ length: Math.min(clean.requests, MAX_REQUESTS) }, (_, i) => [`status@${i + 1}`, `body@${i + 1}`]).flat();

  const covered = new Set(), noticed = [];
  const queue = [...faults];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let f; (f = queue.shift());) {
      const r = await once(f);
      if (r.broken || r.results[0]?.status !== 'failed') continue; // green, timeout or load error: proves nothing
      // Only a failed comparison inside an assertion of this test counts, not a connection or type error.
      const hits = r.results[0].errors.flatMap(({ message, location }) => {
        const m = plain(message ?? '');
        if (!/^(Error: )?expect\(/.test(m) || m.includes('Matcher error') || !location || !location.file.endsWith(`/${spec}`)) return [];
        return list.filter((a) => a.at(location.line, location.column));
      });
      hits.forEach((a) => covered.add(a));
      if (hits.length) noticed.push(f);
    }
  }));
  const open = list.filter((a) => !covered.has(a));
  const detail = `${list.length - open.length} of ${list.length} assertions went red, ${noticed.length} of ${faults.length} injected faults noticed`;
  return open.length || !list.length ? no(`${detail}. Not covered:\n${open.map((a) => a.text).join('\n')}`) : { pass: true, detail };
}

module.exports = { control, CONTROLS };
