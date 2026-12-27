// The speed-ups of compiled Rust (RUST_SPEEDUPS in target-rust.mjs) keep the meaning exactly. Each is checked here
// with every speed-up on and with every one off (THUNDER_RUST_REFERENCE=all, the reference code), against the Thunder
// engine, on seeded comparisons of decimals, money, and whole numbers (zeros and signs, -0, exponents far apart, 28
// digits and more, whole numbers past 64 bits), on record fields found by any spelling of their name, and on failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runWithEngine } from '../src/core/engine.mjs';
import { toRust, rustSpeedups, RUST_SPEEDUPS } from '../src/core/target-rust.mjs';
import { rustRuntime, RUST_RUNTIME } from '../src/core/rust-run.mjs';
import { runCompiledRust, RS } from './core-engines.mjs';

const skip = RS.error ? `Rust cannot be built here: ${RS.error}` : false;
const trim = (r) => ({ out: r.stdout.trim(), err: r.stderr.trim(), status: r.status });

/** Run `f` with THUNDER_RUST_REFERENCE set to `off` (or unset), as the compiler sees it when it writes the Rust. */
function withReference(off, f) {
  const was = process.env.THUNDER_RUST_REFERENCE;
  if (off == null) delete process.env.THUNDER_RUST_REFERENCE; else process.env.THUNDER_RUST_REFERENCE = off;
  try { return f(); } finally { if (was == null) delete process.env.THUNDER_RUST_REFERENCE; else process.env.THUNDER_RUST_REFERENCE = was; }
}

/** A small seeded generator (mulberry32), so a failure can be run again with the same values. */
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const digits = (rnd, n) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');
const pick = (rnd, xs) => xs[Math.floor(rnd() * xs.length)];

/** A decimal: often one of a few close values written differently (1, 1.0, 1.00, 0.999…), else a random one. */
function decimal(rnd) {
  if (rnd() < 0.35) return pick(rnd, ['0.0', '-0.0', '0.000', '1.0', '1.00', '1.000000', '0.999', '1.001', '-1.0', '-1.00', '-0.999', '10.0', '9.99', '100.000', '99.9999999999', '0.0000000000000000000000000001', '1234567890123456789012345678.5', '1234567890123456789012345678.50']);
  const whole = rnd() < 0.15 ? '0' : digits(rnd, Math.floor(rnd() * (rnd() < 0.2 ? 32 : 6)) + 1).replace(/^0+(?=\d)/, '');
  const places = Math.floor(rnd() * (rnd() < 0.2 ? 15 : 5));
  return `${rnd() < 0.4 ? '-' : ''}${whole}${places ? `.${rnd() < 0.1 ? '0'.repeat(places) : digits(rnd, places)}` : '.0'}`;
}
const money = (rnd) => { const d = decimal(rnd); return d.startsWith('-') ? `-$${d.slice(1)}` : `$${d}`; };
const whole = (rnd) => pick(rnd, ['0', '1', '-1', '10', '100', '9223372036854775807', '-9223372036854775808', '9223372036854775808', '18446744073709551616', '999999999', '1000000000', `${digits(rnd, 5).replace(/^0+(?=\d)/, '')}`, `-${digits(rnd, 3).replace(/^0+(?=\d)/, '')}`]);
const OPS = ['is below', 'is above', 'is at most', 'is at least', 'is', 'is not'];

/**
 * Comparisons that reach the runtime as values of no known kind (through a function), so the compare speed-up is
 * the code that answers them, and the same pairs written directly.
 */
function comparisons(seed) {
  const rnd = random(seed), lines = ['To check:', '  Receive a and b', '  Give [a is below b, a is above b, a is at most b, a is at least b, a is b, a is not b]', ''];
  for (let i = 0; i < 140; i++) {
    const k = rnd();
    const [a, b] = k < 0.4 ? [decimal(rnd), decimal(rnd)] : k < 0.7 ? [money(rnd), money(rnd)] : k < 0.85 ? [whole(rnd), decimal(rnd)] : [whole(rnd), whole(rnd)];
    lines.push(`say check(${a}, ${b})`, `say ${a} ${pick(rnd, OPS)} ${b}`);
  }
  // Money against zero (allowed), the largest and smallest of a list, and sorting: every one compares.
  const ms = Array.from({ length: 8 }, () => money(rnd));
  lines.push(`say check(${ms[0]}, 0)`, `say check(0, ${ms[1]})`, `Set prices to [${ms.join(', ')}]`, 'say the largest of prices', 'say the smallest of prices', 'say prices sorted');
  return `${lines.join('\n')}\n`;
}

const FIELDS = `An Item has:
  Unit price is money
  Count is whole number
  Name is text

To cost:
  Receive thing
  Give thing's unit price * thing's count

To label:
  Receive thing
  Give "{thing's Name}: {thing's UNIT PRICE}"

Set items to [an Item with unit price $2.50 and count 3 and name "Zoë", an Item with unit price $0.10 and count 7 and name "東京", an Item with unit price $10 and count 0 and name "pen"]
For each item in items:
  say cost(item)
  say label(item)
Set kept to items where count is at least 1
say count of kept
say the largest of unit price from items
Set m to {"unit price": $4, "count": 2}
say cost(m)
`;

const compare = (source, label) => {
  const r = compileCore(source, { file: 'main.thunder' });
  assert.deepEqual(r.diagnostics, [], `${label}: ${JSON.stringify(r.diagnostics)}`);
  const results = [{ ...r, module: 'main' }];
  const eng = trim(runWithEngine({ entry: results[0], cwd: '.' }));
  for (const off of [null, 'all']) {
    const rust = withReference(off, () => runCompiledRust(results, { label: `${label} (THUNDER_RUST_REFERENCE=${off ?? 'unset'})` }));
    assert.deepEqual(rust, eng, `${label}, THUNDER_RUST_REFERENCE=${off ?? 'unset'}\nCompiled Rust and the Thunder engine disagree.`);
  }
  return eng;
};

test('the switch: every speed-up on by default; THUNDER_RUST_REFERENCE names the ones to switch off', () => {
  assert.deepEqual([...rustSpeedups({})], RUST_SPEEDUPS);
  assert.deepEqual([...rustSpeedups({ THUNDER_RUST_REFERENCE: 'all' })], []);
  assert.deepEqual([...rustSpeedups({ THUNDER_RUST_REFERENCE: ' Literals , fields' })], ['compare']);
  const r = compileCore('To f:\n  Receive x\n  Give x * $0.01 + 7\n\nsay f(3)\nsay "hi"\n', { file: 'main.thunder' });
  const fast = toRust(r.program, r.info, { speedups: new Set(['literals']) }), ref = toRust(r.program, r.info, { speedups: new Set() });
  assert.match(fast, /^thread_local! \{ static LIT__0: Value = T::money\("0\.01"\); \}$/m);
  assert.match(fast, /T::mul\(x\.clone\(\), LIT__0\.with\(Value::clone\)\)/);
  assert.match(ref, /T::mul\(x\.clone\(\), T::money\("0\.01"\)\)/);
  assert.doesNotMatch(ref, /LIT__/);
  // The runtime: a speed-up switched off is a false constant, so its reference code runs; nothing else changes.
  assert.equal(rustRuntime(new Set(RUST_SPEEDUPS)), RUST_RUNTIME);
  const off = rustRuntime(new Set());
  assert.match(off, /^const SPEEDUP_COMPARE: bool = false;$/m);
  assert.match(off, /^const SPEEDUP_FIELDS: bool = false;$/m);
  assert.equal(off.replace(/: bool = false;/g, ': bool = true;'), RUST_RUNTIME);
});

test('seeded comparisons of decimals, money, and whole numbers: the same with the speed-ups on and off', { skip, timeout: 900000 }, () => {
  for (const seed of [3, 41, 2026]) {
    const eng = compare(comparisons(seed), `seed ${seed}`);
    assert.equal(eng.status, 0, `seed ${seed}: ${eng.err}`);
    assert.ok(eng.out.split('\n').length >= 280, `seed ${seed} printed every line`);
  }
});

test('record fields by any spelling of their name, and maps: the same with the speed-ups on and off', { skip, timeout: 300000 }, () => {
  const eng = compare(FIELDS, 'fields');
  assert.equal(eng.status, 0, eng.err);
  assert.match(eng.out, /^\$7\.50\nZoë: \$2\.50\n/);
});

test('failures stop at the same line with the same words, with the speed-ups on and off', { skip, timeout: 300000 }, () => {
  for (const [source, why] of [
    ['To get:\n  Receive x\n  Give x\'s colour\n\nAn Item has:\n  Name is text\n\nsay get(an Item with name "a")\n', /colour/],
    ['To get:\n  Receive x\n  Give x\'s name\n\nsay get(nothing)\n', /nothing/i],
    ['To check:\n  Receive a and b\n  Give a is below b\n\nsay check($1, 2)\n', /money/i],
    ['To check:\n  Receive a and b\n  Give a is below b\n\nsay check($1, nothing)\n', /./],
    ['To check:\n  Receive a and b\n  Give a is below b\n\nsay check(1.5, "x")\n', /./],
  ]) {
    const eng = compare(source, source);
    assert.equal(eng.status, 1, `${source}\n${eng.out}\n${eng.err}`);
    assert.match(eng.err, why);
  }
});
