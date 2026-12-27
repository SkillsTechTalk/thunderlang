#!/usr/bin/env node
// What works where: one row for each construct of Thunder Core and each backend, worked out by the compiler itself.
//
//   node compiler/scripts/coverage-matrix.mjs                    what the compiler accepts and checks (seconds, Node only)
//   node compiler/scripts/coverage-matrix.mjs --run              also runs every probe in every installed language
//   node compiler/scripts/coverage-matrix.mjs --run --prove      also proves each probe's promise, and the code written
//                                                                from it in each language, for every input (needs Z3)
//   … --md <file> --json <file>                                  where to write it (otherwise Markdown on stdout)
//   … --only <construct,…>                                       some rows only
//
// Each construct has three small programs, written here:
//   run     prints something. Execution: the compiler's own refusals for each backend (TC405, TC410, TC411, …) and the
//           code it writes; with --run, the program runs and must print what the Thunder engine prints.
//   wrong   a wrong use of the construct. Checks: Thunder must refuse it, with a code, before any code is written. The
//           check is the same for every backend, so it counts only where the backend takes the construct.
//   prove   a function about the construct with a Promise. Proof: thunder prove --all-targets --solver z3. For the
//           Thunder engine the cell is the rule's own proof; for a language, the proof that the code Thunder wrote
//           answers as the rule does, for every input. null: no promise can be written about it here.
// Tests: the compiler's test files that use the construct (the `tests` pattern), counted.
//
// Every cell is in the denominator: a refused cell, one not run, and one that could not be proved count against the
// total, never left out.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { buildProject } from '../src/core/project.mjs';
import { pythonOnlyUses } from '../src/core/target-typescript.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), COMPILER = join(HERE, '..'), CLI = join(COMPILER, 'src/cli.mjs');
export const SCHEMA = 'thunder-coverage-matrix-v1';
export const BACKENDS = [
  { key: 'engine', name: 'Thunder engine', run: ['--engine', 'thunder'] },
  { key: 'python', name: 'Python', run: ['--target', 'python'] },
  { key: 'typescript', name: 'TypeScript', run: ['--target', 'typescript'] },
  { key: 'csharp', name: 'C#', run: ['--target', 'csharp'] },
  { key: 'java', name: 'Java', run: ['--target', 'java'] },
  { key: 'go', name: 'Go', run: ['--target', 'go'] },
  { key: 'rust', name: 'Rust', run: ['--target', 'rust'] },
];
export const DIMENSIONS = ['execution', 'checks', 'proof'];

const RECORD = 'A Line has:\n  Name is text\n  Count is whole number\n  Never allow a negative count\n';
export const CONSTRUCTS = [
  { key: 'whole-numbers', name: 'Whole numbers and arithmetic', tests: /\bwithout the remainder\b|\bmod\b/,
    run: 'Set n to 7\nsay n * 6 - 2\nsay n / 2\nsay n / 2 without the remainder\n',
    wrong: 'Set n to 7\nsay n + "two"\n',
    prove: 'To spare with stock as whole number and wanted as whole number:\n  Promise "never below 0": the answer is at least 0\n  Give stock - wanted when wanted is at most stock\n  Give 0\n' },
  { key: 'money', name: 'Exact money', tests: /\$\d/,
    run: 'say $0.10 + $0.20\nsay round $2.345 to 2 places\n',
    wrong: 'say $5 + 1\n',
    prove: 'To fee with amount as money:\n  Promise "never more than the amount": when amount is at least $0, the answer is at most amount\n  Give amount when amount is less than $2\n  Give $2\n' },
  { key: 'text', name: 'Text', tests: /joined with|starts with/,
    run: 'Set name to "Ada"\nsay "Hello, {name}"\nsay the length of name\n',
    wrong: 'Set name to "Ada"\nsay name - 1\n',
    prove: 'To label with count as whole number:\n  Promise "one of two words": the answer is in ["none", "some"]\n  Give "none" when count is at most 0\n  Give "some"\n' },
  { key: 'choices', name: 'Yes/no and choices (When, Otherwise)', tests: /Otherwise when/,
    run: 'Set n to 4\nWhen n is more than 3:\n  say "big"\nOtherwise:\n  say "small"\n',
    wrong: 'Set n to 4\nWhen n:\n  say "big"\n',
    prove: 'To can reserve with requested as whole number and available as whole number:\n  Promise "never more than is left": when the answer is true, requested is at most available\n  Give requested is more than 0 and requested is at most available\n' },
  { key: 'records', name: 'Records', tests: /^An? \w+ has:/m,
    run: `${RECORD}Set line to a Line with name "bolts" and count 3\nsay line's count + 1\n`,
    wrong: `${RECORD}Set line to a Line with name "bolts" and count 3\nsay line's weight\n`,
    prove: 'An Outcome has:\n  Accepted is yes/no\n  Left is whole number\n\nTo take with wanted as whole number and stock as whole number:\n  Promise "never below 0": when stock is at least 0, the answer\'s left is at least 0\n  Give an Outcome with accepted no and left stock when wanted is more than stock or wanted is at most 0\n  Give an Outcome with accepted yes and left stock - wanted\n' },
  { key: 'one-of', name: 'Either/or data (one of)', tests: /is one of:/,
    run: 'A Reply is one of:\n  Accepted with left as whole number\n  Declined\n\nTo say reply with reply as Reply:\n  Depending on reply:\n    Accepted:\n      Give "accepted, {reply\'s left} left"\n    Declined:\n      Give "declined"\n\nsay say reply with an accepted Reply with left 6\nsay say reply with a declined Reply\n',
    wrong: 'A Reply is one of:\n  Accepted with left as whole number\n  Declined\n\nTo say reply with reply as Reply:\n  Depending on reply:\n    Accepted:\n      Give "accepted"\n\nsay say reply with a declined Reply\n',
    prove: 'A Reply is one of:\n  Accepted with left as whole number\n  Declined\n\nTo reply with wanted as whole number and stock as whole number:\n  Promise "too many is declined": when wanted is more than stock, the answer is declined\n  Give a declined Reply when wanted is more than stock\n  Give an accepted Reply with left stock - wanted\n' },
  { key: 'lists', name: 'Lists (where, sorted, sum)', tests: /\bsorted\b|\bwhere\b/,
    run: 'Set xs to [3, 1, 2]\nsay xs sorted\nsay the sum of xs\nsay the count of (xs where it is more than 1)\n',
    wrong: 'Set xs to [3, 1, 2]\nsay xs + 1\n',
    prove: 'To total with xs as list of whole number:\n  Needs the count of xs is at most 3\n  Promise "never below 0 for counts": when the count of xs is 0, the answer is 0\n  Give the sum of xs\n' },
  { key: 'maps', name: 'Maps', tests: /count of each item/,
    run: 'Set counts to count of each item in ["a", "b", "a"]\nsay counts at "a"\nsay counts at "z" otherwise 0\n',
    wrong: 'Set counts to count of each item in ["a", "b", "a"]\nsay counts at "a" + "x"\n',
    prove: 'To counts with words as list of text:\n  Needs the count of words is at most 3\n  Promise "a count": the answer is at least 0\n  Set c to count of each item in words\n  Give c at "a" otherwise 0\n' },
  { key: 'optional', name: 'Values that may be nothing (optional)', tests: /optional \w+/,
    run: 'An Order has:\n  Total is money\n  Discount is optional money\n\nTo charge with order as Order:\n  Give order\'s total when order\'s discount is nothing\n  Give order\'s total - order\'s discount\n\nsay charge with an Order with total $10\nsay charge with an Order with total $10 and discount $2\n',
    wrong: 'An Order has:\n  Total is money\n  Discount is optional money\n\nTo charge with order as Order:\n  Give order\'s total - order\'s discount\n\nsay charge with an Order with total $10\n',
    prove: 'To charge with total as money and discount as optional money:\n  Promise "no discount, the total": when discount is nothing, the answer is total\n  Give total when discount is nothing\n  Give total - discount\n' },
  { key: 'loops', name: 'Loops (For each, While)', tests: /^\s*For each /m,
    run: 'Set total to 0\nFor each n from 1 to 4:\n  total becomes total + n\nsay total\nWhile total is more than 3:\n  Decrease total by 4\nsay total\n',
    wrong: 'For each n from 1 to 4:\n  Leave the loop when n\nsay "done"\n',
    prove: 'To triangle with n as whole number:\n  Needs n is at least 0\n  Needs n is at most 5\n  Promise "never below 0": the answer is at least 0\n  Set total to 0\n  For each i from 1 to n:\n    total becomes total + i\n  Give total\n' },
  { key: 'never-rules', name: 'Never rules on a record', tests: /Never allow/,
    run: `${RECORD}Set line to a Line with name "bolts" and count 3\nDecrease line's count by 1\nsay line's count\n`,
    wrong: `${RECORD}Never allow a negative stock\nsay 1\n`,
    prove: null },
  { key: 'stops', name: 'Stopping with a message', tests: /Stop with "/,
    run: 'To check with n as whole number:\n  Stop with "Order at least 1." when n is less than 1\n  Give n\n\nsay check with 2\n',
    wrong: 'To check with n as whole number:\n  Stop with "Order at least 1." when n\n  Give n\n\nsay check with 2\n',
    prove: 'To check with n as whole number:\n  Needs n is at least 1\n  Promise "at least 1": the answer is at least 1\n  Stop with "Order at least 1." when n is less than 1\n  Give n\n' },
  { key: 'dates', name: 'Dates', tests: /date "\d{4}-/,
    run: 'Set d to date "2026-12-03"\nsay 2 days after d\n',
    wrong: 'Set d to date "2026-12-03"\nsay d + $1\n',
    prove: 'To late with due as date and paid as date:\n  Promise "late only after the due date": when the answer is true, paid is after due\n  Give paid is after due\n' },
  { key: 'stored-lists', name: 'Saved data (stored lists)', tests: /^Store \w+ as a list of/m,
    run: `${RECORD}Store lines as a list of Line\n\nWhen the count of lines is 0:\n  Add a Line with name "bolts" and count 3 to lines\nsay the count of lines\n`,
    wrong: 'A Box has:\n  Tags is list of text\n\nStore boxes as a list of Box\nsay 1\n',
    prove: `${RECORD}Store lines as a list of Line\n\nTo stock with wanted as text:\n  Promise "never below 0": the answer is at least 0\n  Give the sum of (count from (lines where name is wanted))\n` },
  { key: 'http', name: 'HTTP: answering requests', tests: /When someone calls (GET|POST)/,
    run: 'When someone calls GET /hello:\n  Give "hello"\n',
    wrong: 'When someone calls FETCH /hello:\n  Give "hello"\n',
    prove: null, serves: true },
  { key: 'python-modules', name: 'Python modules (Use … as …)', tests: /Use (csv|statistics|sqlite3|os|math) as /,
    run: 'Use math as math\nsay math.floor(2.5)\n',
    wrong: 'Use math as\nsay 1\n',
    prove: null },
];

const has = (cmd, ...args) => { const r = spawnSync(cmd, args.length ? args : ['--version'], { encoding: 'utf8' }); return !r.error && r.status === 0; };
const thunder = (args, cwd) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env } });
  return { status: r.status, out: r.stdout ?? '', err: r.stderr ?? '', all: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const installed = {
  engine: () => true, typescript: () => true,
  python: () => [process.env.THUNDER_PYTHON, 'python3', 'python'].some((p) => p && has(p, '-c', 'import sys; sys.exit(sys.version_info < (3, 10))')),
  csharp: () => has('dotnet', '--version'), java: () => has(process.env.THUNDER_JAVA_HOME ? join(process.env.THUNDER_JAVA_HOME, 'bin/javac') : 'javac', '-version'),
  go: () => has('go', 'version'), rust: () => has('cargo', '--version'),
};
const codeOf = (text) => /\[(TC\d{3})\]/.exec(text)?.[1] ?? null;
const firstLine = (d) => `${d.message}`.split('\n')[0];

/** The compiler's own answer for each backend: refused (with the code and why), or the code it writes. */
function accepted(construct, dir) {
  const file = join(dir, 'probe.thunder');
  writeFileSync(file, construct.run);
  const out = {};
  for (const b of BACKENDS) {
    let r;
    try { r = buildProject({ root: dir, single: file, target: b.key === 'engine' ? 'python' : b.key, engine: b.key === 'engine' ? 'thunder' : null, write: true, out: join(dir, 'generated', b.key) }); }
    catch (e) { out[b.key] = { status: 'fails', note: `the compiler stopped: ${e.message.split('\n')[0]}` }; continue; }
    const problems = r.results.flatMap((x) => x.diagnostics.filter((d) => d.severity !== 'warning'));
    // The Thunder engine runs what Python runs, except a Python module: it says so when it starts (one more refusal).
    if (b.key === 'engine' && r.ok && r.results.some((x) => pythonOnlyUses(x.info).length)) problems.push({ code: 'engine', message: 'The Thunder engine refuses a program that uses a Python module when it runs.' });
    out[b.key] = problems.length ? { status: 'refused', code: problems[0].code ?? null, note: firstLine(problems[0]) } : { status: 'builds' };
  }
  return out;
}

/** --run: each backend the compiler takes runs the probe in a fresh folder, and must print what the Thunder engine prints. */
function ran(construct, dir, cells) {
  if (construct.serves) {
    for (const b of BACKENDS) if (cells[b.key].status === 'builds') cells[b.key] = { status: 'builds', note: 'answers requests until stopped: not run here' };
    return;
  }
  const at = (key) => { const d = join(dir, `run-${key}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'probe.thunder'), construct.run); return d; };
  const engine = cells.engine.status === 'builds' ? thunder(['run', 'probe.thunder', '--engine', 'thunder'], at('engine')) : null;
  for (const b of BACKENDS) {
    if (cells[b.key].status !== 'builds') continue;
    if (!installed[b.key]()) { cells[b.key] = { status: 'not run', note: `${b.name} is not installed here` }; continue; }
    const r = b.key === 'engine' ? engine : thunder(['run', 'probe.thunder', ...b.run], at(b.key));
    if (r.status !== 0) { cells[b.key] = { status: 'differs', code: codeOf(r.all), note: `exit code ${r.status}: ${r.all.trim().split('\n')[0]}` }; continue; }
    if (!engine || engine.status !== 0) { cells[b.key] = { status: 'runs', note: 'ran; the Thunder engine does not run it, so nothing to compare with' }; continue; }
    cells[b.key] = r.out === engine.out ? { status: 'runs', note: 'printed what the Thunder engine printed' } : { status: 'differs', note: `printed ${JSON.stringify(r.out.slice(0, 80))}, not ${JSON.stringify(engine.out.slice(0, 80))}` };
  }
}

/** The wrong use must be refused before any code is written. */
function checked(construct) {
  const r = compileCore(construct.wrong, { file: 'wrong.thunder' });
  const problems = r.diagnostics.filter((d) => d.severity !== 'warning');
  return problems.length ? { status: 'checked', code: problems[0].code ?? null, note: firstLine(problems[0]) } : { status: 'missed', note: 'the wrong use was accepted' };
}

/** --prove: the promise, for every input, in Thunder and in the code written in each language. */
function proved(construct, dir) {
  const none = (status, note) => Object.fromEntries(BACKENDS.map((b) => [b.key, { status, note }]));
  if (!construct.prove) return none('no promise', 'no Promise about this construct can be written for thunder prove');
  const d = join(dir, 'prove'); mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'probe.thunder'), construct.prove);
  const r = thunder(['prove', 'probe.thunder', '--all-targets', '--solver', 'z3', '--json'], d);
  let j = null; try { j = JSON.parse(r.out); } catch { /* refused: the reason is in the text */ }
  if (!j) return none('refused', `${codeOf(r.all) ? `[${codeOf(r.all)}] ` : ''}${r.all.trim().split('\n')[0] || `exit code ${r.status}`}`);
  const word = (level) => (level === 'proven' ? 'proved' : level === 'tested' ? 'tested only' : 'not proved');
  const scope = j.claims?.find((c) => c.scope)?.scope;
  const out = { engine: { status: word(j.status), note: j.status === 'proven' ? `the rule, for every input${scope ? `, ${scope}` : ''}` : (j.claims?.find((c) => c.evidenceLevel !== 'proven')?.reason ?? j.status) } };
  for (const t of j.everywhere?.report?.targets ?? []) {
    out[t.target] = t.proof ? { status: word(t.proof.evidenceLevel), note: t.proof.evidenceLevel === 'proven' ? `${t.proof.file} answers as the rule does, for every input` : (t.proof.reason ?? t.state) } : { status: 'not proved', note: t.reason ?? t.state };
  }
  for (const b of BACKENDS) out[b.key] ??= { status: 'not proved', note: j.everywhere?.reason ?? (j.everywhere ? 'not in the report' : 'thunder prove did not compare the languages') };
  return out;
}

/** How many of the compiler's test files use the construct. */
function testFiles() {
  const dir = join(COMPILER, 'test');
  return readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => ({ f, text: readFileSync(join(dir, f), 'utf8') }));
}

/** What the compiler takes for a backend (the other dimensions count only there). */
export const GOOD = { execution: new Set(['runs', 'builds']), checks: new Set(['checked']), proof: new Set(['proved']) };
/** What counts as supported in the totals: with --run, only a cell that ran and printed the engine's output. */
const COUNTED = (run) => ({ ...GOOD, execution: run ? new Set(['runs']) : GOOD.execution });

/** The matrix, as data (thunder-coverage-matrix-v1). */
export function coverageMatrix({ run = false, prove = false, only = null } = {}) {
  const files = testFiles(), rows = [];
  for (const c of CONSTRUCTS.filter((x) => !only || only.includes(x.key))) {
    const dir = mkdtempSync(join(tmpdir(), `thunder-coverage-${c.key}-`));
    try {
      const execution = accepted(c, dir);
      if (run) ran(c, dir, execution);
      const check = checked(c);
      const checks = Object.fromEntries(BACKENDS.map((b) => [b.key, GOOD.execution.has(execution[b.key].status) ? check : { status: 'unsupported', note: 'the backend does not take the construct' }]));
      const proof = prove ? proved(c, dir) : Object.fromEntries(BACKENDS.map((b) => [b.key, { status: 'not run', note: 'run with --prove' }]));
      for (const b of BACKENDS) if (!GOOD.execution.has(execution[b.key].status) && proof[b.key].status === 'proved') proof[b.key] = { status: 'not proved', note: `proved, but the backend does not run the construct (${execution[b.key].status})` };
      const tests = files.filter((x) => c.tests.test(x.text)).map((x) => x.f);
      rows.push({ construct: c.key, name: c.name, tests: { count: tests.length, files: tests }, cells: Object.fromEntries(BACKENDS.map((b) => [b.key, { execution: execution[b.key], checks: checks[b.key], proof: proof[b.key] }])) });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const summary = Object.fromEntries(DIMENSIONS.map((dim) => {
    const all = rows.flatMap((r) => BACKENDS.map((b) => r.cells[b.key][dim].status));
    const by = {}; for (const s of all) by[s] = (by[s] ?? 0) + 1;
    const good = all.filter((s) => COUNTED(run)[dim].has(s)).length;
    return [dim, { supported: good, cells: all.length, percent: all.length ? Math.round((1000 * good) / all.length) / 10 : 0, by }];
  }));
  return { schema: SCHEMA, compiler: JSON.parse(readFileSync(join(COMPILER, 'package.json'), 'utf8')).version, generated: new Date().toISOString().slice(0, 10), mode: { run, prove }, backends: BACKENDS.map(({ key, name }) => ({ key, name })), dimensions: DIMENSIONS, rows, summary };
}

const MARK = { runs: '✔ runs', builds: '◐ builds', refused: '✘ refused', differs: '✘ differs', fails: '✘ fails', 'not run': '· not run', checked: '✔', missed: '✘ missed', unsupported: '✘', proved: '✔ proved', 'tested only': '◐ tested', 'not proved': '✘', 'no promise': '·', };
const cellText = (c) => `${MARK[c.status] ?? c.status}${c.code && c.status !== 'checked' ? ` ${c.code}` : ''}`;

/** The matrix as Markdown: one table per dimension, then the totals with every cell in the denominator. */
export function matrixMarkdown(m) {
  const head = `| Construct | ${m.backends.map((b) => b.name).join(' | ')} | Tests |\n|---|${m.backends.map(() => '---').join('|')}|---|`;
  const table = (dim) => [head, ...m.rows.map((r) => `| ${r.name} | ${m.backends.map((b) => cellText(r.cells[b.key][dim])).join(' | ')} | ${r.tests.count} |`)].join('\n');
  const total = (dim) => { const s = m.summary[dim]; return `${s.supported} of ${s.cells} cells (${s.percent}%): ${Object.entries(s.by).map(([k, v]) => `${v} ${k}`).join(', ')}`; };
  const refusals = m.rows.flatMap((r) => m.backends.filter((b) => !GOOD.execution.has(r.cells[b.key].execution.status)).map((b) => `- ${r.name}, ${b.name}: ${r.cells[b.key].execution.status}${r.cells[b.key].execution.code ? ` (${r.cells[b.key].execution.code})` : ''}. ${r.cells[b.key].execution.note ?? ''}`));
  return [
    '# Coverage matrix',
    '',
    `Generated by \`node compiler/scripts/coverage-matrix.mjs${m.mode.run ? ' --run' : ''}${m.mode.prove ? ' --prove' : ''}\` from thunder ${m.compiler} on ${m.generated}${m.mode.run ? ', on one computer: a language that is not installed there is "not run"' : ''}. Every cell is in the totals: a refused cell, one not run, and one not proved count against them.`,
    '',
    `## Execution\n\n${m.mode.run ? '✔ runs: ran and printed what the Thunder engine printed. ' : ''}◐ builds: the compiler takes it and writes the code${m.mode.run ? ', but it was not run here, so it is not counted' : ' (not run: add --run)'}. ✘ refused: the compiler refuses it for that backend, with the code.\n\n${table('execution')}\n\nTotal: ${total('execution')}.`,
    '',
    `## Type and effect checks\n\n✔: a wrong use of the construct is refused before any code is written. The check is the same for every backend, so it counts only where the backend takes the construct (✘ elsewhere).\n\n${table('checks')}\n\nTotal: ${total('checks')}.`,
    '',
    `## Proof\n\n✔ proved: for the Thunder engine, the promise holds for every input of the rule; for a language, the code Thunder wrote answers as the rule does, for every input (Z3). ◐ tested: checked on some inputs only. ·: ${m.mode.prove ? 'no promise about this construct can be written for thunder prove' : 'not run (add --prove)'}. ✘: not proved, with the reason in the JSON.\n\n${table('proof')}\n\nTotal: ${total('proof')}.`,
    '',
    `## Not supported, and why\n\n${refusals.join('\n') || 'None.'}`,
    '',
    'Not in this matrix (not measured): optimization, memory safety, and verification of the final executable.',
    '',
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2), value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
  const prove = argv.includes('--prove');
  if (prove && !has('z3', '--version')) { console.error('coverage-matrix: --prove needs Z3 (brew install z3, or apt-get install z3).'); process.exit(2); }
  const m = coverageMatrix({ run: argv.includes('--run'), prove, only: value('--only')?.split(',') ?? null });
  const md = matrixMarkdown(m);
  if (value('--json')) writeFileSync(value('--json'), `${JSON.stringify(m, null, 2)}\n`);
  if (value('--md')) writeFileSync(value('--md'), md); else if (!value('--json')) process.stdout.write(md);
  if (value('--md') || value('--json')) console.log(['execution', 'checks', 'proof'].map((d) => `${d}: ${m.summary[d].supported} of ${m.summary[d].cells}`).join('; '));
}
