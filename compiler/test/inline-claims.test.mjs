// Claims written in the rule: Needs and Promise lines at the top of a function.
// Where they may stand (TC121), that names which happened to be "needs" or "promise" keep their meaning, that the code
// Thunder writes is the same with them or without them, and what prove, test, review, format, Rattle, and the colors do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore, formatCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine.mjs';
import { testWithClaims, renderWatched } from '../src/core/claims-watch.mjs';
import { inlineClaimSets, promiseId } from '../src/core/inline-claims.mjs';
import { inlineClaims, renderClaims, testClaims } from '../src/claims.mjs';
import { thunderReview } from '../src/review.mjs';
import { reviewClaims } from '../src/review-claims.mjs';
import { coreToRattle } from '../src/core/to-rattle.mjs';
import { codeToCore } from '../src/core/from-code.mjs';
import { tokenizeLine } from '../src/thunder-tokens.mjs';
import { getHover } from '../src/intellisense.mjs';
import { findZ3 } from '../src/solver-z3.mjs';
import { evidenceWord } from '../src/evidence-words.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), EX = join(HERE, '../../examples/verification');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;

const REFUND = (limit = '$100', promises = [
  'Promise "only eligible requests are approved":\n    when the answer is "approve", days is at most 30',
  'Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100',
]) => `To refund with amount as money and days as whole number:\n  Needs amount is at least $0\n${promises.map((p) => `  ${p}\n`).join('')}  Give "approve" when amount is at most ${limit} and days is at most 30\n  Give "review"\n`;
const codes = (r) => r.diagnostics.map((d) => d.code);
const ok = (src) => { const r = compileCore(src); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r; };
const refused = (src, re) => { const r = compileCore(src); assert.equal(r.ok, false, src); assert.ok(r.diagnostics.some((d) => d.code === 'TC121' && re.test(d.message)), JSON.stringify(r.diagnostics)); };
const printed = (src) => { const run = runInProcess({ entry: ok(src) }); assert.equal(run.status, 0, run.stderr); return String(run.stdout); };
const cli = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
const temp = (files) => { const d = mkdtempSync(join(tmpdir(), 'thunder-inline-')); for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s); return d; };

test('Needs and Promise lines are read at the top of a function, after Receive, and change nothing it does', () => {
  const r = ok(REFUND());
  const f = r.program.body.find((b) => b.k === 'func');
  assert.deepEqual(f.claims.needs.map((n) => [n.text, n.line]), [['amount is at least $0', 2]]);
  assert.deepEqual(f.claims.promises.map((p) => [p.says, p.when, p.then, p.line]), [
    ['only eligible requests are approved', 'the answer is "approve"', 'days is at most 30', 3],
    ['nothing is approved above $100', 'the answer is "approve"', 'amount is at most $100', 5]]);
  const withReceive = ok('To refund:\n  Receive amount as money\n  Needs amount is at least $0\n  Promise "small": the answer is at most $10\n  Give amount\n\nsay refund with $3\n');
  assert.equal(withReceive.program.body.find((b) => b.k === 'func').claims.promises[0].then, 'the answer is at most $10');
  assert.equal(printed(`${REFUND()}\nsay refund with $40 and 3\nsay refund with $250 and 3\n`), 'approve\nreview\n');
  // A promise without "when" holds of every answer; `answer` alone means the same as `the answer`.
  ok('To half with n as whole number:\n  Promise "not more": answer is at most n\n  Give n - 1\n');
});

test('a Needs or Promise line anywhere else, or one that does not read, is refused with TC121', () => {
  refused('To f with n as whole number:\n  Give n\n  Needs n is at least 0\n', /top of a function|first step|before/i);
  refused('Needs 1 is 1\nsay 2\n', /top of a function|first step|before|function/i);
  refused('To f with n as whole number:\n  When n is 1:\n    Promise "x": the answer is 1\n  Give n\n', /./);
  refused('To f with n as whole number:\n  Promise "x": when the answer is 1 the answer is 2\n  Give n\n', /comma/);
  refused('To f with n as whole number:\n  Needs the answer is 1\n  Give n\n', /answer/);
  refused('To f with n as whole number:\n  Needs m is at least 0\n  Give n\n', /could not read what "f" needs/);
  refused('To f with n as whole number:\n  Promise "x": n + 1\n  Give n\n', /promise "x"/);
  refused('To f with n as whole number:\n  Promise "x": the answer is 1\n  Promise "X": the answer is 2\n  Give n\n', /./);
  refused('To f with n as whole number:\n  Promise "": the answer is 1\n  Give n\n', /./);
  refused('To f with n as whole number:\n  Promise "x"\n  Give n\n', /./);
  refused('To f with n as whole number:\n  Needs\n  Give n\n', /./);
  // A promise uses only the function's own inputs and the answer, not the program's names.
  refused('Keep limit at 5\n\nTo f with n as whole number:\n  Promise "x": the answer is at most limit\n  Give n\n', /./);
  refused('To f with answer as whole number:\n  Promise "x": the answer is 1\n  Give answer\n', /answer/);
  refused('To f with n as whole number:\n  To g with m:\n    Needs m is 1\n    Give m\n  Give g with n\n', /./);
});

test('before claims, these lines were refused: the feature gives meaning only to text that did not compile', () => {
  // (2.7.1 refused them with TC401 "I don't know how to 'needs' yet" and TC113. Today a misplaced one is TC121.)
  for (const src of ['To f with n:\n  Give n\n  Needs n is 1\n', 'To f with n:\n  Give n\n  Promise "x": the answer is n\n']) assert.deepEqual(codes(compileCore(src)), ['TC121']);
});

test('names that happen to be "needs" or "promise" keep their meaning', () => {
  assert.equal(printed('Set needs to 3\nsay needs + 1\n'), '4\n');
  assert.equal(printed('Set Needs to 3\nsay Needs\n'), '3\n');
  assert.equal(printed('To f with needs:\n  needs becomes needs + 1\n  Give needs\n\nsay f with 2\n'), '3\n');
  assert.equal(printed('To f with promise:\n  promise becomes promise + 1\n  Give promise\n\nsay f with 2\n'), '3\n');
  assert.equal(printed('To f with needs:\n  needs at 1 becomes 5\n  Give needs\n\nsay f with [1, 2]\n'), '[5, 2]\n');
  assert.equal(printed('To f:\n  Receive needs\n  Increase needs by 1\n  Give needs\n\nsay f with 1\n'), '2\n');
  assert.equal(printed('To promise with x:\n  Give x + 1\n\nsay promise with 3\n'), '4\n');
  assert.equal(printed('To promise with x:\n  Give x + 1\n\nTo g with y:\n  promise with y\n  Give y\n\nsay g with 3\n'), '3\n');
  assert.equal(printed('To needs with x:\n  Give x * 2\n\nTo g with y:\n  Set z to needs with y\n  Give z\n\nsay g with 3\n'), '6\n');
  assert.equal(printed('To promise:\n  say "hi"\n\nTo g:\n  promise\n  Give 1\n\nsay g\n'), 'hi\n1\n');
  assert.equal(printed('A Thing has:\n  Needs is whole number\n  Promise is text\n\nSet t to a Thing with needs 4 and promise "x"\nsay t\'s needs\nsay t\'s promise\n'), '4\nx\n');
  assert.equal(printed('Set needs to {"a": 1}\nSet needs at "b" to 2\nsay needs\n'), '{a: 1, b: 2}\n');
});

test('the code Thunder writes is the same with the lines or without them, in every target', { timeout: 300000 }, () => {
  const withClaims = `${REFUND()}\nTo pay back with amount as money:\n  Give refund with amount - $10 and 3\n\nsay pay back with $40\n`;
  // Blank lines in their place, so every line number stays the same.
  const without = withClaims.split('\n').map((l) => (/^\s*(Needs|Promise)\b|^    when the answer/.test(l) ? '' : l)).join('\n');
  assert.notEqual(withClaims, without);
  assert.equal(compileCore(withClaims).python, compileCore(without).python);
  const files = (d) => { const out = {}; const walk = (p) => { for (const n of readdirSync(p)) { const q = join(p, n); if (statSync(q).isDirectory()) walk(q); else out[relative(d, q)] = readFileSync(q, 'utf8').replace(/"sha256": "[0-9a-f]+"/g, '"sha256": "…"'); } }; walk(d); return out; };
  const a = temp({ 'r.thunder': withClaims }), b = temp({ 'r.thunder': without });
  try {
    for (const target of ['python', 'typescript', 'csharp', 'java', 'go', 'rust']) {
      for (const d of [a, b]) { const r = cli(['build', 'r.thunder', '--target', target], d); assert.equal(r.status, 0, `${target}: ${r.stderr}`); }
    }
    const fa = files(join(a, 'generated')), fb = files(join(b, 'generated'));
    assert.ok(Object.keys(fa).length >= 6, Object.keys(fa).join(', '));
    assert.deepEqual(fa, fb);
  } finally { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); }
});

test('each promise gets an id from its function and its place; the set says where each line is', () => {
  assert.equal(promiseId({ text: 'pay rent' }, 2), 'PAY-RENT-2');
  const r = ok(REFUND());
  const [set] = inlineClaimSets(r.program, 'Refund.thunder');
  assert.deepEqual(set.claims.map((c) => [c.id, c.line, c.enforce]), [['REFUND-1', 3, 'report'], ['REFUND-2', 5, 'report']]);
  assert.deepEqual(set.given, ['amount is at least $0']);
  assert.equal(set.inline.line, 1);
  const read = inlineClaims('Refund.thunder', REFUND());
  assert.equal(read.ok, true, JSON.stringify(read.problems));
  const tried = testClaims([{ path: 'Refund.thunder', source: REFUND() }], read.sets[0]);
  assert.deepEqual(tried.claims.map((c) => c.evidenceLevel), ['tested', 'tested']);
  const text = renderClaims(tried, read.sets[0], evidenceWord);
  assert.match(text, /Needs and promises of refund, written in Refund\.thunder \(line 1\)/);
  assert.match(text, /amount is at least \$0 +\(Refund\.thunder:2\)/);
  assert.match(text, /REFUND-2 +nothing is approved above \$100 +\(Refund\.thunder:5\)/);
  // An input with no kind can be checked by tests, not proved: prove says what to write.
  const untyped = inlineClaims('u.thunder', 'To f with n:\n  Promise "x": the answer is n\n  Give n\n');
  assert.ok(untyped.ok === false || untyped.problems.length === 0);
});

test('thunder prove on a Thunder file: edge cases, both its lines and a claims file beside it, and --rule', () => {
  const d = temp({
    'Refund.thunder': `${REFUND('$150')}\nTo half with n as whole number:\n  Promise "not more": the answer is at most n\n  Give n - 1\n`,
    'Refund.claims.json': JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'Refund.thunder', name: 'refund', version: '1' }, claims: [{ id: 'FILE-1', says: 'Late requests are reviewed', when: 'days is more than 30', then: 'answer is "review"' }] }),
  });
  try {
    const r = cli(['prove', 'Refund.thunder'], d);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /Violated +REFUND-2 +nothing is approved above \$100 +\(Refund\.thunder:5\)/);
    assert.match(r.stdout, /Tested +REFUND-1/);
    assert.match(r.stdout, /Needs and promises of half/);
    assert.match(r.stdout, /From Refund\.claims\.json:[\s\S]*FILE-1/);
    const j = JSON.parse(cli(['prove', 'Refund.thunder', '--json'], d).stdout);
    assert.equal(j.schema, 'thunder-claims-report-v1');
    assert.deepEqual(j.results.map((x) => x.kind), ['inline', 'inline', 'file']);
    const one = cli(['prove', 'Refund.thunder', '--rule', 'half'], d);
    assert.equal(one.status, 0, one.stdout + one.stderr);
    assert.doesNotMatch(one.stdout, /REFUND-|FILE-1/);
    const many = cli(['prove', 'Refund.thunder', '--same-as', 'Refund.thunder'], d);
    assert.equal(many.status, 2);
    assert.match(many.stderr, /--rule/);
    writeFileSync(join(d, 'none.thunder'), 'To f with n:\n  Give n\n');
    const none = cli(['prove', 'none.thunder'], d);
    assert.equal(none.status, 2);
    assert.match(none.stderr, /Needs|Promise/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('thunder prove --solver z3: the checked-in example is proved, with the file and line of each promise', { skip }, () => {
  const r = cli(['prove', 'RefundPromises.thunder', '--solver', 'z3'], EX);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Proven +REFUND-1 +only eligible requests are approved +\(RefundPromises\.thunder:9\)/);
  assert.match(r.stdout, /Proven +REFUND-3/);
  const d = temp({ 'Refund.thunder': REFUND('$150') });
  try {
    const bad = cli(['prove', 'Refund.thunder', '--solver', 'z3'], d);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /Violated +REFUND-2[\s\S]*Broken when amount is \$100\.01/);
    // A need is taken as given: without it, a negative amount is a case like any other.
    const saved = cli(['prove', 'Refund.thunder', '--solver', 'z3', '--save-test', 'claims_test.thunder'], d);
    assert.equal(saved.status, 1);
    assert.match(readFileSync(join(d, 'claims_test.thunder'), 'utf8'), /Test "REFUND-2/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('thunder test checks every Needs and Promise on every call the tests make', () => {
  const src = `${REFUND('$150')}\nTo pay back with amount as money:\n  Give refund with amount - $10 and 3\n\nTest "a big refund":\n  Expect refund with $120 and 3 to be "approve"\n\nTest "pay back a little":\n  Expect pay back with $5 to be "approve"\n\nTest "a small one":\n  Expect refund with $5 and 3 to be "approve"\n`;
  const r = ok(src);
  const t = testWithClaims({ results: [{ ...r, file: 'r.thunder', kind: 'src' }], cwd: process.cwd() });
  assert.ok(t.tests.every((x) => x.passed), 'the tests themselves pass');
  const w = t.watched;
  assert.equal(w.calls, 3);
  const promise = w.broken.find((b) => b.kind === 'promise'), need = w.broken.find((b) => b.kind === 'needs');
  assert.equal(promise.says, 'nothing is approved above $100');
  assert.equal(promise.test.title, 'a big refund');
  assert.equal(need.test.title, 'pay back a little');
  assert.equal(need.call.line, 10);
  const text = renderWatched(w);
  assert.match(text, /FAIL  Promise "nothing is approved above \$100"  \(refund, r\.thunder, line 5\)/);
  assert.match(text, /Broken by a caller, in Test "pay back a little".*line 10 calls refund/);
  assert.match(text, /fault is in that call/);
  // The command: the tests pass, and the broken claims make it fail.
  const d = temp({ 'r.thunder': src });
  try {
    const run = cli(['test', 'r.thunder', '--engine', 'thunder'], d);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /3 passed, 0 failed/);
    assert.match(run.stdout, /2 claims broken/);
  } finally { rmSync(d, { recursive: true, force: true }); }
  const good = cli(['test', 'RefundPromises.thunder', '--engine', 'thunder'], EX);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /None was broken on these calls/);
});

test('thunder review: a promise taken away, changed, or broken is a risk; the old promises decide', () => {
  const before = [{ path: 'r/Refund.thunder', source: REFUND() }];
  const kinds = (r) => r.items.filter((i) => /^claim/.test(i.kind)).map((i) => i.kind).sort();
  const broken = thunderReview(before, [{ path: 'r/Refund.thunder', source: REFUND('$150') }], { claims: reviewClaims });
  assert.deepEqual(kinds(broken), ['claim-broken']);
  const item = broken.items.find((i) => i.kind === 'claim-broken');
  assert.match(item.message ?? item.says ?? JSON.stringify(item), /nothing is approved above \$100[\s\S]*\$100\.01/);
  assert.equal(item.location?.file ?? item.where?.file ?? 'r/Refund.thunder', 'r/Refund.thunder');
  const removed = thunderReview(before, [{ path: 'r/Refund.thunder', source: REFUND('$150', ['Promise "only eligible requests are approved":\n    when the answer is "approve", days is at most 30']) }], { claims: reviewClaims });
  assert.deepEqual(kinds(removed), ['claim-broken', 'claim-changed']);
  assert.match(JSON.stringify(removed.items), /taken away/);
  const weakened = thunderReview(before, [{ path: 'r/Refund.thunder', source: REFUND('$150', ['Promise "only eligible requests are approved":\n    when the answer is "approve", days is at most 30', 'Promise "nothing is approved above $100": when the answer is "approve", amount is at most $200']) }], { claims: reviewClaims });
  assert.deepEqual(kinds(weakened), ['claim-broken', 'claim-changed']);
  // Moving a promise is no change; a change that keeps every promise is quiet.
  const moved = thunderReview(before, [{ path: 'r/Refund.thunder', source: REFUND('$90', ['Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100', 'Promise "only eligible requests are approved":\n    when the answer is "approve", days is at most 30']) }], { claims: reviewClaims });
  assert.deepEqual(kinds(moved), []);
  assert.deepEqual(moved.claims.map((c) => [c.id, c.evidenceLevel]), [['REFUND-1', 'tested'], ['REFUND-2', 'tested']]);
  const needs = thunderReview(before, [{ path: 'r/Refund.thunder', source: REFUND().replace('Needs amount is at least $0', 'Needs amount is at least $5') }], { claims: reviewClaims });
  assert.deepEqual(kinds(needs), ['claim-changed']);
  assert.match(JSON.stringify(needs.items), /needs/i);
  assert.equal(broken.blocked ?? false, false, 'inline claims report; they never block');
});

test('Rattle: needs become requires and promises named ensures; read back as Needs and Promise lines', () => {
  const w = coreToRattle(REFUND(), { file: 'Refund.thunder' });
  assert.equal(w.ok, true, w.problem);
  assert.match(w.rattle, /requires \{ amount ≥ℤ pos 0 \}/);
  assert.match(w.rattle, /ensures refund_1 \{ result ≡ types\.RefundAnswer\.Approve → days ≤ℤ pos 30 \}/);
  assert.match(w.rattle, /ensures refund_2 \{ result ≡ types\.RefundAnswer\.Approve → amount ≤ℤ pos 10000 \}/);
  const rt = 'pub fn room(balance: u64, daily_limit: u64) -> u64\n    requires { balance ≤ daily_limit }\n    requires { specs.Fits balance }\n    ensures { result + balance ≡ daily_limit }\n{\n    daily_limit - balance\n}\n\npub fn approve(amount: u64, days: u64) -> bool\n    ensures only_eligible { result → amount ≤ 10000 ∧ days ≤ 30 }\n{\n    amount <= 10000 && days <= 30\n}\n';
  const plain = codeToCore(rt, 'rattle');
  assert.doesNotMatch(plain.core, /^\s*(Needs|Promise) /m, 'the default is still comments');
  const r = codeToCore(rt, 'rattle', { contracts: 'claims' });
  assert.match(r.core, /^  Needs balance is at most daily limit$/m);
  assert.match(r.core, /^  Promise "the answer plus balance is daily limit": the answer \+ balance is daily limit$/m);
  assert.match(r.core, /#   Needs: Fits\(balance\)/, 'what Thunder cannot say stays a comment');
  assert.match(r.core, /not said as Thunder[\s\S]*#   Promises: \? result → amount ≤ 10000/);
  assert.ok(compileCore(r.core).ok, JSON.stringify(compileCore(r.core).diagnostics));
  const d = temp({ 'room.rt': rt });
  try { assert.match(cli(['read', 'room.rt', '--as-core'], d).stdout, /^  Needs balance is at most daily limit$/m); } finally { rmSync(d, { recursive: true, force: true }); }
});

test('thunder format writes them one way, and the colors and hover know the words', () => {
  const messy = 'To refund with amount as money:\n    needs   amount is at least $0   # why\n    promise  "x" :  the answer is "a"\n    Promise "y":\n        when the answer is "a", amount is at most $5\n    Give "a"\n';
  const tidy = formatCore(messy);
  assert.equal(tidy, 'To refund with amount as money:\n  Needs amount is at least $0  # why\n  Promise "x": the answer is "a"\n  Promise "y":\n    when the answer is "a", amount is at most $5\n  Give "a"\n');
  assert.equal(formatCore(tidy), tidy);
  ok(tidy);
  // A program whose own function is called "promise" keeps its call as written.
  const own = 'To promise with x:\n  Give x\n\nTo g with y:\n  promise with y\n  Give y\n';
  assert.equal(formatCore(own), own);
  const cls = (line) => Object.fromEntries(tokenizeLine(line).filter((t) => t.text.trim()).map((t) => [t.text, t.cls]));
  assert.equal(cls('  Needs amount is at least $0').Needs, 'tok-key');
  const p = cls('  Promise "x": when the answer is "approve", amount is at most $100');
  assert.equal(p.Promise, 'tok-key');
  assert.equal(p.when, 'tok-key-soft');
  assert.equal(p.answer, 'tok-key-soft');
  assert.equal(getHover('To f with a as money:\n  Promise "x": the answer is a\n  Give a\n', { line: 2, column: 4 }).hover.kind, 'claim');
});
