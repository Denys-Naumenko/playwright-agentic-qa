// Agent adapter: one call, one role, one JSON answer. Runner: codex (default), claude, or a custom command.
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./exec');

const TIMEOUT = 15 * 60_000;

const runners = {
  // No network, no user config, write access only to the worktree (temp folders excluded).
  codex({ role, wt, prompt, schemaFile, outFile, model }) {
    const r = run('codex', ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--json', '--color', 'never',
      ...(model ? ['-m', model] : []),
      '-s', role === 'fixer' ? 'workspace-write' : 'read-only',
      '-c', 'sandbox_workspace_write.network_access=false',
      '-c', 'sandbox_workspace_write.exclude_slash_tmp=true',
      '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true',
      '-C', wt, '--output-schema', schemaFile, '-o', outFile, '-'], { cwd: wt, input: prompt, timeout: TIMEOUT });
    return { ...r, answer: () => JSON.parse(fs.readFileSync(outFile, 'utf8')) };
  },
  // UNTESTED: written from `claude --help`, never run against a logged-in CLI.
  claude({ role, wt, prompt, schemaFile, model }) {
    const edit = ['tests', 'pages', 'fixtures'].flatMap((d) => [`Edit(/${d}/**)`, `Write(/${d}/**)`]);
    const r = run('claude', ['-p', '--restricted', '--strict-mcp-config', '--no-session-persistence',
      ...(model ? ['--model', model] : []),
      '--output-format', 'json', '--json-schema', fs.readFileSync(schemaFile, 'utf8'),
      '--tools', role === 'fixer' ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob',
      '--allowedTools', ['Read', 'Grep', 'Glob', ...(role === 'fixer' ? edit : [])].join(',')],
    { cwd: wt, input: prompt, timeout: TIMEOUT });
    return { ...r, answer: () => JSON.parse(r.stdout).structured_output };
  },
  // REPAIR_AGENT_CMD: any program. Prompt on stdin, role and schema file as arguments, JSON answer on stdout.
  // It gets no sandbox from this script.
  custom({ role, wt, prompt, schemaFile }) {
    const [cmd, ...args] = JSON.parse(process.env.REPAIR_AGENT_CMD);
    const r = run(cmd, [...args, role, schemaFile], { cwd: wt, input: prompt, timeout: TIMEOUT });
    return { ...r, answer: () => JSON.parse(r.stdout) };
  },
};

// Shell commands from the Codex JSONL event log.
const commands = (log) => log.split('\n').flatMap((l) => {
  try { const c = JSON.parse(l).item?.command; return c ? [String(c)] : []; } catch { return []; }
});

// Recorded in every run. Codex does not report the model it used, so an unset model is written down as such.
function describe(runner) {
  const model = (v) => process.env[v] ?? 'runner default (not reported)';
  const version = runner === 'custom' ? 'none' : run(runner, ['--version'], {}).stdout.trim();
  return { name: runner, version, fixerModel: model('REPAIR_FIXER_MODEL'), reviewerModel: model('REPAIR_REVIEWER_MODEL') };
}

// Keeps prompt, event log and answer on disk. `name` is the file prefix, for example fix-1.
function ask({ runner, role, wt, dir, name, prompt, schema, model }) {
  const at = (ext) => path.join(dir, `${name}.${ext}`);
  fs.writeFileSync(at('prompt.md'), prompt);
  fs.writeFileSync(at('schema.json'), JSON.stringify(schema));
  const started = Date.now();
  const r = runners[runner]({ role, wt, prompt, model, schemaFile: at('schema.json'), outFile: at('raw.json') });
  fs.writeFileSync(at('events.log'), `${r.stdout}\n${r.stderr}`);
  if (r.code !== 0) throw new Error(`${runner} ${role} exited ${r.code}, see ${at('events.log')}`);
  // Codex can read the whole disk. Catch the plain case of a command opening run evidence (the fixer's notes live
  // there), the loop's own code or a past run. A tripwire, not isolation: a glob or git history would get past it.
  if (commands(r.stdout).some((c) => /\.repair\/runs|docs\/repair-run|\brepair\/(run|gates|control|service|ast|test)/.test(c))) throw new Error(`${role} opened files of the repair loop, see ${at('events.log')}`);
  const answer = r.answer();
  const bad = schema.required.filter((k) => !(k in (answer ?? {}))
    || (schema.properties[k].enum && !schema.properties[k].enum.includes(answer[k])));
  if (bad.length) throw new Error(`${role} answer is missing or has invalid: ${bad.join(', ')}`);
  const result = { ...answer, runner, seconds: Math.round((Date.now() - started) / 1000) };
  fs.writeFileSync(at('json'), JSON.stringify(result, null, 2));
  return result;
}

module.exports = { ask, describe, runners };
