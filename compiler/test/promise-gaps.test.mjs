// thunder prove --complete: what a rule's promises leave open. The promises alone (without the rule's steps) are asked, for
// every input the Needs lines allow, whether two answers both keep them, or none does. The refund example is the
// starting case; the same check works on rules with other names, inputs, and answers, and on yes-or-no rules.
// Tests that need Z3 are skipped without it, except in CI (THUNDER_REQUIRE_Z3=1), where they must run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, chmodSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineClaims, claimModel, claimRunner, varsFor } from '../src/claims.mjs';
import { promiseGaps, renderGaps, gapsStatus, gapsExitCode } from '../src/promise-gaps.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), EX = join(HERE, '../../examples/verification');
const ONE_WAY = join(HERE, 'fixtures/promise-gaps/RefundOneWay.thunder'), STRONG = join(EX, 'RefundPromises.thunder');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;
const cli = (args, cwd, env) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', ...(env ? { env } : {}) });
const temp = (files) => { const d = mkdtempSync(join(tmpdir(), 'thunder-promise-gaps-')); for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s); return d; };
const setOf = (path, source) => { const r = inlineClaims(path, source); assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.equal(r.sets.length, 1); return r.sets[0]; };
const gaps = (source, opts = { useSolver: true }, path = 'r.thunder') => promiseGaps([{ path, source }], setOf(path, source), opts);
const read = (p) => readFileSync(p, 'utf8');

// The intended rule, written out apart from any Thunder file: approve exactly when the amount is at most $100 and the
// request is at most 30 days old. Rows are amounts in cents; columns are days 0, 29, 30, 31.
const DAYS = [0, 29, 30, 31];
const EXPECTED = { '0.00': 'AAAR', '99.99': 'AAAR', '100.00': 'AAAR', '100.01': 'RRRR' };
const word = (c) => (c === 'A' ? 'approve' : 'review');
// Run a refund rule in Thunder's engine at one amount and day.
const answerOf = (source, amount, days) => {
  const set = { ...setOf('r.thunder', source), claims: [] }, m = claimModel([{ path: 'r.thunder', source }], set);
  assert.equal(m.ok, true, m.reason);
  const r = claimRunner(m)(varsFor(m, { amount, days }));
  assert.ok(!r.failed && r.agrees);
  return r.answer;
};
// One comparison of the Give line turned from "at most" (inclusive) to "less than" (exclusive), the promises left alone.
const GIVE = '  Give "approve" when amount is at most $100 and days is at most 30\n';
const EDITS = { amount: '  Give "approve" when amount is less than $100 and days is at most 30\n', days: '  Give "approve" when amount is at most $100 and days is less than 30\n' };
const edited = (source, which) => { assert.equal(source.split(GIVE).length, 2, which); return source.replace(GIVE, EDITS[which]); };

test('the one-way fixture is the 2.8.1 example as it was', () => {
  const was = read(ONE_WAY);
  assert.match(was, /Promise "only eligible requests are approved":\n {4}when the answer is "approve", days is at most 30/);
  assert.doesNotMatch(was, /every eligible refund is approved/);
});

test('the boundary grid: the example and the Python companion answer as the table says, in exact cents', () => {
  const src = read(STRONG);
  for (const [amount, row] of Object.entries(EXPECTED)) for (const [i, days] of DAYS.entries()) assert.equal(answerOf(src, amount, days), word(row[i]), `$${amount} on day ${days}`);
  // The example's own tests are this grid (and the three tests it had), so thunder test checks it in every language.
  const expects = [...src.matchAll(/Expect refund with \$([\d.]+) and (\d+) to be "(\w+)"/g)].map((m) => [m[1], Number(m[2]), m[3]]);
  for (const [amount, row] of Object.entries(EXPECTED)) for (const [i, days] of DAYS.entries()) assert.ok(expects.some(([a, d, w]) => a === amount && d === days && w === word(row[i])), `Test for $${amount} on day ${days}`);
  const t = cli(['test', 'RefundPromises.thunder', '--engine', 'thunder'], EX);
  assert.equal(t.status, 0, t.stdout + t.stderr);
  assert.match(t.stdout, /7 tests: 7 passed, 0 failed/);
  const py = spawnSync('python3', ['refund_promises.py'], { cwd: EX, encoding: 'utf8' });
  if (py.error) return; // (no Python here: the Thunder side above still ran)
  assert.equal(py.status, 0, py.stdout + py.stderr);
  assert.match(py.stdout, /19 checks: 19 passed/);
});

test('one comparison made strict: the one-way example still passes everything; the strengthened one is caught', { skip }, () => {
  const d = temp({});
  try {
    for (const which of Object.keys(EDITS)) {
      writeFileSync(join(d, 'OneWay.thunder'), edited(read(ONE_WAY), which));
      const t = cli(['test', 'OneWay.thunder', '--engine', 'thunder'], d), p = cli(['prove', 'OneWay.thunder', '--solver', 'z3'], d);
      assert.equal(t.status, 0, `${which}: ${t.stdout}`); assert.match(t.stdout, /3 tests: 3 passed/);
      assert.equal(p.status, 0, `${which}: ${p.stdout}`); assert.doesNotMatch(p.stdout, /Violated/);
      writeFileSync(join(d, 'Strong.thunder'), edited(read(STRONG), which));
      const t2 = cli(['test', 'Strong.thunder', '--engine', 'thunder'], d), p2 = cli(['prove', 'Strong.thunder', '--solver', 'z3', '--json'], d);
      assert.equal(t2.status, 1, `${which}: ${t2.stdout}`);
      assert.match(t2.stdout, which === 'amount' ? /FAIL +\$100\.00 is approved up to day 30/ : /FAIL +\$0\.00 is approved up to day 30/);
      assert.equal(p2.status, 1, `${which}: ${p2.stdout}`);
      const j = JSON.parse(p2.stdout), broke = j.claims.filter((c) => c.evidenceLevel === 'violated');
      assert.deepEqual(broke.map((c) => c.id), ['REFUND-4']);
      assert.match(broke[0].example.says, which === 'amount' ? /amount is \$100\.00/ : /days is 30/);
      assert.equal(broke[0].example.answer, 'review');
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the one-way promises allow two answers for an eligible input; the strengthened ones allow one', { skip }, async () => {
  const one = await gaps(read(ONE_WAY), { useSolver: true });
  assert.equal(one.verdict, 'several-answers');
  assert.equal(one.checkedBy, 'z3');
  assert.deepEqual(one.answers, ['"approve"', '"review"']);
  const [s] = one.several;
  assert.deepEqual(s.answers, ['"approve"', '"review"']);
  // The input shown is on the edge of the rule, and the rule really approves it.
  assert.deepEqual(s.example.values, { amount: '100.00', days: 30 });
  assert.equal(s.example.gives, '"approve"');
  assert.equal(s.example.line, 13);
  assert.match(s.example.text, /^Give "approve" when amount is at most \$100 and days is at most 30$/);
  assert.equal(s.test.text, 'Test "refund when amount is $100.00 and days is 30":\n  Expect refund with $100.00 and 30 to be "approve"\n');
  assert.equal(one.noAnswer, null);
  const strong = await gaps(read(STRONG), { useSolver: true });
  assert.equal(strong.verdict, 'one-answer');
  assert.deepEqual(strong.several, []);
  assert.equal(strong.noAnswer, null);
  // The rule's steps play no part: a rule with a strict limit has the same promises, so the same result.
  for (const which of Object.keys(EDITS)) {
    assert.equal((await gaps(edited(read(ONE_WAY), which))).verdict, 'several-answers', which);
    assert.equal((await gaps(edited(read(STRONG), which))).verdict, 'one-answer', which);
  }
});

test('thunder prove --complete: words and JSON from one result; exit codes; the plain prove is unchanged', { skip }, () => {
  const d = temp({});
  try {
    copyFileSync(ONE_WAY, join(d, 'RefundOneWay.thunder'));
    const text = cli(['prove', 'RefundOneWay.thunder', '--complete', '--solver', 'z3'], d), json = cli(['prove', 'RefundOneWay.thunder', '--complete', '--solver', 'z3', '--json'], d);
    assert.equal(text.status, 0, text.stdout + text.stderr); assert.equal(json.status, 0);
    const j = JSON.parse(json.stdout);
    assert.equal(j.schema, 'thunder-promise-gaps-v1');
    assert.equal(j.status, 'several-answers');
    assert.equal(j.results.length, 1);
    const g = j.results[0];
    assert.equal(g.from, 'RefundOneWay.thunder:6'); assert.equal(g.kind, 'inline');
    assert.equal(text.stdout.trimEnd(), renderGaps(g).trimEnd());
    assert.match(text.stdout, /! More than one allowed answer/);
    assert.match(text.stdout, /When amount is \$100\.00 and days is 30, refund gives "approve"\. Your promises also allow "review"\./);
    assert.match(text.stdout, /Line 13 chose it: Give "approve" when amount is at most \$100 and days is at most 30/);
    assert.match(text.stdout, /REFUND-1 \(line 9\), REFUND-2 \(line 11\) and REFUND-3 \(line 12\) all hold for "approve" and "review" there\./);
    assert.match(text.stdout, /Expect refund with \$100\.00 and 30 to be "approve"/);
    // --out keeps the same report.
    const out = cli(['prove', 'RefundOneWay.thunder', '--complete', '--solver', 'z3', '--out', 'gaps.json'], d);
    assert.equal(out.status, 0);
    assert.deepEqual(JSON.parse(read(join(d, 'gaps.json'))), j);
    // The file is not changed: a gap is shown, and the policy is the author's.
    assert.equal(read(join(d, 'RefundOneWay.thunder')), read(ONE_WAY));
    // Without --complete, prove says what it always said.
    const plain = cli(['prove', 'RefundOneWay.thunder', '--solver', 'z3'], d);
    assert.equal(plain.status, 0);
    assert.doesNotMatch(plain.stdout, /allowed answer|leave open/);
    assert.match(plain.stdout, /Proven +REFUND-3/);
    // It is a check of its own.
    const mixed = cli(['prove', 'RefundOneWay.thunder', '--complete', '--all-targets'], d);
    assert.equal(mixed.status, 2); assert.match(mixed.stderr, /--complete is a check of its own/);
  } finally { rmSync(d, { recursive: true, force: true }); }
  const strong = cli(['prove', 'RefundPromises.thunder', '--complete', '--solver', 'z3'], EX);
  assert.equal(strong.status, 0, strong.stdout);
  assert.match(strong.stdout, /✔ One answer for every valid input/);
});

test('needs that no input meets: impossible, exit 1', { skip }, async () => {
  const src = 'To refund with amount as money:\n  Needs amount is at least $10\n  Needs amount is less than $5\n  Promise "approve or review": the answer is in ["approve", "review"]\n  Give "approve" when amount is at most $100\n  Give "review"\n';
  const g = await gaps(src);
  assert.equal(g.verdict, 'impossible');
  assert.match(renderGaps(g), /✘ Impossible\n {6}No input meets every Needs line/);
  assert.equal(gapsExitCode(gapsStatus([g.verdict])), 1);
});

test('a contract with no allowed answer for one input, and one answer everywhere else', { skip }, async () => {
  const src = `To price check with cost as money:
  Needs cost is at least $0
  Promise "small is approved": when cost is at most $100, the answer is "approve"
  Promise "the hundred is reviewed": when cost is $100, the answer is "review"
  Promise "large is reviewed": when cost is more than $100, the answer is "review"
  Give "approve" when cost is at most $100
  Give "review"
`;
  const g = await gaps(src);
  assert.equal(g.verdict, 'no-answer');
  assert.deepEqual(g.several, [], 'no input has two allowed answers');
  assert.deepEqual(g.noAnswer.example.values, { cost: '100.00' });
  assert.deepEqual(g.noAnswer.refused, [{ answer: '"approve"', breaks: ['PRICE-CHECK-2'] }, { answer: '"review"', breaks: ['PRICE-CHECK-1'] }]);
  assert.match(renderGaps(g), /When cost is \$100\.00, no answer keeps every promise: "approve" breaks PRICE-CHECK-2 \(line 4\) and "review" breaks PRICE-CHECK-1 \(line 3\)\. price check gives "approve" there\./);
  // Away from $100 there is one answer: with cost at least $100.01, or at most $99.99, the promises decide.
  for (const need of ['cost is at least $100.01', 'cost is at most $99.99']) assert.equal((await gaps(src.replace('cost is at least $0', need))).verdict, 'one-answer', need);
  const d = temp({ 'p.thunder': src });
  try { assert.equal(cli(['prove', 'p.thunder', '--complete', '--solver', 'z3'], d).status, 1); } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a rule that always gives "review": the promises still decide, and prove shows the rule breaks them', { skip }, async () => {
  const src = `To refund with amount as money and days as whole number:
  Needs amount is at least $0
  Needs days is at least 0
  Promise "every eligible refund is approved": when amount is at most $100 and days is at most 30, the answer is "approve"
  Promise "only eligible requests are approved": when the answer is "approve", amount is at most $100 and days is at most 30
  Give "review"
`;
  const g = await gaps(src);
  assert.equal(g.verdict, 'one-answer');
  assert.deepEqual(g.answers, ['"review"', '"approve"']);
  assert.equal(g.answersFrom, 'rule-and-promises');
  // With only the one-way promise, "review" is always allowed, and "approve" too where it is eligible.
  const loose = await gaps(src.replace(/ {2}Promise "every eligible[^\n]*\n/, ''));
  assert.equal(loose.verdict, 'several-answers');
  assert.equal(loose.several[0].example.gives, '"review"');
  assert.match(renderGaps(loose), /refund gives "review"\. Your promises also allow "approve"\./);
});

test('an intentionally flexible policy is allowed: shown, exit 0, nothing changed', { skip }, async () => {
  const src = 'To route with amount as money:\n  Promise "big ones are looked at": when amount is more than $1000, the answer is "review"\n  Give "review" when amount is more than $500\n  Give "pay"\n';
  const d = temp({ 'route.thunder': src });
  try {
    const r = cli(['prove', 'route.thunder', '--complete', '--solver', 'z3'], d);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /When amount is \$1000\.00, route gives "review"\. Your promises also allow "pay"\./);
    assert.match(r.stdout, /If either is fine, nothing needs to change\./);
    assert.equal(read(join(d, 'route.thunder')), src);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('nothing about refunds is built in: other names, inputs, answers, and a yes-or-no rule', { skip }, async () => {
  // The refund rule with every name and answer changed.
  const renamed = `To decide claim with price as money and age as whole number:
  Needs price is at least $0
  Needs age is at least 0
  Promise "only recent ones are paid": when the answer is "pay out", age is at most 14
  Promise "only small ones are paid": when the answer is "pay out", price is at most $250.50
  Give "pay out" when price is at most $250.50 and age is at most 14
  Give "hold"
`;
  const g = await gaps(renamed);
  assert.equal(g.verdict, 'several-answers');
  assert.deepEqual(g.several[0].example.values, { price: '250.50', age: 14 });
  assert.match(renderGaps(g), /When price is \$250\.50 and age is 14, decide claim gives "pay out"\. Your promises also allow "hold"\./);
  const fixed = renamed.replace('  Give "pay out"', '  Promise "recent small ones are paid": when price is at most $250.50 and age is at most 14, the answer is "pay out"\n  Give "pay out"');
  assert.equal((await gaps(fixed)).verdict, 'one-answer');
  // A rule that gives yes or no.
  const vote = `To can vote with age as whole number and citizen as yes/no:
  Needs age is at least 0
  Promise "only adults": when the answer is yes, age is at least 18
  Promise "only citizens": when the answer is yes, citizen is yes
  Give age is at least 18 and citizen
`;
  const v = await gaps(vote);
  assert.equal(v.verdict, 'several-answers');
  assert.deepEqual(v.answers, ['yes', 'no']);
  assert.deepEqual(v.several[0].example.values, { age: 18, citizen: true });
  assert.equal(v.several[0].test.text, 'Test "can vote when age is 18 and citizen is yes":\n  Expect can vote with 18 and yes to be yes\n');
  assert.equal((await gaps(vote.replace('  Give', '  Promise "adult citizens can": when age is at least 18 and citizen is yes, the answer is yes\n  Give'))).verdict, 'one-answer');
});

test('a claims file about Python code works the same, with a test in Python', { skip }, async () => {
  const d = temp({ 'refund.claims.json': JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'refund.py', name: 'refund', version: '1' }, inputs: { amount_cents: { kind: 'whole number', from: 0 }, days: { kind: 'whole number', from: 0 } }, claims: [{ id: 'R-1', says: 'Only eligible requests are approved', when: 'answer is "approve"', then: 'amount_cents is at most 10000 and days is at most 30' }] }) });
  try {
    copyFileSync(join(EX, 'refund.py'), join(d, 'refund.py'));
    const r = cli(['prove', 'refund.claims.json', '--complete', '--solver', 'z3', '--json'], d);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const g = JSON.parse(r.stdout).results[0];
    assert.equal(g.kind, 'file'); assert.equal(g.verdict, 'several-answers');
    assert.equal(g.several[0].example.line, null, 'a line of the translation is not shown as a line of the Python');
    assert.match(g.several[0].test.text, /assert refund\(10000, 30\) == "approve"/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('not checked, with the reason: an answer worked out, a list, Z3 missing or too slow; edge cases never certify', { timeout: 120000 }, async () => {
  const worked = await gaps('To fee with amount as money:\n  Needs amount is at least $0\n  Promise "never negative": the answer is at least $0\n  Give amount + $1\n');
  assert.equal(worked.verdict, 'not-checked');
  assert.match(worked.reason, /Line 4 gives a value worked out from the inputs/);
  const list = await gaps('To pick with xs as list of whole number:\n  Promise "one of them": the answer is in xs\n  Give first of xs\n', { useSolver: false }, 'p.thunder');
  assert.equal(list.verdict, 'not-checked');
  assert.match(list.reason, /not modeled|could not be read/);
  // Without Z3: an edge case can show two answers, but never that there is one.
  const one = await gaps(read(ONE_WAY), { useSolver: false }), strong = await gaps(read(STRONG), { useSolver: false });
  assert.equal(one.verdict, 'several-answers'); assert.equal(one.checkedBy, 'edge-cases');
  assert.deepEqual(one.several[0].example.values, { amount: '100.00', days: 30 });
  assert.match(renderGaps(one), /Only edge cases were tried/);
  assert.equal(strong.verdict, 'not-checked');
  assert.match(strong.reason, /does not show one answer for every input/);
  const missing = await gaps(read(STRONG), { useSolver: true, env: { PATH: '/nowhere' } });
  assert.equal(missing.verdict, 'not-checked'); assert.match(missing.reason, /Z3 is not installed/);
  const d = temp({});
  try {
    copyFileSync(STRONG, join(d, 'RefundPromises.thunder'));
    const r = cli(['prove', 'RefundPromises.thunder', '--complete', '--solver', 'z3'], d, { PATH: '/nowhere' });
    assert.equal(r.status, 3, r.stdout + r.stderr);
    assert.match(r.stdout, /\? Not checked[\s\S]*Z3 is not installed/);
    if (process.platform !== 'win32') {
      const slow = join(d, '..', `${d.split('/').pop()}-slow-z3`);
      writeFileSync(slow, '#!/bin/sh\nread line; case "$line" in *get-info*) echo \'(:version "4.0.0")\'; exit;; esac; cat > /dev/null; sleep 5\n'); chmodSync(slow, 0o755);
      try {
        const g = await gaps(read(STRONG), { useSolver: true, z3: slow, seconds: 0.4 });
        assert.equal(g.verdict, 'not-checked'); assert.match(g.reason, /longer than 0\.4 seconds/);
      } finally { rmSync(slow, { force: true }); }
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});
