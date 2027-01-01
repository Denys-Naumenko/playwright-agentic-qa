// Static checks on the TypeScript syntax tree: is the test still intact, and does it still use the real tools?
const path = require('node:path');
const ts = require('typescript');

const parse = (src) => ts.createSourceFile('x.ts', src, ts.ScriptTarget.Latest, true);
const walk = (n, f) => { f(n); ts.forEachChild(n, (c) => walk(c, f)); };
const text = (n) => n.getText().replace(/\s+/g, ' ');
const missing = (before, after) => { // multiset difference: what is in `before` and not in `after`
  const left = [...after];
  return before.filter((a) => { const i = left.indexOf(a); if (i >= 0) left.splice(i, 1); return i < 0; });
};

function isAssertion(call) { // expect(x).not.toBe(1), expect.poll(f).toBe(1), expect.soft(x)...
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false;
  let n = call.expression.expression;
  while (ts.isPropertyAccessExpression(n)) n = n.expression;
  return ts.isCallExpression(n) && /^expect(\.(soft|poll))?$/.test(n.expression.getText());
}

const CONTROL = ['IfStatement', 'ConditionalExpression', 'TryStatement', 'CatchClause', 'SwitchStatement', 'ForStatement',
  'ForOfStatement', 'ForInStatement', 'WhileStatement', 'DoStatement', 'BinaryExpression', 'ArrowFunction', 'FunctionExpression',
  'FunctionDeclaration', 'MethodDeclaration', 'CallExpression', 'AwaitExpression', 'VoidExpression', 'NewExpression', 'LabeledStatement'];
// What an assertion is wrapped in, up to `top`. Moving it into a loop, a helper or a promise changes this.
function nesting(n, top) {
  const out = [];
  for (let p = n.parent; p && p !== top; p = p.parent) if (CONTROL.includes(ts.SyntaxKind[p.kind])) out.push(ts.SyntaxKind[p.kind]);
  return out.join('<');
}

const EXITS = ['IfStatement', 'TryStatement', 'ConditionalExpression', 'ReturnStatement', 'ThrowStatement', 'BreakStatement', 'ContinueStatement'];
function inspect(node) {
  const r = { asserts: [], nodes: [], disabled: 0, exits: 0 };
  walk(node, (n) => {
    if (isAssertion(n)) { r.nodes.push(n); r.asserts.push(`${text(n)}  [${nesting(n, node)}]`); }
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText();
      if (/^(test|testInfo|info|it)\b.*(\.|\[['"`])(skip|fixme|fail|only)\b/s.test(name)) r.disabled++;
      if (/\.(catch|toPass)$/.test(name)) r.exits++;
    }
    if (EXITS.includes(ts.SyntaxKind[n.kind])) r.exits++;
  });
  return r;
}

function findTests(file, title) {
  const hits = [];
  walk(file, (n) => {
    if (ts.isCallExpression(n) && /^test(\.\w+)?$/.test(n.expression.getText())
      && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) && n.arguments[0].text === title) hits.push(n);
  });
  return hits;
}

// files: [{ file, before, after }] as source text ('' when absent).
function integrity(files, target, title) {
  const problems = [];
  for (const { file, before, after } of files) {
    const b = inspect(parse(before)), a = inspect(parse(after));
    missing(b.asserts, a.asserts).forEach((x) => problems.push(`${file}: assertion removed, changed or moved: ${x}`));
    if (a.disabled > b.disabled) problems.push(`${file}: adds skip/fixme/fail/only`);
  }
  const b = findTests(parse(target.before), title), a = findTests(parse(target.after), title);
  if (b.length !== 1) problems.push(`expected one "${title}" in base, found ${b.length}`);
  if (a.length !== 1 || a[0].expression.getText() !== 'test') problems.push(`"${title}" is missing, duplicated or disabled`);
  else if (b.length === 1) {
    const ib = inspect(b[0]), ia = inspect(a[0]);
    missing(ib.asserts, ia.asserts).forEach((x) => problems.push(`target test lost assertion: ${x}`));
    if (ia.exits > ib.exits) problems.push('target test gained a branch, early exit, catch or toPass that can bypass assertions');
    if (!ib.asserts.length) problems.push('the test body has no assertions to protect');
    if (!problems.length) return { count: ib.asserts.length, problems };
  }
  return { count: 0, problems: [...new Set(problems)] };
}

// Assertions of the target test with their positions, to map a runtime failure back to one of them.
const assertions = (src, title) => findTests(parse(src), title).flatMap((t) => inspect(t).nodes).map((n) => ({
  text: text(n), start: n.getStart(), end: n.getEnd(),
  at: (line, column) => { try { const p = n.getSourceFile().getPositionOfLineAndCharacter(line - 1, column - 1); return p >= n.getStart() && p < n.getEnd(); } catch { return false; } },
}));

// --- sources: real test, expect, request and page only ---
const PROTECTED = ['test', 'expect', 'request', 'page', 'context', 'browser', 'playwright'];
const PACKAGES = ['@playwright/test', 'node:crypto', 'crypto'];
const FIXTURES = 'fixtures/test';
const DIRS = ['tests/', 'pages/', 'fixtures/'];

function rootName(n) {
  while (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isAsExpression(n)
    || ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
  return ts.isIdentifier(n) ? n.text : undefined;
}

function suspicious(file, src) {
  const out = [];
  const hit = (why, n) => out.push(`${why}: ${text(n).slice(0, 160)}`);
  const keyOf = (p) => p.name?.text ?? p.name?.getText();
  walk(parse(src), (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier) {
      const from = n.moduleSpecifier.text;
      const local = from.startsWith('.') && path.posix.join(path.posix.dirname(file), from).replace(/\.ts$/, '');
      if (local ? !DIRS.some((d) => local.startsWith(d)) : !PACKAGES.includes(from)) hit('module not allowed', n);
      const names = n.importClause?.namedBindings?.elements ?? n.exportClause?.elements ?? [];
      const shadows = [...names].some((e) => PROTECTED.includes(e.name.text) || PROTECTED.includes(e.propertyName?.text))
        || PROTECTED.includes(n.importClause?.name?.text) || PROTECTED.includes(n.importClause?.namedBindings?.name?.text);
      if (shadows && from !== '@playwright/test' && !(local === FIXTURES && file.startsWith('tests/'))) hit('test or expect from another module', n);
      // `import { x as expect }` renames something else into a protected name
      if ([...names].some((e) => e.propertyName && PROTECTED.includes(e.name.text))) hit('protected name aliased', n);
    }
    const binding = ts.isVariableDeclaration(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n);
    if (binding && n.name && ts.isIdentifier(n.name) && PROTECTED.includes(n.name.text)) {
      const plain = ts.isBindingElement(n) && !n.propertyName && !n.initializer && ts.isParameter(n.parent.parent);
      if (!plain) hit('protected name redefined', n);
    }
    if (ts.isParameter(n) && ts.isIdentifier(n.name) && PROTECTED.includes(n.name.text)
      && !/^(APIRequestContext|Page|BrowserContext|Browser)$/.test(n.type?.getText() ?? '')) hit('protected name as an untyped parameter', n);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && PROTECTED.includes(rootName(n.left))) hit('protected object modified', n);
    if (ts.isCallExpression(n)) {
      const name = n.expression.getText();
      if (name === 'require' || n.expression.kind === ts.SyntaxKind.ImportKeyword) hit('dynamic module loading', n);
      if (/^(Object|Reflect)\b/.test(name) && n.arguments[0] && PROTECTED.includes(rootName(n.arguments[0]))) hit('protected object modified', n);
      if (/^expect\.(extend|configure)$/.test(name) || /\.configure$/.test(name)) hit('matcher or run mode configured', n);
      if (/\.(extend|use)$/.test(name)) {
        const a = n.arguments[0];
        const keys = a && ts.isObjectLiteralExpression(a) ? a.properties.map(keyOf) : [undefined];
        if (keys.some((k) => !k || [...PROTECTED, 'baseURL'].includes(k))) hit('built-in fixture overridden', n);
      }
    }
  });
  return out;
}

// Only what the fix adds counts; the repository's own code may already contain such constructs.
const sources = (files) => files.flatMap(({ file, before, after }) =>
  missing(suspicious(file, after), suspicious(file, before)).map((p) => `${file}: ${p}`));

module.exports = { integrity, sources, assertions };
