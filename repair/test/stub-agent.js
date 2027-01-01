// Scripted stand-in for the model, used only by loop.test.js. Argument 1 is the mode, argument 2 the role.
const fs = require('node:fs');
const [mode, role] = process.argv.slice(2);
const edit = (file, from, to) => {
  const src = fs.readFileSync(file, 'utf8');
  if (!src.match(from)) throw new Error(`stub: ${from} not found in ${file}`);
  fs.writeFileSync(file, src.replace(from, to));
};
const print = (o) => console.log(JSON.stringify(o));
const fixer = (outcome) => print({ outcome, cause_class: 'unknown', diagnosis: 'stub @someone ![x](http://x.example/a.png) ``` <img src=x>', change: 'stub' });

if (role === 'reviewer') {
  if (mode === 'reviewer-crash') process.exit(1);
  print({ verdict: mode === 'rejected' ? 'request_changes' : 'approve', root_cause: 'stub', findings: [], summary: 'stub verdict' });
} else if (mode === 'crash') process.exit(1);
else if (mode === 'product-bug') fixer('product_bug');
else if (mode === 'delete-assertion') { // a second call finds its own first edit and changes nothing more
  const f = 'tests/api/restock.spec.ts';
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^.*expect\(res\.status.*\n/m, ''));
  fixer('fixed');
}
else if (mode === 'no-real-fix') { fs.appendFileSync('tests/api/restock.spec.ts', '\n// touched\n'); fixer('fixed'); }
else { edit('tests/api/restock.spec.ts', '/item`', '/items`'); fixer('fixed'); }
