// Sums of exact decimals and money in compiled Rust, against the Thunder engine, on seeded random values. The Rust
// runtime adds decimals without scaling the operand that is already at the smaller exponent (thunder_runtime.rs,
// Dec::add); this checks that every sum, difference, total, and rounding is still the engine's, digit for digit,
// including negative values, zeros, 28-digit rounding, whole numbers past 64 bits, shared lists, and failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runWithEngine } from '../src/core/engine.mjs';
import { runCompiledRust, RS } from './core-engines.mjs';

const skip = RS.error ? `Rust cannot be built here: ${RS.error}` : false;
const trim = (r) => ({ out: r.stdout.trim(), err: r.stderr.trim(), status: r.status });

/** A small seeded generator (mulberry32), so a failure can be run again with the same values. */
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const digits = (rnd, n) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');

/** A decimal literal: zero to 34 whole digits and zero to 14 decimals, sometimes negative, sometimes all zeros. */
function decimal(rnd) {
  const whole = rnd() < 0.15 ? '0' : digits(rnd, Math.floor(rnd() * (rnd() < 0.2 ? 34 : 8)) + 1).replace(/^0+(?=\d)/, '');
  const places = Math.floor(rnd() * (rnd() < 0.2 ? 15 : 5));
  const frac = rnd() < 0.1 ? '0'.repeat(places) : digits(rnd, places);
  return `${rnd() < 0.4 ? '-' : ''}${whole}${places ? `.${frac}` : rnd() < 0.5 ? '.0' : ''}`;
}
const money = (rnd) => { const d = decimal(rnd).replace(/^(-?)/, '$1$$'); return d.endsWith('.0') ? d.slice(0, -2) : d; };
const whole = (rnd) => { const edges = ['9223372036854775807', '-9223372036854775808', '9223372036854775808', '18446744073709551615', '4294967295', '999999999', '1000000000', '0']; return rnd() < 0.5 ? edges[Math.floor(rnd() * edges.length)] : `${rnd() < 0.4 ? '-' : ''}${digits(rnd, Math.floor(rnd() * 25) + 1).replace(/^0+(?=\d)/, '')}`; };

function program(seed) {
  const rnd = random(seed), lines = [];
  for (let i = 0; i < 120; i++) {
    const kind = rnd();
    if (kind < 0.45) { const a = decimal(rnd), b = decimal(rnd); lines.push(`say ${a} + ${b}`, `say ${a} - ${b}`); }
    else if (kind < 0.7) { const a = money(rnd), b = money(rnd); lines.push(`say ${a} + ${b}`, `say ${a} - ${b}`, `say round (${a} + ${b}) to 2 places`); }
    else if (kind < 0.85) { const a = whole(rnd), b = whole(rnd); lines.push(`say ${a} + ${b}`, `say ${a} - ${b}`, `say ${a} + ${decimal(rnd)}`); }
    else { const xs = Array.from({ length: Math.floor(rnd() * 6) + 1 }, () => decimal(rnd)); lines.push(`say the sum of [${xs.join(', ')}]`); }
  }
  // Shared lists: a total seen through either name, after a change through the other.
  const xs = Array.from({ length: 5 }, () => money(rnd));
  lines.push(`Set prices to [${xs.join(', ')}]`, 'Set same to prices', `Add ${money(rnd)} to same`, 'say the sum of prices', 'Set total to $0', 'For each p in same:', '  Increase total by p', 'say total', `Decrease total by ${money(rnd)}`, 'say total');
  return `${lines.join('\n')}\n`;
}

const compare = (source, label) => {
  const r = compileCore(source, { file: 'main.thunder' });
  assert.deepEqual(r.diagnostics, [], `${label}: ${JSON.stringify(r.diagnostics)}`);
  const results = [{ ...r, module: 'main' }];
  const eng = trim(runWithEngine({ entry: results[0], cwd: '.' }));
  const rust = runCompiledRust(results, { label });
  assert.deepEqual(rust, eng, `${label}\nCompiled Rust and the Thunder engine disagree.`);
  return eng;
};

test('seeded sums and differences: compiled Rust gives exactly what the engine gives', { skip, timeout: 600000 }, () => {
  for (const seed of [1, 29, 2026]) {
    const eng = compare(program(seed), `seed ${seed}`);
    assert.equal(eng.status, 0, `seed ${seed}: ${eng.err}`);
    assert.ok(eng.out.split('\n').length > 250, `seed ${seed} printed every line`);
  }
});

test('edge cases: zeros and signs, 28-digit rounding, carries, and decimals far apart', { skip, timeout: 300000 }, () => {
  const eng = compare([
    'say 0 - 0.0', 'say -0.0 + -0.0', 'say -0.0 + 0.0', 'say 0.000 + -0.00', 'say -1.5 + 1.5', 'say 1.50 - 1.5',
    'say 0.1 + 0.2', 'say 999999999.999999999 + 0.000000001', 'say 1000000000 - 0.000000001',
    'say 1234567890123456789012345678 + 0.5', 'say 1234567890123456789012345677 + 0.5', 'say 9999999999999999999999999999 + 1',
    'say 0.0000000000000000000000000001 + 100000000000000000000000000000', 'say 1 / 3 + 1 / 3', 'say -$4.105 + $0.005',
    'say round ($2.345 + $0.0) to 2 places', 'say round (-$2.345 - $0.0) to 2 places', 'say $0.01 * 7 + $0.03',
    'say 9223372036854775807 + 1', 'say -9223372036854775808 - 1', 'say 9223372036854775807 + 0.5',
    'say the sum of an empty list', 'say the sum of [$1.10, $2.205, -$3.305]', 'say the average of [0.1, 0.2, 0.3]',
  ].join('\n'), 'edge cases');
  assert.equal(eng.status, 0, eng.err);
});

test('failures stop at the same line with the same words', { skip, timeout: 300000 }, () => {
  for (const [source, why] of [
    ['say add up(1.5, 2)\nsay add up($5, 1)\nsay "not reached"', /money/i],
    ['say add up(-0.5, $1)', /money/i],
    ['say add up(nothing, 1.5)', /nothing/i],
    ['say add up(0.25, "x")', /./],
  ]) {
    // The values reach "+" through a function that does not say their kinds, so the stop happens while it runs.
    const eng = compare(`To add up:\n  Receive a and b\n  Give a + b\n\n${source}\n`, source);
    assert.equal(eng.status, 1, source);
    assert.match(eng.err, why);
  }
});
