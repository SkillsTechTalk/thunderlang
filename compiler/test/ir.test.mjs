// Thunder IR, its own evaluator, and the checks that use them: a rewrite that changes a program is found, with the inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { toIr, printIr } from '../src/core/ir.mjs';
import { runIr, value, say } from '../src/core/ir-run.mjs';
import { checkRewriting, checkEngine } from '../src/ir-check.mjs';
import { checkSimplify } from '../src/simplify-check.mjs';
import { STEP_RULES } from '../src/core/simplify.mjs';
import { testInProcess, runInProcess } from '../src/core/engine-core.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), noZ3 = findZ3().missing ?? false;
const core = (src) => { const r = compileCore(src, { file: 'main.thunder' }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r; };
const go = (src, name, args, as = 'built') => { const ir = toIr(core(src), { as }), o = runIr(ir, name, args.map((a) => value(a, ir))); return o.stops ? `${o.stops.code} line ${o.stops.line}: ${o.stops.says}` : say(o.gives); };
const SWAP = 'To swap with left as whole number and right as whole number:\n  Set left, right to right, left\n  Give (left, right)\n';
const BIG = 'To big ones with ns as list of whole number:\n  Give n * 2 for each n in ns where n is more than 3\n';
/** Every step, also the ones inside others. */
const steps = (list) => list.flatMap((s) => [s, ...steps(s.body ?? []), ...steps(s.then ?? []), ...steps(s.otherwise ?? [])]);

test('the steps say what is worked out, in order, with the line each came from', () => {
  const said = printIr(toIr(core(SWAP), { as: 'written' })); assert.match(said, /%1 = load right {2}# line 2\n {2}%2 = load left\n {2}set left %1\n {2}set right %2/);
  const ir = toIr(core(BIG)); assert.equal(ir.schema, 'thunder-ir-v1'); assert.ok(steps(ir.functions.flatMap((f) => f.steps)).every((s) => s.at === 2));
});

test('the reference evaluator: exact numbers, order, what is skipped, changes to inputs, and why it stopped', () => {
  assert.equal(go('To tax with price as money:\n  Give price * 7.25%\n', 'tax', [{ money: '19.99' }]), '$1.449275');
  assert.equal(go('To f with a1 as number and b1 as number:\n  Give a1 + b1\n', 'f', [{ number: '0.1' }, { number: '0.2' }]), '0.3');
  assert.equal(go('To f with n as whole number:\n  Give n is not 0 and 10 / n is more than 1\n', 'f', [0n]), 'no');
  assert.equal(go('To f with n as whole number:\n  Set half to 10 / n\n  Give half\n', 'f', [0n]).slice(0, 12), 'TC501 line 2');
  const grow = 'To grow with ns as list of whole number:\n  Add 4 to ns\n  Give the length of ns\n', ir = toIr(core(grow)), o = runIr(ir, 'grow', [value({ list: [1n] }, ir)]); assert.deepEqual([say(o.gives), o.inputs], ['2', ['[1, 4]']]);
});

test('what has no step is left out by name, with the reason, and never counted as the same', () => {
  const r = core('To f with day as date:\n  Give day\n\nTo g with day as date:\n  Give f with day\n\nTo h with n as whole number:\n  Give n\n'), rows = checkRewriting(r);
  assert.deepEqual(rows.map((x) => [x.name, x.result]), [['f', 'not compared'], ['g', 'not compared'], ['h', 'same']]); assert.ok(rows[0].why);
});

test('the compiler\'s own rewriting: the same as written, and each planted fault is found with the inputs that show it', () => {
  for (const src of [SWAP, BIG]) for (const x of [...checkRewriting(core(src)), ...checkEngine(core(src))]) assert.equal(x.result, 'same', JSON.stringify(x));
  const faults = [
    ['the second name read after the first was set', SWAP, (ir) => { const f = ir.functions[0], [right, , left] = f.steps, i = f.steps.findIndex((x) => x.op === 'list'); f.steps = [right, { op: 'set', name: 'left', of: right.to, at: 2 }, left, { op: 'set', name: 'right', of: left.to, at: 2 }, ...f.steps.slice(i - 2)]; }],
    ['a list that forgets its "where"', BIG, (ir) => { for (const f of ir.functions) for (const s of steps(f.steps)) if (s.op === 'for each') s.body = s.body.flatMap((x) => (x.op === 'if' ? x.then : [x])); }],
    ['"more than" turned into "at least"', BIG, (ir) => { for (const f of ir.functions) for (const s of steps(f.steps)) if (s.op === 'more') s.op = 'at least'; }],
    ['an answer off by one', BIG, (ir) => { for (const f of ir.functions) for (const s of steps(f.steps)) if (s.op === 'whole' && s.text === '2') s.text = '3'; }],
  ];
  for (const [what, src, change] of faults) { const bad = checkRewriting(core(src), { change }).find((x) => x.result === 'different'); assert.ok(bad, what); assert.match(bad.example.inputs, / is /); assert.notEqual(...bad.example.differs); }
  const limit = checkRewriting(core(BIG), { change: faults[2][2] })[0]; assert.match(limit.example.inputs, /\b3\b/, 'the edge itself is the witness');
});

test('the Thunder engine and the reference agree on every example program they can both run', () => {
  const dir = join(HERE, '../../examples'); let compared = 0;
  for (const f of readdirSync(dir, { recursive: true }).filter((x) => x.endsWith('.thunder'))) { const r = compileCore(readFileSync(join(dir, f), 'utf8'), { file: f }); if (r.ok) for (const x of [...checkRewriting(r, { runs: 60 }), ...checkEngine(r, { runs: 60 })]) { assert.notEqual(x.result, 'different', `${f} ${x.name} ${JSON.stringify(x.example)}`); if (x.result === 'same') compared++; } }
  assert.ok(compared >= 8, `${compared} compared`);
});

test('an input that may become a map, given a list: position 1 is its first item (found by comparing with the reference)', () => {
  const src = 'To look with m and n as whole number:\n  If m is nothing:\n    Set m to an empty map\n  Give m at n\n\nTest "first":\n  Expect look with ([10, 20]) and 1 to be 10\n', r = core(src);
  assert.match(testInProcess({ results: [{ ...r, path: 'main.thunder', module: 'main', kind: 'src' }], cwd: '.' }).stdout, /PASS {2}first/); assert.doesNotMatch(r.python, /return m\[n\]/);
});

test('--simplify: a fixed value put in place and an unread Set left out are proved; wrong versions are refused with an input', { skip: noZ3, timeout: 60000 }, async () => {
  const src = 'To late with days as whole number:\n  Set limit to 30\n  Set spare to days + 1\n  Give "late" when days is more than limit\n  Give "fine"\n';
  const [ok] = await checkSimplify('r.thunder', src); assert.deepEqual([ok.result, ok.rewrites], ['same', 2]); const simple = compileCore(src, { simplify: () => true }).python; assert.doesNotMatch(simple, /spare|limit/); assert.match(simple, /days > 30/);
  const again = 'To f with n as whole number:\n  Set t1 to 0\n  If n is more than 3:\n    Set t1 to 1\n  Give t1\n'; assert.deepEqual(await checkSimplify('r.thunder', again), [], 'set again: left alone');
  const wrong = (fix) => ({ stepRules: { wrong: fix } });
  const [set] = await checkSimplify('r.thunder', again, wrong((b) => { if (b[0].k !== 'set') return false; b.at(-1).e = b[0].e; b.shift(); return true; })); assert.equal(set.result, 'different'); assert.match(set.example.says, /n is \d+/);
  const [stop] = await checkSimplify('r.thunder', 'To f with n as whole number:\n  Set t1 to 10 / n\n  Give 2\n', wrong((b) => b.length > 1 && !!b.shift())); assert.equal(stop.result, 'not settled', 'a step that can stop the program is not left out (division is not modeled, so it is refused)');
  assert.ok(STEP_RULES.fixed && STEP_RULES.unread);
});

test('thunder ir: prints the steps, checks them, and says what is wrong with the command', () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-ir-')), cli = (...a) => spawnSync(process.execPath, [CLI, 'ir', ...a], { cwd: d, encoding: 'utf8' });
  try {
    writeFileSync(join(d, 'a.thunder'), SWAP); writeFileSync(join(d, 'b.thunder'), 'To f with day as date:\n  Give day\n');
    assert.match(cli('a.thunder').stdout, /swap\(left, right\)/); assert.equal(JSON.parse(cli('a.thunder', '--json').stdout).schema, 'thunder-ir-v1');
    const c = cli('a.thunder', '--check', '--runs', '50'); assert.equal(c.status, 0, c.stderr); assert.match(c.stdout, /✓ swap: the same on 50 inputs[^]*not a proof/);
    const j = JSON.parse(cli('a.thunder', '--check', '--json').stdout); assert.deepEqual([j.schema, j.evidence, j.rewriting[0].result], ['thunder-ir-check-v1', 'tested', 'same']);
    assert.equal(cli('b.thunder', '--check').status, 3); assert.equal(cli('a.thunder', '--fast').status, 2); assert.equal(cli('no.thunder').status, 2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the IR runs copies, list identity, and positions from 0 as the engine does', () => {
  const src = 'To demo with n as whole number:\n  Set grid to [[n, n], [n, n]]\n  Set shallow to a copy of grid\n  Set deep to a full copy of grid\n  Set grid at 1 at 1 to 7\n  Set row to [n]\n  Set linked to [row, row]\n  Set again to a full copy of linked\n  Set again at index 0 at index 0 to 5\n  Give "{shallow at 1 at 1} {deep at 1 at 1} {grid is the same list as shallow} {(grid at 1) is the same list as (shallow at 1)} {again at 2 at 1} {row at 1} {(again at 1) is the same one as (again at 2)}"\n';
  assert.equal(go(src, 'demo', [0n]), '7 0 no yes 5 0 yes');
  assert.equal(runInProcess({ entry: core(`${src}\nsay demo with 0\n`), cwd: '.' }).stdout, '7 0 no yes 5 0 yes\n');
});
