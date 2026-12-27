// Promises about a list of any length, by a loop invariant Z3 checks (list-induction.mjs), and promises that check nothing
// because no input or no answer can keep them (prove.mjs, "contract"). Each "Proven for lists of any length" here is checked
// again, by this file alone: Thunder's engine runs the rule on every list of 0 to 5 items from -2 to 2 (3,906 lists) and on
// long lists (up to 60 items), and a plain JavaScript function written for this test says whether the promise holds.
// Each example is run again in Thunder and breaks the promise there too.
// Tests that need Z3 are skipped without it, except in CI (THUNDER_REQUIRE_Z3=1), where they must run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineClaims, readClaims, testClaims, answerFor } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { proveAnyLength } from '../src/list-induction.mjs';
import { promiseGaps } from '../src/promise-gaps.mjs';
import { findZ3 } from '../src/solver-z3.mjs';
import { compileCore } from '../src/core/index.mjs';
import { engineForCalls } from '../src/core/engine-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), EX = join(HERE, '../../examples/verification');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;
const cli = (args, cwd, env) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', ...(env ? { env } : {}) });
const temp = (files) => { const d = mkdtempSync(join(tmpdir(), 'thunder-any-length-')); for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s); return d; };
const setOf = (src, name = 'r.thunder') => { const r = inlineClaims(name, src); assert.equal(r.ok, true, JSON.stringify(r.problems)); return r.sets[0]; };
const file = (src, name = 'r.thunder') => [{ path: name, source: src }];

// ── Every list of 0 to 5 items from -2 to 2, and some long ones (a fixed seed, so each run is the same) ──
const VALUES = [-2, -1, 0, 1, 2];
const SHORT = [[]];
for (let n = 1, last = [[]]; n <= 5; n++) { last = last.flatMap((l) => VALUES.map((v) => [...l, v])); SHORT.push(...last); }
let seed = 7; const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const LONG = Array.from({ length: 40 }, (_, i) => Array.from({ length: 6 + i + (i % 3) * 7 }, () => VALUES[Math.floor(rand() * 5)]));
LONG.push(Array(60).fill(2), Array(60).fill(-2), Array(31).fill(0));

const ITEMS = '  Needs scores where it is not between -2 and 2 is empty\n';
const rule = (name, body, promise, { needs = ITEMS } = {}) => `To ${name} with scores as list of whole number:\n${needs}  Promise "p": ${promise}\n${body}`;
const STOP = Symbol('stops');
function engineFor(src, name) {
  const r = compileCore(src, { file: 'r.thunder' }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  const run = engineForCalls({ results: [r] }), f = r.program.body.find((b) => b.k === 'func' && b.text === name);
  return (l) => { try { const v = run.call(run.mods[0], f, [l.map((x) => BigInt(x))]); return typeof v === 'bigint' ? Number(v) : v; } catch { return STOP; } };
}
const sum = (l) => l.reduce((a, b) => a + b, 0);

// Each rule (a For each loop) with its answer in plain JavaScript, and promises with what is true of them for every list.
const BODIES = {
  positives: ['  Set total to 0\n  For each score in scores:\n    If score is above 0:\n      Increase total by score\n  Give total\n', (l) => sum(l.filter((x) => x > 0))],
  'count up': ['  Set n to 0\n  For each score in scores:\n    Increase n by 1\n  Give n\n', (l) => l.length],
  doubled: ['  Set t to 0\n  For each score in scores:\n    Increase t by 2 * score\n  Give t\n', (l) => 2 * sum(l)],
  'skip zeros': ['  Set t to 0\n  For each s in scores:\n    If s is 0:\n      Skip to the next one\n    Increase t by 3 * s\n  Give t\n', (l) => 3 * sum(l)],
  'has negatives': ['  Set seen to no\n  For each s in scores:\n    If s is below 0:\n      Set seen to yes\n  Give seen\n', (l) => l.some((x) => x < 0)],
  highest: ['  Set best to -2\n  For each s in scores:\n    If s is above best:\n      Set best to s\n  Give best\n', (l) => Math.max(-2, ...l)],
  'one more': ['  Set t to 0\n  For each s in scores:\n    Increase t by s\n  Give t + 1\n', (l) => sum(l) + 1],
  'one too many': ['  Set total to 0\n  For each score in scores:\n    If score is above 0:\n      Increase total by score + 1\n  Give total\n', (l) => sum(l.filter((x) => x > 0).map((x) => x + 1))],
  'ten left': ['  Set left to 10\n  For each s in scores:\n    If s is above 0:\n      Decrease left by s\n  Give left\n', (l) => 10 - sum(l.filter((x) => x > 0))],
};
// [rule, promise, holds(list, answer), expected result for lists of any length]
// "unverified": true for every list, but not something the loop invariant can say (a where, a fixed most): never Proven.
const CASES = [
  ['positives', 'the answer is at least 0', (l, a) => a >= 0, 'proven'],
  ['positives', 'the answer is at most 2 * the count of scores', (l, a) => a <= 2 * l.length, 'proven'],
  ['positives', 'the answer is at least the sum of scores', (l, a) => a >= sum(l), 'proven'],
  ['positives', 'when scores is empty, the answer is 0', (l, a) => l.length > 0 || a === 0, 'proven'],
  ['positives', 'the answer is at most 6', (l, a) => a <= 6, 'violated'], // 4 items of 2 already
  ['positives', 'the answer is at most 8', (l, a) => a <= 8, 'violated'], // only from 5 items on
  ['positives', 'the answer is the sum of (scores where it is above 0)', (l, a) => a === sum(l.filter((x) => x > 0)), 'unverified'],
  ['count up', 'the answer is the count of scores', (l, a) => a === l.length, 'proven'],
  ['count up', 'the answer is below the count of scores', (l, a) => a < l.length, 'violated'],
  ['doubled', 'the answer is 2 * the sum of scores', (l, a) => a === 2 * sum(l), 'proven'],
  ['doubled', 'the answer is the sum of scores', (l, a) => a === sum(l), 'violated'],
  ['skip zeros', 'the answer is 3 * the sum of scores', (l, a) => a === 3 * sum(l), 'proven'],
  ['has negatives', 'when the answer is yes, the sum of scores is below 2 * the count of scores', (l, a) => a !== true || sum(l) < 2 * l.length, 'proven'],
  ['has negatives', 'when the answer is no, the sum of scores is at least 0', (l, a) => a !== false || sum(l) >= 0, 'proven'],
  ['has negatives', 'when the answer is no, the sum of scores is above 0', (l, a) => a !== false || sum(l) > 0, 'violated'], // the empty list
  ['highest', 'the answer is between -2 and 2', (l, a) => a >= -2 && a <= 2, 'proven'],
  ['highest', 'when scores is empty, the answer is -2', (l, a) => l.length > 0 || a === -2, 'proven'],
  ['highest', 'the answer is at least 0', (l, a) => a >= 0, 'violated'],
  ['one more', 'the answer is the sum of scores + 1', (l, a) => a === sum(l) + 1, 'proven'],
  ['one too many', 'the answer is at most 2 * the count of scores', (l, a) => a <= 2 * l.length, 'violated'],
  ['ten left', 'the answer is at most 10', (l, a) => a <= 10, 'proven'],
  ['ten left', 'the answer is at least 0', (l, a) => a >= 0, 'violated'], // from 6 items of 2 on
];

test('for lists of any length: each result agrees with every list of up to 5 items and with long lists, run in Thunder', { skip, timeout: 300000 }, async () => {
  for (const [name, then, holds, want] of CASES) {
    const [body, js] = BODIES[name], src = rule(name, body, then), eng = engineFor(src, name), label = `${name}: ${then}`;
    for (const l of [[2, -1, 0, 1], [], ...LONG.slice(0, 3)]) assert.deepEqual(eng(l), js(l), `${label}: the engine and JavaScript agree on ${JSON.stringify(l)}`);
    const r = await proveClaims(file(src), setOf(src)), c = r.claims[0];
    assert.equal(c.evidenceLevel, want === 'unverified' ? 'unverified' : want, `${label}\n${c.reason ?? ''}`);
    assert.deepEqual(r.lists, [{ input: 'scores', most: null, from: '-2', to: '2' }], label);
    if (want === 'proven') {
      assert.equal(c.method, 'invariant', label); assert.equal(c.scope, 'for lists of any length (scores)', label);
      assert.deepEqual(c.proof.checked, ['starts', 'keeps', 'ends']); assert.ok(c.proof.invariant.length, label);
      for (const l of [...SHORT, ...LONG]) assert.ok(holds(l, eng(l)), `${label}: Proven, and ${JSON.stringify(l)} breaks it`);
    } else if (want === 'violated') {
      const l = c.example.values.scores;
      assert.ok(Array.isArray(l) && l.every((x) => x >= -2 && x <= 2), `${label}: the example ${JSON.stringify(l)} is a list the Needs allow`);
      assert.equal(holds(l, eng(l)), false, `${label}: ${JSON.stringify(l)} breaks it when Thunder runs it again`);
      assert.equal(c.example.replayed, 'thunder');
    } else {
      assert.equal(c.why, 'longer-lists', label); assert.equal(c.provenUpTo, 4, label);
      assert.match(c.reason, /Proven for lists of up to 4 items, and not settled for longer ones/);
      for (const l of SHORT) assert.ok(holds(l, eng(l)), `${label}: ${JSON.stringify(l)}`);
    }
  }
});

test('the worked example: with its most count, each promise is also proven for any length; without it, for any length only that way', { skip }, async () => {
  const src = readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8'), set = setOf(src, 'BonusPoints.thunder');
  const r = await proveClaims(file(src, 'BonusPoints.thunder'), set);
  assert.deepEqual(r.claims.map((c) => [c.evidenceLevel, c.scope, c.method, c.proof?.scope]), [1, 2, 3].map(() => ['proven', 'for lists of up to 4 items (scores)', 'invariant', 'for lists of any length (scores)']));
  assert.deepEqual(r.lists, [{ input: 'scores', most: 4, from: '-2', to: '2' }]);
  assert.equal(r.anyLength.method, 'invariant'); assert.equal(r.anyLength.line, 8);
  assert.ok(r.anyLength.kept.includes('total is at least 0'));
  assert.ok(r.anyLength.dropped.some((d) => d.text === 'total is at most 0' && d.why === 'not kept by every round'), JSON.stringify(r.anyLength.dropped));
  const any = src.replace('  Needs the count of scores is at most 4\n', ''), a = await proveClaims(file(any, 'Any.thunder'), setOf(any, 'Any.thunder'));
  assert.equal(a.status, 'proven');
  assert.deepEqual(a.claims.map((c) => [c.evidenceLevel, c.scope, c.method]), [1, 2, 3].map(() => ['proven', 'for lists of any length (scores)', 'invariant']));
  assert.deepEqual(a.inputs, ['scores: a list of whole numbers of any length, each from -2 to 2']);
  assert.deepEqual(a.given, ['scores where it is not between -2 and 2 is empty'], 'the Needs as written: nothing added');
  assert.equal(a.identity.encoding, 'thunder-encoding-3');
  // Each candidate is checked, never assumed: a rule that starts at 1 breaks "nothing for no scores", found on the empty list.
  const one = any.replace('Set total to 0', 'Set total to 1'), b = await proveClaims(file(one), setOf(one));
  const third = b.claims.find((c) => c.id === 'BONUS-POINTS-3');
  assert.equal(third.evidenceLevel, 'violated'); assert.deepEqual(third.example.values.scores, []);
  assert.ok(b.anyLength.dropped.some((d) => /nothing for no scores/.test(d.text) && d.why === 'not true before the first item'), JSON.stringify(b.anyLength.dropped));
});

test('what is not followed for a list of any length falls back, with the reason; a rule without a list is reported as before', { skip }, async () => {
  const fallback = async (body, re, promise = 'the answer is at least 0') => {
    const src = rule('f', body, promise), any = await proveAnyLength(file(src), setOf(src), { path: z3.path });
    assert.equal(any.ok, false, body); assert.match(any.reason, re, body);
    const r = await proveClaims(file(src), setOf(src));
    assert.notEqual(r.claims[0].evidenceLevel, 'proven', body);
  };
  await fallback('  Set t to 0\n  For each s in scores:\n    If s is 2:\n      Give 9\n    Increase t by 1\n  Give t\n', /Giving an answer or stopping inside a loop over a list of any length/);
  await fallback('  Set t to 0\n  For each s in scores:\n    If s is below 0:\n      Leave the loop\n    Increase t by 1\n  Give t\n', /Leaving the loop inside a loop over a list of any length/);
  await fallback('  Set t to 0\n  For each s in scores:\n    Increase t by the count of scores\n  Give t\n', /uses the whole list/);
  await fallback('  Give the smallest of scores\n', /only its count, its sum/);
  await fallback('  Give the sum of scores\n', /no For each loop/);
  // Money that the loop adds up: an unlimited list could need more than the 28 digits Thunder keeps.
  await fallback('  Set t to $0\n  For each s in scores:\n    Increase t by $1\n  Give t\n', /money that the loop changes/, 'the answer is at least $0');
  // A rule with no list, and a rule that proves nothing new: no "method", no "anyLength", no "contract".
  const plain = 'To double with n as whole number:\n  Promise "even": the answer is n + n\n  Give 2 * n\n', p = await proveClaims(file(plain), setOf(plain));
  assert.equal(p.status, 'proven'); for (const k of ['anyLength', 'contract', 'lists']) assert.equal(k in p, false, k); assert.equal('method' in p.claims[0], false);
  const refund = readFileSync(join(EX, 'RefundPromises.thunder'), 'utf8'), q = await proveClaims(file(refund, 'RefundPromises.thunder'), setOf(refund, 'RefundPromises.thunder'));
  assert.equal(q.status, 'proven'); assert.equal('contract' in q, false); assert.equal(q.claims.length, 4);
});

test('without Z3, nothing about a list of any length is proved, and it says why; testing without a most count is refused as before', { skip: process.platform === 'win32' ? 'shell scripts' : false }, async () => {
  const src = readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8').replace('  Needs the count of scores is at most 4\n', ''), set = setOf(src);
  const none = await proveClaims(file(src), set, { env: { PATH: '/nowhere' } });
  assert.equal(none.status, 'incomplete');
  for (const c of none.claims) { assert.equal(c.evidenceLevel, 'unverified'); assert.match(c.reason, /Z3 is not installed[\s\S]*proved only by Z3, with a loop invariant/); }
  assert.match(testClaims(file(src), set).claims[0].reason, /no most count is not modeled/);
  const d = temp({ 'Any.thunder': src });
  try {
    const r = cli(['prove', 'Any.thunder', '--solver', 'z3'], d, { ...process.env, PATH: join(d, 'none'), THUNDER_Z3: '' });
    assert.equal(r.status, 3, r.stdout + r.stderr); assert.match(r.stdout, /Z3 is not installed/);
    // With a most count, and no Z3: the bounded result as before, and no method (nothing was proved).
    const b = await proveClaims(file(readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8')), setOf(readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8')), { env: { PATH: '/nowhere' } });
    assert.equal(b.status, 'incomplete'); assert.equal(b.claims[0].scope, 'for lists of up to 4 items (scores)'); assert.equal('anyLength' in b, false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the command: words and JSON say the method and the scope; the report for two functions keeps its shape', { skip }, () => {
  const any = readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8').replace('  Needs the count of scores is at most 4\n', '');
  const d = temp({ 'Any.thunder': any, 'Two.thunder': `${any}\nTo double with n as whole number:\n  Promise "even": the answer is n + n\n  Give 2 * n\n`, 'Bonus.thunder': readFileSync(join(EX, 'BonusPoints.thunder'), 'utf8') });
  try {
    const t = cli(['prove', 'Any.thunder', '--solver', 'z3'], d);
    assert.equal(t.status, 0, t.stdout + t.stderr);
    assert.match(t.stdout, /scores: a list of whole numbers of any length, each from -2 to 2/);
    assert.match(t.stdout, /✔ Proven +BONUS-POINTS-1[^\n]*\n[^\n]*\n +Proven for lists of any length \(scores\)\.\n +By a loop invariant Z3 checked, below\./);
    assert.match(t.stdout, /The loop on line 7, for lists of any length\. Z3 checked that each of these is true before the first item and\n +stays true after every item/);
    assert.match(t.stdout, /^ {4}total is at least 0$/m);
    assert.match(t.stdout, /Proven means: for the inputs above, for lists of any length \(scores\)/);
    assert.doesNotMatch(t.stdout, /A longer list is not covered/);
    const j = JSON.parse(cli(['prove', 'Any.thunder', '--solver', 'z3', '--json'], d).stdout);
    assert.equal(j.schema, 'thunder-claims-proof-v1');
    assert.deepEqual(j.claims.map((c) => [c.evidenceLevel, c.method, c.scope]), [1, 2, 3].map(() => ['proven', 'invariant', 'for lists of any length (scores)']));
    const b = cli(['prove', 'Bonus.thunder', '--solver', 'z3'], d);
    assert.match(b.stdout, /Only for lists of up to 4 items \(scores\), as the Needs say\. A promise also proven for lists of any length says so below\./);
    assert.match(b.stdout, /Proven for lists of up to 4 items \(scores\)\.\n +Also proven for lists of any length \(scores\), by a loop invariant Z3 checked, below\./);
    const two = JSON.parse(cli(['prove', 'Two.thunder', '--solver', 'z3', '--json'], d).stdout);
    assert.equal(two.schema, 'thunder-claims-report-v1'); assert.equal(two.status, 'proven');
    assert.deepEqual(two.results.map((r) => [r.kind, r.schema, r.status, r.lists ? r.lists[0].most : 'none', r.claims[0].method ?? null]), [['inline', 'thunder-claims-proof-v1', 'proven', null, 'invariant'], ['inline', 'thunder-claims-proof-v1', 'proven', 'none', null]]);
    // A broken promise found only in a longer list: a real example, run again in Thunder, kept as a test when it says one answer.
    writeFileSync(join(d, 'Eight.thunder'), rule('bonus', BODIES.positives[0], 'the answer is at most 8'));
    const e = JSON.parse(cli(['prove', 'Eight.thunder', '--solver', 'z3', '--json'], d).stdout);
    assert.equal(e.status, 'violated'); const l = e.claims[0].example.values.scores;
    assert.ok(l.length >= 5 && sum(l.filter((x) => x > 0)) > 8, JSON.stringify(l)); assert.equal(e.claims[0].example.replayed, 'thunder');
    writeFileSync(join(d, 'Count.thunder'), rule('count up', BODIES['count up'][0], 'the answer is 0'));
    const k = cli(['prove', 'Count.thunder', '--solver', 'z3'], d);
    assert.equal(k.status, 1); assert.match(k.stdout, /Keep it as a test:\n +Test "COUNT-UP-1: p":\n +Expect count up with \[-?\d\] to be 0/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ── Guarantees that check nothing ──
test('Needs that no input meets, and promises no answer keeps together, are reported and never Proven', { skip }, async () => {
  // In 2.9.0 both were Proven: the rule stops for every input the given allows, and a stop is not an answer.
  const ready = 'To ready with x as whole number:\n  Give yes when x is above 1000\n  Stop "not ready yet"\n';
  const claims = readClaims(JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'Ready.thunder', name: 'ready' }, inputs: { x: 'whole number' }, given: ['x is at most 10'],
    claims: [{ id: 'R1', says: 'never yes', never: 'answer is yes' }, { id: 'R2', says: 'never no', never: 'answer is no' }, { id: 'R3', says: 'small', then: 'x is at most 10' }] })).claims;
  const r = await proveClaims(file(ready, 'Ready.thunder'), claims);
  assert.deepEqual(r.claims.map((c) => [c.id, c.evidenceLevel, c.why ?? null]), [['R1', 'unverified', 'contradictory'], ['R2', 'unverified', 'contradictory'], ['R3', 'unverified', 'always-true']]);
  assert.deepEqual(r.contract, { promises: 'contradictory', claims: ['R1', 'R2'], says: 'No answer keeps "never yes" and "never no" together, for any input the Needs allow: these promises contradict each other.' });
  assert.equal(r.status, 'incomplete');
  // Promises that contradict each other, in a rule that answers: each one it breaks is Violated, with its example, and the
  // report names the two that cannot both hold (not the third, which is fine with either).
  const c = 'To score with x as whole number:\n  Needs x is at least 0\n  Promise "big": the answer is at least 5\n  Promise "small": the answer is at most 3\n  Promise "any": the answer is at least 0\n  Give 4\n';
  const s = await proveClaims(file(c), setOf(c));
  assert.deepEqual(s.claims.map((x) => x.evidenceLevel), ['violated', 'violated', 'proven']);
  assert.deepEqual(s.contract.claims, ['SCORE-1', 'SCORE-2']);
  // One promise that contradicts itself.
  const self = 'To score with x as whole number:\n  Promise "odd": the answer is above 5 and the answer is below 3\n  Give 4\n', o = await proveClaims(file(self), setOf(self));
  assert.match(o.contract.says, /^No answer keeps "odd", for any input the Needs allow: the promise contradicts itself\.$/);
  // Needs that no input meets: every promise is about nothing.
  const never = 'To score with x as whole number:\n  Needs x is above 5\n  Needs x is below 3\n  Promise "any": the answer is at least 0\n  Give 4\n', n = await proveClaims(file(never), setOf(never));
  assert.deepEqual(n.claims.map((x) => [x.evidenceLevel, x.why]), [['unverified', 'empty']]);
  assert.equal(n.contract.needs, 'impossible');
  const d = temp({ 'Ready.thunder': ready, 'Ready.claims.json': JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'Ready.thunder', name: 'ready' }, inputs: { x: 'whole number' }, given: ['x is at most 10'], claims: [{ id: 'R1', says: 'never yes', never: 'answer is yes' }, { id: 'R2', says: 'never no', never: 'answer is no' }] }) });
  try {
    const t = cli(['prove', 'Ready.claims.json', '--solver', 'z3'], d);
    assert.equal(t.status, 3, t.stdout); assert.match(t.stdout, /! No answer keeps "never yes" and "never no" together/); assert.doesNotMatch(t.stdout, /Proven/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ── The reference case: RefundPromises, all four promises ──
const REFUND = readFileSync(join(EX, 'RefundPromises.thunder'), 'utf8');
const GIVE = '  Give "approve" when amount is at most $100 and days is at most 30\n';
// Each comparison of the rule changed, one at a time: its operator, or its number by one cent or one day. [change, promise it breaks, the input]
const MUTANTS = [
  ['amount is less than $100', 'REFUND-4', /amount is \$100\.00/],
  ['amount is at most $99.99', 'REFUND-4', /amount is \$100\.00/],
  ['amount is at most $100.01', 'REFUND-2', /amount is \$100\.01/],
  ['amount is at least $100', 'REFUND-', /amount is/],
  ['amount is above $100', 'REFUND-', /amount is/],
  ['days is less than 30', 'REFUND-4', /days is 30\b/],
  ['days is at most 29', 'REFUND-4', /days is 30\b/],
  ['days is at most 31', 'REFUND-1', /days is 31\b/],
  ['days is at least 30', 'REFUND-', /days is/],
  ['days is above 30', 'REFUND-', /days is/],
];
const mutate = (change) => { const [part] = change.split(' is '); const was = part === 'amount' ? 'amount is at most $100' : 'days is at most 30'; return REFUND.replace(GIVE, GIVE.replace(was, change)); };

test('RefundPromises: all four promises proven; each comparison changed is caught, with an example on the edge, run again in Thunder', { skip, timeout: 120000 }, async () => {
  assert.equal(REFUND.split(GIVE).length, 2);
  const r = await proveClaims(file(REFUND, 'RefundPromises.thunder'), setOf(REFUND, 'RefundPromises.thunder'));
  assert.deepEqual(r.claims.map((c) => [c.id, c.evidenceLevel]), [1, 2, 3, 4].map((n) => [`REFUND-${n}`, 'proven']));
  for (const [change, id, edge] of MUTANTS) {
    const src = mutate(change); assert.notEqual(src, REFUND, change); assert.ok(src.includes(change), change);
    const m = await proveClaims(file(src, 'RefundPromises.thunder'), setOf(src, 'RefundPromises.thunder'));
    const broke = m.claims.filter((c) => c.evidenceLevel === 'violated');
    assert.equal(m.status, 'violated', change);
    assert.ok(broke.some((c) => c.id.startsWith(id)), `${change}: ${broke.map((c) => c.id)}`);
    for (const c of broke) { assert.equal(c.example.replayed, 'thunder', change); assert.match(c.example.says, /^amount is \$[\d.,]+ and days is \d+$/); }
    assert.match(broke.find((c) => c.id.startsWith(id)).example.says, edge, change);
  }
});

test('RefundPromises without its first promise: still proven, and --complete shows the input both answers keep', { skip }, async () => {
  const first = '  Promise "only eligible requests are approved":\n    when the answer is "approve", days is at most 30\n';
  assert.equal(REFUND.split(first).length, 2);
  const copy = REFUND.replace(first, ''), set = setOf(copy, 'Copy.thunder');
  assert.equal(set.claims.length, 3);
  const p = await proveClaims(file(copy, 'Copy.thunder'), set);
  assert.equal(p.status, 'proven', 'every promise left still holds: a passing proof does not show the gap');
  const g = await promiseGaps(file(copy, 'Copy.thunder'), set, { useSolver: true });
  assert.equal(g.verdict, 'several-answers');
  const [s] = g.several; assert.deepEqual(s.answers, ['"approve"', '"review"']);
  assert.ok(Number(s.example.values.days) > 30 && Number(s.example.values.amount) <= 100, JSON.stringify(s.example.values));
  const all = await promiseGaps(file(REFUND, 'RefundPromises.thunder'), setOf(REFUND, 'RefundPromises.thunder'), { useSolver: true });
  assert.equal(all.verdict, 'one-answer');
  const d = temp({ 'Copy.thunder': copy });
  try { const t = cli(['prove', 'Copy.thunder', '--complete', '--solver', 'z3'], d); assert.equal(t.status, 0, t.stdout); assert.match(t.stdout, /More than one allowed answer/); } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the boundary grid: $99.99, $100.00 and $100.01 on days 29, 30 and 31, in Thunder\'s engine', () => {
  const set = setOf(REFUND, 'RefundPromises.thunder'), files = file(REFUND, 'RefundPromises.thunder');
  const expect = { '99.99': ['approve', 'approve', 'review'], '100.00': ['approve', 'approve', 'review'], '100.01': ['review', 'review', 'review'] };
  for (const [amount, row] of Object.entries(expect)) for (const [i, days] of [29, 30, 31].entries()) assert.equal(answerFor(files, set, { amount, days }), row[i], `$${amount} on day ${days}`);
});
