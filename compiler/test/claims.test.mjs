// Claims: what must always be true of a rule, read from a small file, tried on edge cases, and proved by Z3.
// The model of a rule is checked against Thunder's own engine and against trying every input, on random rules.
// Tests that need Z3 are skipped without it, except in CI (THUNDER_REQUIRE_Z3=1), where they must run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaims, testClaims, claimModel, claimRunner, edgeCases, differenceModel, claimHash, exampleTest } from '../src/claims.mjs';
import { proveClaims, proveSame, staleReasons } from '../src/prove.mjs';
import { findZ3, askZ3 } from '../src/solver-z3.mjs';
import { valueOf, variable, int, lt, and } from '../src/verify-model.mjs';
import { compileCore } from '../src/core/index.mjs';
import { engineForCalls } from '../src/core/engine-core.mjs';
import { randomRule, rng } from './support/random-rules.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), EX = join(HERE, '../../examples/verification');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;

const ELIGIBLE = 'amount is between $0 and $100 and days is between 0 and 30';
const REFUND = (cond = ELIGIBLE) => `To refund with amount as money and days as whole number:\n  Give "approve" when ${cond}\n  Give "review"\n`;
const set = (more = {}) => { const r = readClaims({ schema: 'thunder-claims-v1', rule: { file: 'r.thunder', name: 'refund', version: '1' }, claims: [
  { id: 'R1', says: 'Only eligible requests are approved', when: 'answer is "approve"', then: ELIGIBLE },
  { id: 'R2', says: 'Every eligible request is approved', when: ELIGIBLE, then: 'answer is "approve"' }], ...more }); assert.deepEqual(r.problems, []); return r.claims; };
const file = (source, path = 'r.thunder') => [{ path, source }];
const levels = (r) => r.claims.map((c) => c.evidenceLevel);
const one = (claim, rule = {}, more = {}) => set({ rule: { file: 'r.thunder', name: 'decide', ...rule }, claims: [{ id: 'C', says: 'c', ...claim }], ...more });

test('the model of a rule gives the engine\'s answer, on random rules', () => {
  const s = { rule: { file: 'r.thunder', name: 'decide', version: null }, inputs: { amount: { kind: 'money', from: -3, to: 3 }, count: { kind: 'whole number', from: -3, to: 4 }, kind: { oneOf: ['a', 'b', 'c'] } }, given: [], claims: [] };
  let rules = 0, runs = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const m = claimModel(file(randomRule(seed)), s); if (!m.ok) { assert.match(m.reason, /ways through|deeper than/, `seed ${seed}`); continue; }
    rules++; const run = claimRunner(m);
    for (const v of edgeCases(m, { most: 300 }).cases) { runs++; const r = run(v); assert.ok(!r.failed && r.agrees, `seed ${seed}: ${JSON.stringify(r)}\n${randomRule(seed)}`); }
  }
  assert.ok(rules > 100 && runs > 20000, `${rules} rules, ${runs} runs`);
});

test('Z3 says two rules are the same exactly when trying every input does', { skip }, async () => {
  const s = { rule: { file: 'r.thunder', name: 'decide', version: null }, inputs: { amount: { kind: 'money', from: '-0.05', to: '0.05' }, count: { kind: 'whole number', from: -3, to: 4 }, kind: { oneOf: ['a', 'b', 'c'] } }, given: [], claims: [] };
  const turn = { 'at least': 'more than', 'more than': 'at least', 'at most': 'less than', 'less than': 'at most' }, seen = { proven: 0, violated: 0 };
  for (let seed = 1; seed <= 45; seed++) {
    const a = randomRule(seed), hits = [...a.matchAll(/at least|at most|more than|less than/g)], h = hits[Math.floor(rng(seed + 9e6)() * hits.length)]; if (!h) continue;
    const b = a.slice(0, h.index) + turn[h[0]] + a.slice(h.index + h[0].length), m = differenceModel(file(a), file(b), s); if (!m.ok) continue;
    const { cases, all } = edgeCases(m.before); assert.ok(all);
    const x = claimRunner(m.before), y = claimRunner(m.after);
    const differ = cases.some((v) => { const p = x(v), q = y(v); return p.stops != null || q.stops != null ? (p.stops == null) !== (q.stops == null) : p.answer !== q.answer && !(Number(p.answer.replace('$', '')) === Number(q.answer.replace('$', ''))); });
    const r = await proveSame(file(a), file(b), s);
    assert.equal(r.status, differ ? 'violated' : 'proven', `seed ${seed}: ${r.reason}`); seen[r.status]++;
  }
  assert.ok(seen.proven > 5 && seen.violated > 5, JSON.stringify(seen));
});

test('refunds from $0 to $100 within 30 days: both directions are proved; a strict limit breaks at exactly $100', { skip }, async () => {
  const good = await proveClaims(file(REFUND()), set());
  assert.deepEqual([good.status, levels(good), good.solver.name], ['proven', ['proven', 'proven'], 'z3']);
  const strict = await proveClaims(file(REFUND('amount is at least $0 and amount is less than $100 and days is between 0 and 30')), set());
  assert.deepEqual(levels(strict), ['proven', 'violated'], 'proving only "not too much is approved" would miss this');
  assert.deepEqual([strict.claims[1].example.values.amount, strict.claims[1].example.answer, strict.claims[1].example.replayed], ['100.00', 'review', 'thunder']);
  assert.ok(strict.claims[1].example.values.days >= 0 && strict.claims[1].example.values.days <= 30);
  // What was reviewed did not change; the program did.
  assert.deepEqual(strict.claims.map((c) => c.hash), good.claims.map((c) => c.hash));
  assert.equal(strict.identity.claims, good.identity.claims); assert.notEqual(strict.identity.rule, good.identity.rule);
  const none = await proveClaims(file('To refund with amount as money and days as whole number:\n  Give "review"\n'), set());
  assert.deepEqual(levels(none), ['unverified', 'violated'], 'a rule that never approves does not earn "only eligible requests are approved"');
  assert.match(none.claims[0].reason, /checks nothing/);
});

test('an authorization that became "or" shows a newly allowed pair', { skip }, async () => {
  const ts = (op) => file(`export function canExport(isAdmin: boolean, sameOrg: boolean) {\n  if (isAdmin ${op} sameOrg) {\n    return "Allow";\n  }\n  return "Deny";\n}\n`, 'a.ts');
  const s = set({ rule: { file: 'a.ts', name: 'canExport' }, inputs: { isAdmin: 'yes/no', sameOrg: 'yes/no' }, claims: [{ id: 'A', says: 'Only an admin of the same organization', when: 'answer is "Allow"', then: 'isAdmin and sameOrg' }] });
  assert.equal((await proveClaims(ts('&&'), s)).status, 'proven');
  const bad = await proveClaims(ts('||'), s), { values } = bad.claims[0].example;
  assert.equal(bad.status, 'violated'); assert.notEqual(values.isAdmin, values.sameOrg); assert.equal(bad.scope, 'translation');
  assert.ok(bad.notes.some((n) => /Thunder's translation/.test(n)));
  const t = testClaims(ts('||'), s); assert.deepEqual([t.all, t.checked, t.claims[0].examples.length], [true, 4, 2]);
});

test('the same condition in another order is the same; rules in another order are not', { skip }, async () => {
  const s = set({ claims: [{ id: 'x', says: 'x', never: 'days is 1 and days is 2' }] });
  assert.equal((await proveSame(file(REFUND()), file(REFUND('days is at most 30 and amount is not negative and days is at least 0 and not (amount is more than $100)')), s)).status, 'proven');
  const order = (a, b) => `To refund with amount as money and days as whole number:\n  Give "${a[0]}" when ${a[1]}\n  Give "${b[0]}" when ${b[1]}\n  Give "approve"\n`;
  const big = ['manager', 'amount is more than $100'], late = ['refuse', 'days is more than 30'];
  const r = await proveSame(file(order(big, late)), file(order(late, big)), s);
  assert.equal(r.status, 'violated'); assert.deepEqual([r.example.before, r.example.after], ['manager', 'refuse']);
  assert.ok(Number(r.example.values.amount) > 100 && r.example.values.days > 30);
});

test('money is exact, also at a tenth of a cent; whole numbers have no limit; rounding is half away from zero', { skip }, async () => {
  const tax = 'To decide with amount as money:\n  Give round (amount * 12.5%) to 2 places\n';
  const cents = one({ never: 'answer is more than amount' }, {}, { inputs: { amount: { from: 0 } } });
  assert.equal((await proveClaims(file(tax), cents)).status, 'proven');
  const r = await proveClaims(file(tax), one({ then: 'answer is not $0.01' })); // $0.04 * 12.5% = $0.005, which rounds to $0.01
  assert.deepEqual([r.status, r.claims[0].example.values.amount], ['violated', '0.04']);
  const fine = await proveClaims(file('To decide with amount as money:\n  Give amount is $0.005\n'), one({ then: 'answer is no' }));
  assert.equal(fine.status, 'proven', 'no whole number of cents is half a cent');
  assert.equal((await proveClaims(file('To decide with amount as money:\n  Give amount is $0.005\n'), one({ then: 'answer is no' }, {}, { inputs: { amount: { kind: 'money', decimals: 3 } } }))).status, 'violated');
  const huge = await proveClaims(file('To decide with n as whole number:\n  Give n + 1 is 123456789012345678901234567891\n'), one({ then: 'answer is no' }));
  assert.equal(huge.claims[0].example.values.n, '123456789012345678901234567890', 'written as text, so no digit is lost');
});

test('a claim that checks nothing is never proved', { skip }, async () => {
  const why = async (claim, more, src = REFUND()) => { const r = await proveClaims(file(src), set({ claims: [{ id: 'C', says: 'c', ...claim }], ...more })); assert.equal(r.status, 'incomplete'); return [r.claims[0].why, r.claims[0].reason]; };
  assert.equal((await why({ then: 'answer is "approve"' }, { given: ['days is more than 5', 'days is less than 3'] }))[0], 'empty');
  assert.equal((await why({ when: 'answer is "refuse"', then: 'days is 1' }))[0], 'never-reached');
  assert.equal((await why({ when: 'days is more than 5', then: 'days is more than 3' }))[0], 'always-true');
  assert.equal((await why({ then: 'days is less than 10' }, { given: ['days is less than 3'] }))[0], 'always-true', 'what is given already says it');
});

test('a rule that stops has no answer: a promise about the answer is broken there', { skip }, async () => {
  const src = 'To decide with n as whole number:\n  If n is negative:\n    Stop with "no"\n  Give n\n';
  const r = await proveClaims(file(src), one({ then: 'answer is at least 0' }));
  assert.equal(r.status, 'violated'); assert.match(r.claims[0].example.stops, /no/);
  assert.equal((await proveClaims(file(src), one({ when: 'n is not negative', then: 'answer is n' }))).status, 'proven');
});

test('what is not modeled is refused, with the line', () => {
  const not = (src, re, more) => { const r = testClaims(file(src), one({ then: 'answer is 1' }, {}, more)); assert.equal(r.claims[0].evidenceLevel, 'unverified'); assert.match(r.claims[0].reason, re); return r.line; };
  assert.equal(not('To decide with n as whole number:\n  Set total to 0\n  For each i from 1 to n:\n    Increase total by i\n  Give total\n', /loop is not modeled/), 3);
  not('To decide with m as whole number and n as whole number:\n  Give m * n\n', /Two values that can both change are multiplied/);
  not('To decide with n as whole number:\n  Give n / 3\n', /does not come out even/, { inputs: { n: { from: 0, to: 9 } } });
  not('To decide with n as whole number:\n  Give decide with n\n', /calls itself/);
  not('To decide with n:\n  Give n\n', /Say what kind "n" is/);
  not('To decide with n as number:\n  Give n\n', /how many digits/);
  not('To decide with n as number:\n  Give n + 1\n', /28 digits/, { inputs: { n: { kind: 'number', decimals: 12, from: 0, to: '99999999999999999999' } } });
  // Code in another language: decimals there are not exact, and its whole numbers end.
  const ts = testClaims(file('export function decide(n: number): number {\n  return n + 1;\n}\n', 'a.ts'), one({ then: 'answer is more than n' }, { file: 'a.ts' }, { inputs: { n: 'whole number' } }));
  assert.match(ts.claims[0].reason, /larger than the language keeps exactly/);
});

test('a claims file: what is wrong is said, and nothing in it can reach outside', () => {
  const bad = (d, re) => { const r = readClaims(d); assert.equal(r.ok, false); assert.ok(r.problems.some((p) => re.test(p)), JSON.stringify(r.problems)); };
  const ok = { schema: 'thunder-claims-v1', rule: { file: 'a', name: 'b' }, claims: [{ id: '1', says: 'x', then: 'yes' }] };
  assert.equal(readClaims(ok).ok, true);
  bad('{', /not valid JSON/); bad({ ...ok, schema: 'v9' }, /"schema" must be/); bad({ ...ok, rule: { file: '../a', name: 'b' } }, /inside this project/); bad({ ...ok, rule: { file: '/etc/a', name: 'b' } }, /inside this project/);
  bad({ ...ok, clams: [] }, /"clams", which Thunder does not know/); bad({ ...ok, claims: [] }, /at least one/); bad({ ...ok, claims: [ok.claims[0], ok.claims[0]] }, /Two claims have the id/);
  bad({ ...ok, claims: [{ id: '1', says: 'x', then: 'yes', never: 'no' }] }, /either "then"/); bad({ ...ok, claims: [{ id: '1', says: 'x', then: 'yes\nTo hack:' }] }, /one line/); bad({ ...ok, inputs: { a: { from: 1e20 } } }, /too large/);
  const tricky = (then, re, src = `Keep the limit at 5\n\n${REFUND()}`) => { const r = testClaims(file(src), set({ claims: [{ id: 'C', says: 'c', then }] })); assert.equal(r.claims[0].evidenceLevel, 'unverified'); assert.match(r.claims[0].reason, re); };
  tricky('days is less than the limit', /uses "limit" from the program/); tricky('(refund with $1 and 1) is "x"', /from the program/); tricky('days is (', /could not read/);
  assert.match(testClaims(file(REFUND().replaceAll('amount', 'total')), set({ inputs: { amount: 'money' } })).reason, /does not take it.*review the claims/);
});

test('the solver: missing, inside the project, too slow, wrong, or lying is never a proof', { skip: process.platform === 'win32' ? 'shell scripts' : false }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-z3-'));
  const fake = (name, body) => { const p = join(dir, name); writeFileSync(p, `#!/bin/sh\n${body}\n`); chmodSync(p, 0o755); return p; };
  const version = 'read line; case "$line" in *get-info*) echo \'(:version "4.0.0")\'; exit;; esac; cat > /dev/null;';
  try {
    const get = async (opts) => { const r = await proveClaims(file(REFUND()), set(), opts); assert.equal(r.status, 'incomplete'); assert.deepEqual(levels(r), ['unverified', 'unverified']); return r.claims[0].reason; };
    assert.match(await get({ env: { PATH: '/nowhere' } }), /not installed/);
    assert.match(await get({ z3: 'z3' }), /full path/);
    assert.match(await get({ z3: fake('own', 'echo unsat'), project: dir }), /inside this project/);
    assert.match(await get({ z3: fake('other', 'echo hello') }), /did not answer as z3 does/);
    for (const [name, body, re] of [['slow', 'sleep 5', /longer than 0\.4/], ['odd', 'echo maybe', /could not be read/], ['cut', 'echo "sat ((v0 1"', /cut short/], ['crash', 'exit 3', /could not be read/], ['unsure', 'echo unknown', /could not decide/], ['liar', 'echo "sat ((v0 1) (v1 99))"', /./]])
      assert.match(await get({ z3: fake(name, `${version} ${body}`), seconds: 0.4 }), re, name);
    // It says nothing can happen at all: then nothing was checked, which is not a proof either.
    assert.match(await get({ z3: fake('never', `${version} echo unsat`) }), /No input fits/);
    const stop = new AbortController(); stop.abort();
    assert.match(await get({ z3: z3.path ?? fake('v', version), signal: stop.signal }), /stopped/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('questions to Z3 hold no text from the program, and its example is checked', { skip }, async () => {
  const src = 'To decide with kind as text and n as whole number:\n  Give yes when kind is "(exit) ; rm -rf" and n is 3\n  Give no\n', s = one({ never: 'answer is yes' }), m = claimModel(file(src), s);
  const r = await askZ3(z3.path, [...m.domain, m.claims[0].breaks]);
  assert.ok(!/exit|rm|kind/.test(r.query)); assert.equal(r.answer, 'yes');
  assert.deepEqual((await proveClaims(file(src), s)).claims[0].example.values, { kind: '(exit) ; rm -rf', n: 3 });
  const v = variable('x', 'Int'), t = and(lt(int(3), v), lt(v, int(5))), a = await askZ3(z3.path, [t], { want: [v] });
  assert.equal(a.vars.get('x'), 4n); assert.equal(valueOf(t, a.vars), true);
});

test('a saved record goes out of date when the claims, the program, or Thunder changes', { skip }, async () => {
  const r = JSON.parse(JSON.stringify(await proveClaims(file(REFUND()), set())));
  assert.deepEqual(staleReasons(r, file(REFUND()), set()), []);
  assert.deepEqual(staleReasons(r, file(`# a note\n${REFUND()}`), set()), ['The program changed.']);
  assert.deepEqual(staleReasons(r, file(REFUND()), set({ given: ['days is 1'] })), ['The claims changed.']);
  assert.match(staleReasons({ ...r, compiler: '0.0.1' }, file(REFUND()), set())[0], /another version/);
  assert.deepEqual(await proveClaims(file(REFUND()), set()).then((x) => JSON.parse(JSON.stringify(x))), r, 'the same record every time: no clock in it');
  const s = set(); assert.equal(claimHash(s, s.claims[0]), claimHash(s, { ...s.claims[0], says: 'other words' }));
});

test('a broken claim as a test: it fails on the broken rule and passes on the right one', () => {
  const bad = REFUND('amount is at least $0 and amount is less than $100 and days is between 0 and 30'), s = set(), r = testClaims(file(bad), s), m = claimModel(file(bad), s);
  const t = exampleTest(m, 'R2', r.claims[1].examples[0]);
  assert.match(t.text, /Expect refund with \$100\.00 and 0 to be "approve"/);
  const passes = (rule) => { const k = compileCore(`${rule}\n${t.text}`); assert.ok(k.ok, JSON.stringify(k.diagnostics)); const e = engineForCalls({ results: [k] }); try { e.test(e.mods[0], k.program.body.find((b) => b.k === 'test')); return true; } catch { return false; } };
  assert.deepEqual([passes(bad), passes(REFUND())], [false, true]);
  const wide = REFUND('amount is at least $0 and days is between 0 and 30'), w = testClaims(file(wide), s);
  assert.match(exampleTest(claimModel(file(wide), s), 'R1', w.claims[0].examples[0]).text, /Expect \(refund with .*\) is not "approve"/);
});

test('either/or data, records, and their Never rules', { skip }, async () => {
  const pay = 'A Payment is one of:\n  Successful with amount as money\n  Declined with reason as text\n  Pending\n\nTo decide:\n  Receive payment as Payment\n  Depending on payment:\n    Successful:\n      Give "paid"\n    Declined:\n      Give "declined"\n    Pending:\n      Give "waiting"\n';
  assert.equal((await proveClaims(file(pay), one({ when: 'answer is "paid"', then: 'payment is successful' }))).status, 'proven');
  const r = await proveClaims(file(pay.replace('Give "waiting"', 'Give "paid"')), one({ when: 'answer is "paid"', then: 'payment is successful' }));
  assert.deepEqual(r.claims[0].example.values, { payment: { which: 'pending' } });
  const move = (credit) => `A Moved has:\n  Source is money\n  Target is money\n  Accepted is yes/no\n\nTo decide with source as money, target as money, amount as money:\n  If amount is positive and amount is at most source:\n    Give a Moved with source source - amount and target target + ${credit} and accepted yes\n  Give a Moved with source source and target target and accepted no\n`;
  const kept = one({ then: "answer's source + answer's target is source + target" });
  assert.equal((await proveClaims(file(move('amount')), kept)).status, 'proven');
  assert.equal((await proveClaims(file(move('$0')), kept)).status, 'violated');
  const never = 'A Account has:\n  Balance is money\n  Never allow a negative balance\n\nTo decide with account as Account and amount as money:\n  Give a Account with balance account\'s balance - amount\n';
  const n = await proveClaims(file(never), one({ then: "answer's balance is at least $0" }));
  assert.equal(n.status, 'violated'); assert.match(n.claims[0].example.stops, /Never allow a negative balance/);
  assert.equal((await proveClaims(file(never), one({ when: "amount is at most account's balance", then: "answer's balance is at least $0" }))).status, 'proven');
});

test('thunder prove: the checked-in example, its exit codes, its record, and no false success without Z3', { skip }, () => {
  const run = (args, env = process.env) => spawnSync(process.execPath, [CLI, 'prove', ...args], { encoding: 'utf8', cwd: EX, env });
  const good = run(['Refund.claims.json', '--solver', 'z3', '--json']); assert.equal(good.status, 0, good.stderr); assert.equal(JSON.parse(good.stdout).status, 'proven');
  const bad = run(['RefundStrict.thunder', '--solver', 'z3']); assert.equal(bad.status, 1); assert.match(bad.stdout, /Violated +REFUND-2[\s\S]*Broken when amount is \$100\.00 and days is 0[\s\S]*Expect refund with \$100\.00 and 0 to be "approve"/);
  assert.equal(run(['refund_py.claims.json', '--solver', 'z3']).status, 0);
  const same = run(['Refund.claims.json', '--solver', 'z3', '--same-as', 'RefundStrict.thunder']); assert.equal(same.status, 1); assert.match(same.stdout, /Refund\.thunder: approve\n +RefundStrict\.thunder: review/);
  const edge = run(['Refund.claims.json']); assert.equal(edge.status, 0); assert.match(edge.stdout, /Tested[\s\S]*Other inputs were not tried/);
  const none = run(['Refund.claims.json', '--solver', 'z3'], { PATH: '/nowhere' }); assert.equal(none.status, 3); assert.match(none.stdout, /Unverified[\s\S]*Z3 is not installed/);
  assert.equal(run(['Refund.claims.json', '--solver', 'cvc5']).status, 2);
  const dir = mkdtempSync(join(tmpdir(), 'thunder-record-'));
  try {
    for (const f of ['Refund.claims.json', 'Refund.thunder']) copyFileSync(join(EX, f), join(dir, f));
    const here = (...a) => spawnSync(process.execPath, [CLI, 'prove', 'Refund.claims.json', '--solver', 'z3', ...a], { encoding: 'utf8', cwd: dir });
    assert.equal(here('--out', 'record.json').status, 0);
    assert.equal(here('--record', 'record.json').status, 0);
    writeFileSync(join(dir, 'Refund.thunder'), readFileSync(join(dir, 'Refund.thunder'), 'utf8').replace('between 0 and 30', 'between 0 and 31'));
    const old = here('--record', 'record.json'); assert.equal(old.status, 3); assert.match(old.stdout, /out of date:\n {2}The program changed/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('claims.schema.json and the reader know the same fields', () => {
  const d = JSON.parse(readFileSync(join(HERE, '../claims.schema.json'), 'utf8')), base = { schema: 'thunder-claims-v1', rule: { file: 'a', name: 'b' }, claims: [{ id: '1', says: 'x', then: 'yes' }] };
  const known = (o) => readClaims(o).problems.filter((p) => /does not know/.test(p));
  for (const k of Object.keys(d.properties)) assert.deepEqual(known({ ...base, [k]: base[k] ?? null }), [], k);
  for (const k of Object.keys(d.properties.claims.items.properties)) assert.deepEqual(known({ ...base, claims: [{ ...base.claims[0], [k]: 'x' }] }), [], k);
  for (const k of Object.keys(d.$defs.input.properties)) assert.deepEqual(known({ ...base, inputs: { a: { [k]: null } } }), [], k);
  for (const k of Object.keys(d.properties.rule.properties)) assert.deepEqual(known({ ...base, rule: { ...base.rule, [k]: 'x' } }), [], k);
  for (const k of Object.keys(d.properties.assumes.items.properties)) assert.deepEqual(known({ ...base, assumes: [{ [k]: 'x' }] }), [], k);
  // And the other way: everything the reader lists is in the schema.
  assert.deepEqual(known({ ...base, zz: 1 })[0].split('It knows: ')[1].replace('.', '').split(', ').sort(), Object.keys(d.properties).sort());
});
