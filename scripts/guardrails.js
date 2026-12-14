#!/usr/bin/env node
// Fails on patterns that make tests flaky or brittle. Runs locally, in pre-commit and in CI.
// Agents must pass this before a test reaches the reviewer.
const fs = require('node:fs');
const path = require('node:path');

const ROOTS = process.argv.slice(2).length ? process.argv.slice(2) : ['tests', 'pages', 'fixtures'];
const RULES = [
  { id: 'no-wait-for-timeout', re: /\bwaitForTimeout\s*\(/, msg: 'Hard sleep. Wait for a state with expect(...) or a web-first assertion.' },
  { id: 'no-sleep', re: /new Promise\s*\(\s*\(?\s*\w*\s*\)?\s*=>\s*setTimeout/, msg: 'Hand-made sleep via setTimeout.' },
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
