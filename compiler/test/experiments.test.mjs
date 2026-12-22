// thunder experiment: small decisions as WebAssembly and as machine code. They must say exactly what Thunder's reference says,
// also at the largest numbers and where a function stops, and leave out what does not fit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { toIr } from '../src/core/ir.mjs';
import { toSmall } from '../src/core/small.mjs';
import { runWasm, MAX, MIN } from '../src/core/small-run.mjs';
import { toWasm } from '../src/core/to-wasm.mjs';
import { toLlvm, cHeader } from '../src/core/to-llvm.mjs';
import { about, checkSmall, nativeRunner, wasmRunner } from '../src/experiments.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), FILE = join(HERE, '../../examples/experiments/Decide.thunder'), CLI = join(HERE, '../src/cli.mjs');
const noClang = spawnSync('clang', ['--version']).status === 0 ? false : 'clang is not here';
const read = (src) => { const r = compileCore(src, { file: 'T.thunder' }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); const ir = toIr(r); return { ir, small: toSmall(ir) }; };
const same = (rows) => { for (const x of rows) assert.equal(x.result, 'same', `${x.name}: ${JSON.stringify(x.example)}`); };
const MATH = ['sum up|x + y', 'less|x - y', 'product|x * y', 'cut|x divided by y without the remainder', 'floor|x divided by y rounded down', 'cycle|x mod y', 'left over|the remainder of x / y', 'flip|-x - y', 'size|the absolute value of x']
  .map((l) => l.split('|')).map(([n, e]) => `To ${n} with x as whole number and y as whole number:\n  Give ${e}\n`).join('\n');
const LOOPS = `To walk with n as whole number and cap as money:
  Set total to $0
  For each i from 1 to n:
    If i is 3:
      Skip to the next one
    Increase total by $1.25 * i
    If total is more than cap:
      Leave the loop
    Repeat 2 times:
      Decrease total by $0.10
  Give total

To halve with n as whole number:
  Stop with "start above 0" when n is at most 0
  Set k to 0
  Repeat while n is not 1:
    If n mod 2 is 0:
      Set n to n divided by 2 rounded down
    Otherwise:
      Set n to n * 3 + 1
    Increase k by 1
  Give k

To use with n as whole number:
  Give halve(n) is 5
`;

test('the same as the reference: every operation, loops, stops, texts, calls, and the largest numbers', async () => {
  for (const src of [MATH, LOOPS, readFileSync(FILE, 'utf8')]) { const { ir, small } = read(src); assert.deepEqual(small.left, []); same(await checkSmall(ir, small, wasmRunner(toWasm(small), small), { runs: 600 })); }
});
test('machine code says the same', { skip: noClang, timeout: 120000 }, async () => {
  for (const src of [MATH, LOOPS, readFileSync(FILE, 'utf8')]) { const { ir, small } = read(src); same(await checkSmall(ir, small, nativeRunner(small), { runs: 600 })); }
});

test('a number that does not fit stops, exactly at the edge; division by zero has its code and line', async () => {
  const { small } = read(MATH), { call } = await runWasm(toWasm(small), small), big = { stops: { tooBig: true } }, go = (f, a, b) => { const r = call(f, [a, b]); return r.stops?.tooBig ? big : r.stops ? r.stops.code : r.gives; };
  assert.equal(go('sum_up', MAX - 1n, 1n), MAX); assert.equal(go('sum_up', MAX, 1n), big); assert.equal(go('less', MIN, 1n), big); assert.equal(go('less', MIN + 1n, 1n), MIN);
  assert.equal(go('product', MIN, -1n), big); assert.equal(go('product', -1n, MIN), big); assert.equal(go('product', MIN, 1n), MIN); assert.equal(go('product', 3037000500n, 3037000500n), big); assert.equal(go('product', 3037000499n, 3037000499n), 9223372030926249001n);
  assert.equal(go('cut', MIN, -1n), big); assert.equal(go('floor', MIN, -1n), big); assert.equal(go('left_over', MIN, -1n), 0n); assert.equal(go('cycle', MIN, -1n), 0n); assert.equal(go('size', MIN, 0n), big);
  assert.equal(go('floor', -7n, 2n), -4n); assert.equal(go('cut', -7n, 2n), -3n); assert.equal(go('cycle', -7n, 2n), 1n); assert.equal(go('left_over', -7n, 2n), -1n);
  assert.deepEqual(call('floor', [1, 0]).stops, { code: 'TC501', says: 'You divided by zero.', line: 14 }); assert.equal(call('sum_up', [2, 2]).gives, 4n, 'it starts fresh after a stop');
});
test('a stop inside a called function names the line inside it, and a loop with no end is cut off', async () => {
  const { small } = read(LOOPS), { call } = await runWasm(toWasm(small), small, { rounds: 50 });
  assert.deepEqual(call('use', [0]).stops, { code: 'TC507', says: 'start above 0', line: 14 }); assert.equal(call('halve', [27]).stops.tooLong, true); assert.equal(call('use', [5]).gives, true);
});

test('what does not fit is left out with its line; nothing is bent to fit', () => {
  const why = (src) => toSmall(toIr(compileCore(src, { file: 'T.thunder' }))).left.map((l) => `${l.line}: ${l.why}`).join(' | ');
  assert.match(why('To f with n as number:\n  Give n\n'), /"n" is a decimal number/); assert.match(why('To f with n as whole number:\n  Give n / 2\n'), /^2: Dividing with "\/"/);
  assert.match(why('To f with p as money:\n  Give p + $0.005\n'), /^2: .*part of a cent/); assert.match(why('To f with n as whole number:\n  Say n\n  Give n\n'), /^2: Saying something/);
  assert.match(why('To f with n as whole number:\n  Give 1 when n is 0\n  Give f with n - 1\n'), /calls itself|uses "f"/); assert.match(why('To f with xs as list of whole number:\n  Give 1\n'), /is a list/);
  assert.match(why('To f with n as whole number:\n  If n is 1:\n    Set k to 2\n  Give k\n'), /may not have a value yet/); assert.match(why('To f with n as whole number:\n  Give 1 when n is 0\n  Give "no"\n'), /gives text, but another line gives a whole number/);
  assert.match(why('To f with n as whole number:\n  If n is 1:\n    Give 2\n'), /may end without giving an answer/); assert.match(why('To f with a1 as text and b1 as text:\n  Give a1 is less than b1\n'), /Which text comes first/);
  assert.match(why(`To f with n as whole number:\n  Give n + ${10n ** 20n}\n`), /too big for 64 bits/);
});

test('the module asks for nothing, texts from outside keep apart, and a wrong kind of value is refused', async () => {
  const { small } = read(readFileSync(FILE, 'utf8')), bytes = toWasm(small); assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), []); assert.ok(bytes.length < 1000);
  const two = read('To same with one as text and two as text:\n  Give one is two\n').small, t = await runWasm(toWasm(two), two); assert.equal(t.call('same', ['never seen', 'nor this']).gives, false); assert.equal(t.call('same', ['never seen', 'never seen']).gives, true);
  const { call } = await runWasm(bytes, about(small)); assert.equal(call('refund', [{ money: '100' }, 30]).gives, 'approve'); assert.equal(call('refund', [{ money: '100.01' }, 30n]).gives, 'review');
  for (const bad of [[{ money: '0.005' }, 1], [{ money: 'x' }, 1], [{ money: '1' }, 1.5], [{ money: '1' }, 2n ** 63n]]) assert.throws(() => call('refund', bad)); assert.throws(() => call('access', ['admin', 1, 1]), /true or false/);
});

test('a wrong module is found: the comparison has teeth', async () => {
  const { ir, small } = read(readFileSync(FILE, 'utf8')), wrong = structuredClone(small), strict = (steps) => { for (const s of steps) { if (s.op === 'cmp' && s.f === 'le') s.f = 'lt'; for (const k of ['then', 'otherwise', 'body', 'next']) if (s[k]) strict(s[k]); } }; strict(wrong.functions[0].steps);
  const r = await checkSmall(ir, small, wasmRunner(toWasm(wrong), wrong)); assert.equal(r[0].result, 'different'); assert.match(r[0].example.inputs, /amount is \$/); assert.equal(r[1].result, 'same');
});

test('LLVM text: names and texts from a program stay data, and the machine code knows its Thunder lines', { skip: noClang }, () => {
  const { small } = read('To f with naïve as text:\n  Give "*/ \\"x\\" }" when naïve is "a"\n  Give naïve\n'), ll = toLlvm(small), h = cHeader(small); assert.doesNotMatch(h.slice(h.indexOf('Texts, by number')).split('#endif')[0].replace(/\*\/\s*$/, ''), /\*\//);
  const d = mkdtempSync(join(tmpdir(), 'thunder-ll-')); try { writeFileSync(join(d, 'a.ll'), ll); writeFileSync(join(d, 'thunder_small.h'), h); writeFileSync(join(d, 'b.c'), '#include "thunder_small.h"\nint main(void) { return sizeof(thunder_run) == 24 ? 0 : 1; }\n'); const c = spawnSync('clang', ['-Wall', '-Werror', '-Wno-override-module', '-o', 'b', 'a.ll', 'b.c'], { cwd: d, encoding: 'utf8' }); assert.equal(c.status, 0, c.stderr); assert.equal(spawnSync(join(d, 'b')).status, 0); } finally { rmSync(d, { recursive: true, force: true }); }
  assert.match(ll, /!DILocation\(line: 2,/);
});

test('thunder experiment: writes files that work on their own; exit codes', async () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-exp-')), cli = (...a) => spawnSync(process.execPath, [CLI, 'experiment', ...a], { cwd: d, encoding: 'utf8' });
  try {
    const r = cli('wasm', FILE, '--out', 'w', '--check', '--runs', '200'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /^An experiment:/); assert.match(r.stdout, /not a proof/);
    const m = await import(pathToFileURL(join(d, 'w/thunder-run.mjs'))), x = await m.runWasm(readFileSync(join(d, 'w/Decide.wasm')), JSON.parse(readFileSync(join(d, 'w/Decide.json'), 'utf8'))); assert.equal(x.call('access', ['guest', false, 2]).gives, 'deny');
    assert.equal(cli('wasm').status, 2); assert.equal(cli('wasm', FILE, '--what').status, 2); assert.equal(cli('wasm', join(HERE, '../../examples/verification/Transfer.thunder')).status, 3);
    if (!noClang) { const n = cli('native', FILE, '--out', 'n'); assert.equal(n.status, 0, n.stderr); assert.ok(existsSync(join(d, 'n/Decide.o'))); }
    const wrongOrder = spawnSync(process.execPath, [CLI, 'build', '--out', 'x', FILE], { cwd: d, encoding: 'utf8' }); assert.equal(wrongOrder.status, 2); assert.match(wrongOrder.stderr, /I don't know the option "--out"/); assert.ok(!existsSync(join(d, 'x')));
  } finally { rmSync(d, { recursive: true, force: true }); }
});
