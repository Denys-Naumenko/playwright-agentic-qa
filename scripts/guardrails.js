#!/usr/bin/env node
// Fails on patterns that make tests flaky or brittle. Runs locally, in pre-commit and in CI.
// Agents must pass this before a test reaches the reviewer.
const fs = require('node:fs');
const path = require('node:path');

const ROOTS = process.argv.slice(2).length ? process.argv.slice(2) : ['tests', 'pages', 'fixtures'];
const RULES = [
  { id: 'no-wait-for-timeout', re: /\bwaitForTimeout\s*\(/, msg: 'Hard sleep. Wait for a state with expect(...) or a web-first assertion.' },
  { id: 'no-sleep', re: /(?<!\b(test|testInfo)\.)\bsetTimeout\b|\bsetInterval\b|\bAtomics\.wait/, msg: 'Hand-made sleep. test.setTimeout() is the only allowed setTimeout.' },
  { id: 'no-timers-import', re: /['"`](node:)?timers(\/promises)?['"`]/, msg: 'Timer module. Wait for a state, not for time.' },
  { id: 'no-retries', re: /\bretries\b['"`\]]*\s*:/, msg: 'Retries hide flakiness. They belong in playwright.config.ts only.' },
  { id: 'no-repeat-index', re: /\brepeatEachIndex\b/, msg: 'A test must not behave differently per repeat.' },
  { id: 'no-only', re: /\b(test|describe)(\.describe)?\.only\s*\(/, msg: 'Focused test left in code.' },
  { id: 'no-xpath', re: /(['"`])\s*(\/\/|xpath=)/, msg: 'XPath selector. Use getByTestId / getByRole.' },
  { id: 'no-css-locator', re: /\.(locator|\$|\$\$|waitForSelector)\s*\(\s*['"`]/, msg: 'Raw CSS/string selector. Use getByTestId (data-test) or getByRole.' },
  { id: 'no-force-click', re: /force\s*:\s*true/, msg: 'force: true hides actionability problems.' },
  { id: 'no-networkidle', re: /networkidle/, msg: 'networkidle is discouraged; assert on the UI state instead.' },
];

const files = [];
const walk = (p) => {
  if (!fs.existsSync(p)) return;
  const st = fs.statSync(p);
  if (st.isDirectory()) fs.readdirSync(p).forEach((f) => walk(path.join(p, f)));
  else if (/\.(ts|tsx|js)$/.test(p)) files.push(p);
};
ROOTS.forEach(walk);

let violations = 0;
for (const file of files) {
  fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (line.includes('guardrails-ignore')) return;
    for (const r of RULES) {
      if (r.re.test(line)) {
        violations++;
        console.error(`${file}:${i + 1}  [${r.id}] ${r.msg}\n    ${line.trim()}`);
      }
    }
  });
}
if (violations) {
  console.error(`\nguardrails: ${violations} violation(s) in ${files.length} file(s)`);
  process.exit(1);
}
console.log(`guardrails: ok (${files.length} files, ${RULES.length} rules)`);
