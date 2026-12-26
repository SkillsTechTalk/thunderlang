// Proofs about a list, with a most count: the model of a list (verify-model.mjs, thunder-encoding-3) checked against
// every list there is. All 781 lists of 0 to 4 whole numbers from -2 to 2 are written out here, by this file alone, and
// each rule is run on each of them in Thunder's engine and in a plain JavaScript function written for this test. The
// solver's answers (Proven, or an example) are then checked against what that enumeration says is true.
// Tests that need Z3 are skipped without it, except in CI (THUNDER_REQUIRE_Z3=1), where they must run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineClaims, claimModel, claimRunner, testClaims, listBounds } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { findZ3 } from '../src/solver-z3.mjs';
import { valueOf, int, plus } from '../src/verify-model.mjs';
import { compileCore } from '../src/core/index.mjs';
import { engineForCalls } from '../src/core/engine-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;

// ── Every list: lengths 0 to 4, each item -2 to 2. 1 + 5 + 25 + 125 + 625 = 781. ──
const VALUES = [-2, -1, 0, 1, 2];
const ALL = [[]];
for (let n = 1, last = [[]]; n <= 4; n++) { last = last.flatMap((l) => VALUES.map((v) => [...l, v])); ALL.push(...last); }

const NEEDS = '  Needs the count of scores is at most 4\n  Needs scores where it is not between -2 and 2 is empty\n';
const rule = (name, body, { needs = NEEDS, promises = '' } = {}) => `To ${name} with scores as list of whole number:\n${needs}${promises}${body}`;
const STOP = Symbol('stops');

// Each rule, with what it gives written again in plain JavaScript (STOP: the rule stops).
const RULES = {
  total: [rule('total', '  Give the sum of scores\n'), (l) => l.reduce((a, b) => a + b, 0)],
  positives: [rule('positives', '  Set t to 0\n  For each s in scores:\n    If s is above 0:\n      Increase t by s\n  Give t\n'), (l) => l.filter((x) => x > 0).reduce((a, b) => a + b, 0)],
  'count above': [rule('count above', '  Give the count of (scores where it is above 0)\n'), (l) => l.filter((x) => x > 0).length],
  third: [rule('third', '  Give scores at 3\n'), (l) => (l.length >= 3 ? l[2] : STOP)],
  'first index': [rule('first index', '  Give scores at index 0\n'), (l) => (l.length >= 1 ? l[0] : STOP)],
  'second item': [rule('second item', '  Give scores at 2 otherwise 0\n'), (l) => (l.length >= 2 ? l[1] : 0)],
  smallest: [rule('smallest', '  Give the smallest of scores\n'), (l) => (l.length ? Math.min(...l) : STOP)],
  largest: [rule('largest', '  Give the largest of scores\n'), (l) => (l.length ? Math.max(...l) : STOP)],
  'last one': [rule('last one', '  Give the last of scores\n'), (l) => (l.length ? l.at(-1) : STOP)],
  'first one': [rule('first one', '  Give the first of scores\n'), (l) => (l.length ? l[0] : STOP)],
  'has zero': [rule('has zero', '  Give yes when 0 is in scores\n  Give no\n'), (l) => l.includes(0)],
  'count unless empty': [rule('count unless empty', '  If scores is empty:\n    Give -1\n  Give the count of scores\n'), (l) => (l.length ? l.length : -1)],
  'until negative': [rule('until negative', '  Set t to 0\n  For each s in scores:\n    If s is negative:\n      Leave the loop\n    Increase t by 1\n  Give t\n'), (l) => { let t = 0; for (const x of l) { if (x < 0) break; t++; } return t; }],
  'skip zeros': [rule('skip zeros', '  Set t to 0\n  For each s in scores:\n    If s is 0:\n      Skip to the next one\n    Increase t by 3 * s\n  Give t\n'), (l) => l.filter((x) => x !== 0).reduce((a, x) => a + 3 * x, 0)],
  tripled: [rule('tripled', '  Give the sum of (x * 3 - 1 for each x in scores where x is not 0)\n'), (l) => l.filter((x) => x !== 0).reduce((a, x) => a + x * 3 - 1, 0)],
  'pointed item': [rule('pointed item', '  Give scores at (scores at 1 otherwise 1) otherwise 9\n'), (l) => { const p = l.length ? l[0] : 1; return p >= 1 && p <= l.length ? l[p - 1] : 9; }],
  'gives early': [rule('gives early', '  For each s in scores:\n    If s is 2:\n      Give "two"\n  Give "none"\n'), (l) => (l.includes(2) ? 'two' : 'none')],
};

const setOf = (src, name = 'r.thunder') => { const r = inlineClaims(name, src); assert.equal(r.ok, true, JSON.stringify(r.problems)); return r.sets[0]; };
const file = (src, name = 'r.thunder') => [{ path: name, source: src }];
/** The model's own names for one list, written from the list (not from the model). */
const varsOf = (id, l) => { const m = new Map([[`${id}.count`, BigInt(l.length)]]); for (let i = 1; i <= 4; i++) m.set(`${id}.${i}`, BigInt(l[i - 1] ?? 0)); return m; };
/** Thunder's engine, run on its own (not through the claims runner), on one list: its answer, or STOP. */
function engineFor(src, name) {
  const r = compileCore(src, { file: 'r.thunder' }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  const run = engineForCalls({ results: [r] }), f = r.program.body.find((b) => b.k === 'func' && b.text === name);
  return (l) => { try { const v = run.call(run.mods[0], f, [l.map((x) => BigInt(x))]); return typeof v === 'bigint' ? Number(v) : v; } catch { return STOP; } };
}

test('all 781 lists: Thunder\'s engine, a plain JavaScript function, and the model of the rule give the same answer', () => {
  assert.equal(ALL.length, 781);
  assert.equal(new Set(ALL.map((l) => JSON.stringify(l))).size, 781);
  for (const [name, [src, js]] of Object.entries(RULES)) {
    const set = { ...setOf(src), claims: [] }, m = claimModel(file(src), set);
    assert.equal(m.ok, true, `${name}: ${m.reason}`);
    assert.deepEqual(m.lists, [{ input: 'scores', most: 4, from: '-2', to: '2' }], name);
    const eng = engineFor(src, name), run = claimRunner(m), id = m.inputs[0].id;
    for (const l of ALL) {
      const want = js(l), got = eng(l);
      assert.deepEqual(got, want, `${name} ${JSON.stringify(l)}: the engine gives ${String(got)}, JavaScript ${String(want)}`);
      const vars = varsOf(id, l);
      assert.ok(m.domain.every((t) => valueOf(t, vars)) && m.given.every((g) => valueOf(g.term, vars)), `${name} ${JSON.stringify(l)} is allowed`);
      const ways = m.paths.filter((p) => valueOf(p.when, vars));
      assert.equal(ways.length, 1, `${name} ${JSON.stringify(l)}: exactly one way through`);
      assert.equal(ways[0].stops != null, want === STOP, `${name} ${JSON.stringify(l)}: stops`);
      const r = run(vars);
      assert.ok(!r.failed && r.agrees, `${name} ${JSON.stringify(l)}: the model and the engine agree`);
    }
  }
});

test('a list the Needs lines do not allow is never one the model takes: too long, or an item out of range', () => {
  const [src] = RULES.total, m = claimModel(file(src), { ...setOf(src), claims: [] }), id = m.inputs[0].id;
  const allowed = (vars) => m.domain.every((t) => valueOf(t, vars)) && m.given.every((g) => valueOf(g.term, vars));
  assert.equal(allowed(varsOf(id, [3])), false, 'an item of 3');
  assert.equal(allowed(varsOf(id, [0, -3])), false, 'an item of -3');
  const five = varsOf(id, [1, 1, 1, 1]); five.set(`${id}.count`, 5n);
  assert.equal(allowed(five), false, 'a fifth item');
  assert.equal(m.inputs[0].leaves.length, 5, 'a count and four places: nothing for a fifth item');
  assert.equal(m.inputs[0].says, 'scores: a list of up to 4 whole numbers, each from -2 to 2');
});

// Claims, each with what is true of it, worked out from the 781 lists (and nothing else).
const CLAIMS = [
  ['total', 'the answer is at most 8', (l, a) => a <= 8],
  ['total', 'the answer is at most 7', (l, a) => a <= 7],
  ['total', 'when scores is empty, the answer is 0', (l, a) => l.length !== 0 || a === 0],
  ['total', 'the answer is at least -2 * the count of scores', (l, a) => a >= -2 * l.length],
  ['positives', 'the answer is at least 0', (l, a) => a >= 0],
  ['positives', 'the answer is the sum of (scores where it is above 0)', (l, a) => a === l.filter((x) => x > 0).reduce((s, x) => s + x, 0)],
  ['positives', 'the answer is at most 6', (l, a) => a <= 6], // false only for a list of 4 items
  ['count above', 'the answer is at most the count of scores', (l, a) => a <= l.length],
  ['count above', 'the answer is below the count of scores', (l, a) => a < l.length], // false for the empty list
  ['third', 'the answer is between -2 and 2', (l, a) => a !== STOP && a >= -2 && a <= 2], // stops on short lists
  ['smallest', 'the answer is at least -2', (l, a) => a !== STOP && a >= -2], // stops on the empty list
  ['largest', 'when scores is not empty, the answer is at least (scores at 1 otherwise 9)', (l, a) => l.length === 0 || a >= l[0]],
  ['largest', 'when scores is not empty, the answer is at least (scores at 1 otherwise -9)', (l, a) => l.length === 0 || a >= l[0]],
  ['has zero', 'when the answer is yes, scores is not empty', (l, a) => a !== true || l.length > 0],
  ['has zero', 'when 0 is in scores, the answer is no', (l, a) => !l.includes(0) || a === false],
  ['until negative', 'the answer is at most the count of scores', (l, a) => a <= l.length],
  ['until negative', 'the answer is the count of scores', (l, a) => a === l.length],
];
const claimed = (name, then) => { const [src] = RULES[name]; return src.replace(/(Needs scores where[^\n]*\n)/, `$1  Promise "p": ${then}\n`); };

test('true and false claims: Z3 proves exactly the true ones, and each example breaks the claim when run again', { skip, timeout: 240000 }, async () => {
  for (const [name, then, holds] of CLAIMS) {
    const src = claimed(name, then), set = setOf(src), js = RULES[name][1], eng = engineFor(src, name);
    const truth = ALL.every((l) => holds(l, js(l)));
    const r = await proveClaims(file(src), set);
    assert.equal(r.claims[0].evidenceLevel, truth ? 'proven' : 'violated', `${name}: ${then}\n${r.claims[0].reason ?? ''}`);
    assert.equal(r.claims[0].scope, 'for lists of up to 4 items (scores)');
    assert.equal(r.identity.encoding, 'thunder-encoding-3');
    if (truth) continue;
    const l = r.claims[0].example.values.scores;
    assert.ok(Array.isArray(l) && l.length <= 4 && l.every((x) => x >= -2 && x <= 2), `${name}: the example ${JSON.stringify(l)} is a list the Needs allow`);
    assert.equal(holds(l, eng(l)), false, `${name}: ${JSON.stringify(l)} breaks "${then}" when Thunder runs it again`);
    assert.equal(r.claims[0].example.replayed, 'thunder');
  }
});

test('without Z3: every one of the 781 lists is tried, and the result agrees with the enumeration', () => {
  for (const [name, then, holds] of CLAIMS) {
    const src = claimed(name, then), js = RULES[name][1], r = testClaims(file(src), setOf(src));
    const truth = ALL.every((l) => holds(l, js(l)));
    assert.equal(r.claims[0].evidenceLevel, truth ? 'tested' : 'violated', `${name}: ${then}`);
    assert.equal(r.checked, 781, `${name}: each list once`);
    assert.equal(r.all, true);
    assert.equal(r.claims[0].scope, 'for lists of up to 4 items (scores)');
    if (!truth) for (const e of r.claims[0].examples) assert.equal(holds(e.values.scores, js(e.values.scores)), false, `${name}: ${JSON.stringify(e.values.scores)}`);
  }
});

test('off by one: in the rule, and in the most count, each shows up', { skip }, async () => {
  // The rule counts 0 as above 0: the claim written from the intent finds a list with a 0 in it.
  const bug = claimed('count above', 'the answer is the count of (x for each x in scores where x is above 0)').replace('where it is above 0', 'where it is at least 0');
  const r = await proveClaims(file(bug), setOf(bug));
  assert.equal(r.claims[0].evidenceLevel, 'violated');
  assert.ok(r.claims[0].example.values.scores.includes(0), JSON.stringify(r.claims[0].example));
  // "at most 6" for the positive items fails only at the most count, 4 items of 2: below 4 items it is proved, and says so.
  const four = claimed('positives', 'the answer is at most 6'), three = four.replace('is at most 4', 'is below 4');
  const at4 = await proveClaims(file(four), setOf(four)), at3 = await proveClaims(file(three), setOf(three));
  assert.equal(at4.claims[0].evidenceLevel, 'violated'); const big = at4.claims[0].example.values.scores; assert.equal(big.length, 4); assert.ok(big.filter((x) => x > 0).reduce((a, b) => a + b, 0) > 6, JSON.stringify(big));
  assert.equal(at3.claims[0].evidenceLevel, 'proven'); assert.equal(at3.claims[0].scope, 'for lists of up to 3 items (scores)');
  assert.deepEqual(at3.lists, [{ input: 'scores', most: 3, from: '-2', to: '2' }]);
});

test('the empty list and reading an item that is not there: a stop is an answer that breaks a claim about the answer', { skip }, async () => {
  const empty = claimed('smallest', 'the answer is at least -2'), r = await proveClaims(file(empty), setOf(empty));
  assert.equal(r.claims[0].evidenceLevel, 'violated'); assert.deepEqual(r.claims[0].example.values.scores, []); assert.match(r.claims[0].example.stops, /empty list has no smallest/);
  const third = claimed('third', 'the answer is between -2 and 2'), t = await proveClaims(file(third), setOf(third));
  assert.equal(t.claims[0].evidenceLevel, 'violated'); assert.ok(t.claims[0].example.values.scores.length < 3); assert.match(t.claims[0].example.stops, /no item 3/);
  // With a Needs line that says there are three, it is proved.
  const enough = third.replace('  Needs the count', '  Needs the count of scores is at least 3\n  Needs the count');
  assert.equal((await proveClaims(file(enough), setOf(enough))).claims[0].evidenceLevel, 'proven');
});

test('the bounds come only from what must be true, and a list without one is refused with the reason', () => {
  const read = (text) => { const src = `To f with scores as list of whole number and n as whole number:\n  Give 0\n\nTo claim condition:\n  Receive scores as list of whole number, n as whole number\n  Give ${text}\n`; const r = compileCore(src, { file: 'c.thunder', claims: false }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r.program.body.find((b) => b.name === 'claim condition').body[0].e; };
  const b = (...texts) => { const m = listBounds(texts.map(read)).get('scores'); return m && { most: m.most, from: m.from, to: m.to }; };
  assert.deepEqual(b('the count of scores is at most 4'), { most: 4n, from: null, to: null });
  assert.deepEqual(b('the count of scores is below 3'), { most: 2n, from: null, to: null });
  assert.deepEqual(b('the count of scores is between 1 and 5 and n is 0'), { most: 5n, from: null, to: null });
  assert.deepEqual(b('the length of scores is 2', '(scores where it is below -1 or it is above 7) is empty'), { most: 2n, from: -1n, to: 7n });
  assert.equal(b('the count of scores is at most 4 or n is 0'), undefined, 'one side of "or" need not be true');
  assert.equal(b('the count of scores is at most n'), undefined, 'a most count that can change');
  assert.equal(b('scores where it is not between -2 and 2 is empty'), undefined, 'limits on each item, and no most count');
  const no = (src, re) => { const r = testClaims(file(src), setOf(src)); assert.equal(r.claims[0].evidenceLevel, 'unverified'); assert.match(r.claims[0].reason, re); };
  no('To total with scores as list of whole number:\n  Promise "p": the answer is at least 0\n  Give the sum of scores\n', /no most count is not modeled[\s\S]*Needs the count of scores is at most 4/);
  no('To total with scores as list of whole number:\n  Needs the count of scores is at most 11\n  Promise "p": the answer is at least 0\n  Give the sum of scores\n', /at most 10 items/);
});

test('what is outside the subset is refused, with the line: changing a list, a call outside, and steps not modeled', () => {
  const refused = (body, re, line, head = 'scores as list of whole number', promise = 'the answer is at least 0') => {
    const src = `To f with ${head}:\n  Needs the count of scores is at most 3\n  Promise "p": ${promise}\n${body}`, r = testClaims(file(src), setOf(src));
    assert.equal(r.claims[0].evidenceLevel, 'unverified', body); assert.match(r.claims[0].reason, re, body);
    if (line) assert.equal(r.line, line, body);
  };
  refused('  Add 1 to scores\n  Give the count of scores\n', /Changing a list is not modeled/, 4);
  refused('  Remove 1 from scores\n  Give 0\n', /Changing a list is not modeled/, 4);
  refused('  Set scores at 1 to 0\n  Give 0\n', /not modeled/, 4);
  refused('  Set s to scores sorted\n  Give 0\n', /Sorting is not modeled|not modeled/, 4);
  refused('  Give the average of scores\n', /"the average of" is not modeled|This built-in is not modeled/, 4);
  refused('  Set n to the answer from GET "https://example.com/n"\n  Give the count of scores\n', /call to another service is not modeled/, 4);
  refused('  Give scores where it is above 0\n', /Giving back a list is not modeled/, 4, undefined, 'the count of the answer is at least 0');
  refused('  Give the sum of (x * x for each x in scores)\n', /Only multiplying by a fixed number is modeled/, 4);
  refused('  Set big to scores where it is above 0\n  Give big at 1\n', /made with "where" is not modeled/, 5);
  refused('  Give the count of prices\n', /Only a list of whole numbers is modeled/, 1, 'scores as list of whole number and prices as list of money');
});

test('a solver and engine that disagree stay Unverified: a wrong model is never a proof or a counterexample', { skip }, async () => {
  const src = claimed('total', 'the answer is at most 7'), set = setOf(src);
  // The model's answer is one more than the rule's: Z3's example is run in Thunder, which gives another answer.
  const off = claimModel(file(src), set); off.paths = off.paths.map((p) => ({ ...p, gives: { ...p.gives, t: plus(p.gives.t, int(1)) } }));
  const a = await proveClaims(file(src), set, { model: off });
  assert.equal(a.claims[0].evidenceLevel, 'unverified'); assert.equal(a.claims[0].why, 'disagreement'); assert.match(a.claims[0].reason, /engine does not agree/);
  // The model says a true claim breaks: the example does not break it when Thunder runs it.
  const holds = claimed('total', 'the answer is at most 8'), s2 = setOf(holds), wrong = claimModel(file(holds), s2);
  wrong.claims = wrong.claims.map((c) => ({ ...c, breaks: wrong.paths[0].when }));
  const b = await proveClaims(file(holds), s2, { model: wrong });
  assert.equal(b.claims[0].evidenceLevel, 'unverified'); assert.equal(b.claims[0].why, 'disagreement');
  assert.equal(b.status, 'incomplete');
});

test('without Z3, or when it is too slow, nothing about a list is proved; testing still works without it', { skip: process.platform === 'win32' ? 'shell scripts' : false }, async () => {
  const src = claimed('positives', 'the answer is at least 0'), set = setOf(src);
  const none = await proveClaims(file(src), set, { env: { PATH: '/nowhere' } });
  assert.equal(none.status, 'incomplete'); assert.equal(none.claims[0].evidenceLevel, 'unverified'); assert.match(none.claims[0].reason, /not installed/);
  assert.equal(none.claims[0].scope, 'for lists of up to 4 items (scores)');
  assert.equal(testClaims(file(src), set).claims[0].evidenceLevel, 'tested');
  const dir = mkdtempSync(join(tmpdir(), 'thunder-z3-lists-'));
  try {
    const slow = join(dir, 'z3'); writeFileSync(slow, '#!/bin/sh\nread line; case "$line" in *get-info*) echo \'(:version "4.0.0")\'; exit;; esac; cat > /dev/null; sleep 5\n'); chmodSync(slow, 0o755);
    const late = await proveClaims(file(src), set, { z3: slow, seconds: 0.4 });
    assert.equal(late.status, 'incomplete'); assert.match(late.claims[0].reason, /longer than 0\.4 seconds/);
    // The command: exit code 3 (not settled), and it says why.
    writeFileSync(join(dir, 'Scores.thunder'), src);
    const cli = spawnSync(process.execPath, [CLI, 'prove', 'Scores.thunder', '--solver', 'z3'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: join(dir, 'none'), THUNDER_Z3: '' } });
    assert.equal(cli.status, 3, cli.stdout + cli.stderr); assert.match(cli.stdout, /Z3 is not installed/); assert.match(cli.stdout, /for lists of up to 4 items \(scores\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the command says the most count with every result, as text and as JSON; a rule without a list is reported as before', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-lists-cli-'));
  try {
    const src = rule('total', '  Give the sum of scores\n', { promises: '  Promise "small": the answer is at most 8\n  Promise "smaller": the answer is at most 7\n' });
    writeFileSync(join(dir, 'Scores.thunder'), src);
    const run = (...args) => spawnSync(process.execPath, [CLI, 'prove', 'Scores.thunder', ...args], { cwd: dir, encoding: 'utf8' });
    const text = run('--solver', 'z3');
    assert.equal(text.status, 1, text.stdout + text.stderr);
    assert.match(text.stdout, /scores: a list of up to 4 whole numbers, each from -2 to 2/);
    assert.match(text.stdout, /Only for lists of up to 4 items \(scores\)\. A longer list is not covered\./);
    assert.match(text.stdout, /✔ Proven +TOTAL-1[^\n]*\n[^\n]*\n +Proven for lists of up to 4 items \(scores\)\./);
    assert.match(text.stdout, /✘ Violated +TOTAL-2[\s\S]*Broken when scores is \[[-\d, ]+\]: it gives 8\. Run again in Thunder: the same\./);
    assert.match(text.stdout, /Proven means: for the inputs above, only for lists of up to 4 items \(scores\)/);
    assert.doesNotMatch(text.stdout, /for every input/);
    const json = JSON.parse(run('--solver', 'z3', '--json').stdout);
    assert.equal(json.schema, 'thunder-claims-proof-v1');
    assert.deepEqual(json.lists, [{ input: 'scores', most: 4, from: '-2', to: '2' }]);
    assert.deepEqual(json.claims.map((c) => [c.evidenceLevel, c.scope]), [['proven', 'for lists of up to 4 items (scores)'], ['violated', 'for lists of up to 4 items (scores)']]);
    assert.equal(json.identity.encoding, 'thunder-encoding-3'); assert.match(json.trusted.join(' '), /thunder-encoding-3/);
    // The human text and the JSON say the same example.
    assert.match(text.stdout, new RegExp(`scores is \\[${json.claims[1].example.values.scores.join(', ')}\\]`));
    const tested = run(); assert.equal(tested.status, 1); assert.match(tested.stdout, /Tested for lists of up to 4 items \(scores\)\.\n +Every possible input was tried: 781\./);
    assert.match(tested.stdout, /To check every input above, for lists of up to 4 items \(scores\), not only edge cases/);
    // Two functions with promises: the report (thunder-claims-report-v1) keeps its shape, and the list's result says its count.
    writeFileSync(join(dir, 'Two.thunder'), `${src}\nTo double with n as whole number:\n  Promise "even": the answer is n + n\n  Give 2 * n\n`);
    const two = JSON.parse(spawnSync(process.execPath, [CLI, 'prove', 'Two.thunder', '--solver', 'z3', '--json'], { cwd: dir, encoding: 'utf8' }).stdout);
    assert.equal(two.schema, 'thunder-claims-report-v1'); assert.equal(two.results.length, 2);
    assert.deepEqual(two.results.map((r) => [r.kind, r.schema, r.identity.encoding, r.lists?.[0]?.most ?? null]), [['inline', 'thunder-claims-proof-v1', 'thunder-encoding-3', 4], ['inline', 'thunder-claims-proof-v1', 'thunder-encoding-2', null]]);
    assert.equal(two.results[1].claims[0].scope, undefined); assert.doesNotMatch(two.results[1].trusted.join(' '), /encoding-3/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the bound is checked when the program runs too: a test that calls with a longer list, or an item out of range, breaks a Need', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-lists-run-'));
  try {
    writeFileSync(join(dir, 'Run.thunder'), `${RULES.total[0]}\nTest "four items":\n  Expect total with [2, 2, 2, 2] to be 8\n\nTest "five items":\n  Expect total with [1, 1, 1, 1, 1] to be 5\n\nTest "an item of 3":\n  Expect total with [3] to be 3\n`);
    const r = spawnSync(process.execPath, [CLI, 'test', 'Run.thunder'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL +Needs the count of scores is at most 4[\s\S]*Test "five items"[^\n]*calls total when scores is \[1, 1, 1, 1, 1\]/);
    assert.match(r.stdout, /FAIL +Needs scores where it is not between -2 and 2 is empty[\s\S]*Test "an item of 3"[^\n]*scores is \[3\]/);
    assert.doesNotMatch(r.stdout, /four items[^\n]*\n[^\n]*Broken/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('what the promises leave open, for a list: the check says the most count, and its test is a list', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-lists-gaps-'));
  try {
    writeFileSync(join(dir, 'Busy.thunder'), 'To busy with scores as list of whole number:\n  Needs the count of scores is at most 3\n  Needs scores where it is not between 0 and 5 is empty\n  Promise "busy when big": when the sum of scores is above 6, the answer is yes\n  Give yes when the sum of scores is at least 6\n  Give no\n');
    const r = spawnSync(process.execPath, [CLI, 'prove', 'Busy.thunder', '--complete', '--solver', 'z3'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Checked: every input the Needs lines allow, only for lists of up to 3 items \(scores\), by Z3/);
    assert.match(r.stdout, /More than one allowed answer[\s\S]*When scores is \[[\d, ]+\], busy gives yes/);
    assert.match(r.stdout, /Expect busy with \[[\d, ]+\] to be yes/);
    const edges = spawnSync(process.execPath, [CLI, 'prove', 'Busy.thunder', '--complete'], { cwd: dir, encoding: 'utf8' });
    assert.match(edges.stdout, /Checked: every input there is \(259\), only for lists of up to 3 items \(scores\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the worked example in examples/verification proves every promise, for lists of up to 4 items', { skip }, () => {
  const dir = join(HERE, '../../examples/verification');
  const r = spawnSync(process.execPath, [CLI, 'prove', 'BonusPoints.thunder', '--solver', 'z3', '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.claims.map((c) => [c.id, c.evidenceLevel, c.scope]), [1, 2, 3].map((n) => [`BONUS-POINTS-${n}`, 'proven', 'for lists of up to 4 items (scores)']));
  assert.equal(spawnSync(process.execPath, [CLI, 'test', 'BonusPoints.thunder'], { cwd: dir, encoding: 'utf8' }).status, 0);
});

test('a Python function with a list: proved on Thunder\'s translation, and the example run again in the Python itself', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-lists-py-'));
  try {
    writeFileSync(join(dir, 'total.py'), 'def total(scores: list[int]) -> int:\n    t = 0\n    for s in scores:\n        if s > 0:\n            t += s + 1\n    return t\n');
    writeFileSync(join(dir, 'total.claims.json'), JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'total.py', name: 'total' }, inputs: { scores: 'list of whole number' }, given: ['the count of scores is at most 3'],
      claims: [{ id: 'S1', says: 'never negative', then: 'answer is at least 0' }, { id: 'S2', says: 'at most the sum of the positive scores', then: 'answer is at most the sum of (scores where it is above 0)' }] }));
    const r = spawnSync(process.execPath, [CLI, 'prove', 'total.claims.json', '--solver', 'z3', '--replay', '--json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual(j.claims.map((c) => c.evidenceLevel), ['proven', 'violated']);
    assert.equal(j.scope, 'translation'); assert.equal(j.claims[1].scope, 'for lists of up to 3 items (scores)');
    const e = j.claims[1].example, l = e.values.scores, want = l.filter((x) => x > 0).reduce((a, x) => a + x + 1, 0);
    assert.equal(e.answer, String(want), JSON.stringify(e));
    if (e.source.ran) assert.equal(e.source.same, true, JSON.stringify(e.source)); // (Python may be missing: then it says it was not run)
    else assert.match(e.source.reason, /Python/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
