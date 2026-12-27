// Thunder → Rattle, and back. A rule with its claims is written as a Rattle function with `requires` and `ensures`; a
// Rattle file that was read and edited as Thunder is written back with everything that was not edited byte for byte.
// Nothing here runs Rattle's checker, and the code says so: what Thunder writes is marked "not checked by Rattle".
// The programs were written for these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { coreToRattle, claimsFromRattle, RATTLE_WRITE_NOTE } from '../src/core/to-rattle.mjs';
import { rattleParts, clauseWords, clauseCondition } from '../src/rattle.mjs';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { readClaims } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { testEverywhere } from '../src/core/everywhere.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = join(HERE, '../../examples/verification');
const runs = (core, calls) => { const out = compileCore(`${core}\n\n${calls.map((c) => `say ${c}`).join('\n')}\n`); assert.ok(out.ok, JSON.stringify(out.diagnostics)); return runInProcess({ entry: out }).stdout.trim().split('\n'); };
const claims = (name, more) => readClaims({ schema: 'thunder-claims-v1', rule: { file: 'rules.thunder', name }, ...more }).claims;
const hasZ3 = spawnSync(process.env.THUNDER_Z3 || 'z3', ['--version']).status === 0;

const RULES = `To discount with price as money and percent as whole number:
  Stop with "more than half off" when percent is above 50
  Give price * (100 - percent)

To retry with attempts as whole number and limit as whole number:
  Give attempts is below limit

To search with items as list of whole number and target as whole number:
  Set low to 0
  Set high to count of items
  While low is below high:
    Set middle to low + ((high - low) / 2 without the remainder)
    When (items at (middle + 1)) is below target:
      low becomes middle + 1
    Otherwise:
      high becomes middle
  Give low
`;
const RULE_CLAIMS = [
  claims('retry', { given: ['attempts is at least 0', 'limit is at least 0'], claims: [{ id: 'RETRY-1', says: 'It stops at the limit', when: 'answer', then: 'attempts is below limit' }, { id: 'RETRY-2', says: 'It retries below the limit', when: 'attempts + 1 is at most limit', then: 'answer is true' }] }),
  claims('search', { claims: [{ id: 'SEARCH-1', says: 'The place is inside the list or just after it', then: 'answer is at most count of items' }] }),
  claims('discount', { inputs: { percent: { kind: 'whole number', from: 0, to: 100 } }, given: ['price is at least $0'], claims: [{ id: 'CAP-1', says: 'Never more than the price', then: 'answer is at most price * 100' }, { id: 'CAP-2', says: 'What is left', then: 'answer is price * 100 - price * percent' }] }),
];

test('a rule and its claims are written as Rattle: needs, promises, marks, and the note that Rattle has not checked it', () => {
  const r = coreToRattle(RULES, { claims: RULE_CLAIMS, file: 'rules.thunder' });
  assert.ok(r.functions.every((f) => f.written), JSON.stringify(r.functions.map((f) => f.why)));
  assert.equal(r.checked, false); assert.ok(r.rattle.includes(RATTLE_WRITE_NOTE)); assert.match(r.rattle, /not checked by Rattle/);
  // Numbers the claims say are never below 0 are u64, and "is at least 0" is then the type's to say.
  assert.match(r.rattle, /#\[total\]\npub fn retry\(attempts: u64, limit: u64\) -> bool\n    ensures retry_1 \{ result ≡ true → attempts < limit \}\n    ensures retry_2 \{ attempts \+ 1 ≤ limit → result ≡ true \}\n\{\n    attempts < limit\n\}/);
  // A list's places are usize, its values are not; Thunder counts from 1 and Rattle from 0. Reading a place can stop, so no mark.
  assert.match(r.rattle, /[^\]]\npub fn search\(items: &\[i64\], target: i64\) -> usize\n    ensures search_1 \{ result ≤ length items\.now \}/);
  assert.match(r.rattle, /let middle = low \+ \(high - low\) \/ 2;\n        if items\[middle\] < target \{/);
  // A rule that can stop has no mark, and says what that means. Money is whole cents. A limit on an input is a need.
  const d = r.functions.find((f) => f.name === 'discount');
  assert.match(r.rattle, /pub fn discount\(price: u64, percent: u64\) -> u64\n    requires \{ percent ≤ 100 \}\n    ensures cap_1 \{ result ≤ price \* 100 \}\n\{\n    if percent > 50 \{\n        panic!\("more than half off"\);\n    \}\n    price \* \(100 - percent\)\n\}/);
  assert.ok(d.notes.some((n) => /can stop/.test(n)));
  // A subtraction in a claim about numbers that are never below 0 is not the same in Rattle, so it is not written.
  assert.ok(d.notes.some((n) => /Not written \(claim CAP-2\).*stops at 0/.test(n)), JSON.stringify(d.notes));
  assert.doesNotMatch(r.rattle, /cap_2/);
  assert.deepEqual(d.left.map((l) => l.from), ['claim CAP-2']); assert.equal(r.ok, false, 'a claim that was left out is never a full success');
  assert.equal(coreToRattle(RULES, { claims: RULE_CLAIMS.slice(0, 2) }).ok, true);
  // Every clause Thunder wrote reads back as the condition it came from.
  for (const f of r.functions) for (const c of f.clauses) { assert.ok(c.back, c.text); assert.ok(clauseWords(c.text), c.text); }
  assert.deepEqual(r.functions.find((f) => f.name === 'retry').clauses.map((c) => [c.back.when, c.back.then]), [['answer is true', 'attempts is less than limit'], ['attempts + 1 is at most limit', 'answer is true']]);
});

test('Thunder → Rattle → Thunder: the same answers on the engine, and the same contract', () => {
  const r = coreToRattle(RULES, { claims: RULE_CLAIMS });
  const back = codeToCore(r.rattle, 'rattle');
  assert.ok(back.functions.every((f) => f.exact), JSON.stringify(back.functions.map((f) => f.notTranslated)));
  const calls = ['retry with 2 and 3', 'retry with 3 and 3', 'search with [1, 3, 5, 7] and 5', 'search with [1, 3, 5, 7] and 8', 'search with [] and 1', 'discount with 2000 and 25'];
  const mine = runs(RULES, ['retry with 2 and 3', 'retry with 3 and 3', 'search with [1, 3, 5, 7] and 5', 'search with [1, 3, 5, 7] and 8', 'search with [] and 1', 'discount with $20 and 25']);
  assert.deepEqual(mine, ['yes', 'no', '2', '4', '0', '$1,500.00']);
  // (Money is whole cents in Rattle: $20 is 2000, and $1,500.00 is 150000.)
  assert.deepEqual(runs(back.core, calls), ['yes', 'no', '2', '4', '0', '150000']);
  assert.deepEqual(back.functions.find((f) => f.name === 'retry').contract.map((c) => c.says), ['it never crashes, and it always finishes', 'if the answer is yes, then attempts is less than limit', 'if attempts plus 1 is at most limit, then the answer is yes']);
});

const BANK = `// A small bank. Its proofs are in proofs/Lib.antt.
#![total]

use std::marker::Model;

/// How much more may be spent today.
#[total]
pub fn room(balance: u64, limit: u64) -> u64
    requires { balance ≤ limit }
    ensures  left { result + balance ≡ limit }
{
    limit - balance
}

#[partial]
pub fn fee(amount: u64, member: bool) -> u64
    ensures { member ≡ true → result ≡ 0 }
    ensures { result ≤ 5 }
{
    if member { 0 } else { 5 }
}

pub fn half(n: u64) -> u64
    ensures { result ≤ n }
{
    let h = n / 2;
    prove! { h ≤ n };
    h
}
`;

test('Rattle → Thunder → Rattle: an unedited file comes back byte for byte', () => {
  const reading = codeToCore(BANK, 'rattle');
  const r = coreToRattle(reading.core, { original: BANK, reading });
  assert.equal(r.rattle, BANK);
  assert.equal(r.ok, true); assert.equal(r.checked, false);
  assert.deepEqual(r.functions.map((f) => [f.name, f.kept, f.written]), [['room', true, false], ['fee', true, false], ['half', true, false]]);
});

test('Rattle → Thunder, one function edited → Rattle: its marks, signature, and contract stay; the rest of the file is untouched', () => {
  const reading = codeToCore(BANK, 'rattle');
  const edited = reading.core.replace('Give 5', 'Give 3');
  assert.notEqual(edited, reading.core);
  const r = coreToRattle(edited, { original: BANK, reading });
  assert.equal(r.ok, true, JSON.stringify(r.functions));
  assert.deepEqual(r.functions.map((f) => [f.name, f.kept, f.written]), [['room', true, false], ['fee', false, true], ['half', true, false]]);
  // Only fee's body changed. Everything before its `{` and after its `}` is the file's own text.
  const at = BANK.indexOf('#[partial]'), open = BANK.indexOf('{\n    if member'), end = BANK.indexOf('pub fn half');
  const lead = r.rattle.indexOf('// A small bank.');
  assert.match(r.rattle.slice(0, lead), /^\/\/ Thunder rewrote the body of: fee\. Experimental: written by Thunder, not checked by Rattle\./);
  const out = r.rattle.slice(lead);
  assert.equal(out.slice(0, open), BANK.slice(0, open)); assert.equal(out.slice(out.indexOf('pub fn half')), BANK.slice(end));
  assert.equal(out.slice(at, out.indexOf('pub fn half')), `#[partial]\npub fn fee(amount: u64, member: bool) -> u64\n    ensures { member ≡ true → result ≡ 0 }\n    ensures { result ≤ 5 }\n{\n    if member {\n        return 0;\n    }\n    3\n}\n\n`);
  // The same clauses, in the same places in their functions, as Rattle reads them.
  const clause = (src) => rattleParts(src).clauses.map((c) => [c.kind, c.name ?? null, c.text]);
  assert.deepEqual(clause(r.rattle), clause(BANK));
  assert.match(r.functions[1].notes[0], /proof that names the old body's steps has to be redone/);
  // And it reads back as the edited Thunder, with the edited answers.
  const again = codeToCore(r.rattle, 'rattle');
  assert.deepEqual(runs(again.core, ['fee with 500 and no', 'fee with 500 and yes', 'room with 30 and 100']), ['3', '0', '70']);
});

test('what Thunder cannot write back is said, and the Rattle file keeps its own text there', () => {
  const reading = codeToCore(BANK, 'rattle');
  // half has a proof step in its body: Thunder never rewrites that.
  const edited = reading.core.replace(/Set h to [^\n]*/, 'Set h to n / 4 without the remainder');
  assert.notEqual(edited, reading.core);
  const r = coreToRattle(edited, { original: BANK, reading });
  assert.equal(r.ok, false); assert.equal(r.rattle, BANK);
  assert.match(r.functions.find((f) => f.name === 'half').why, /proof steps \(prove! or ghost\) that only Rattle understands/);
  // A new function is not added to a Rattle file, and a missing one is not removed.
  const more = coreToRattle(`${reading.core}\n\nTo twice with n as whole number:\n  Give n * 2\n`, { original: BANK, reading });
  assert.equal(more.rattle, BANK); assert.match(more.functions.find((f) => f.name === 'twice').why, /adds no function/);
  const fewer = coreToRattle(reading.core.slice(0, reading.core.indexOf('To half')).replace(/(?:#[^\n]*\n)+$/, ''), { original: BANK, reading });
  assert.equal(fewer.rattle, BANK); assert.match(fewer.functions.find((f) => f.name === 'half').why, /removes nothing/);
});

test('only what is exact is written: each refusal names its line and reason', () => {
  const why = (core, set) => { const r = coreToRattle(core, set ? { claims: set } : {}); assert.equal(r.ok, false); return r.functions.find((f) => f.why).why; };
  assert.match(why('To greet with name as text:\n  Give "Hello, " + name\n'), /"name" is a text: only whole numbers, money, yes\/no, and lists of those/);
  assert.match(why('To share with total as money and people as whole number:\n  Give total / people\n'), /division that keeps decimals.*\(line 2\)/);
  assert.match(why('To pick with n as whole number:\n  When n is above 3:\n    Set size to 2\n  Otherwise:\n    Set size to 1\n  Give size\n'), /"size" gets its first value inside a block and is used after it/);
  assert.match(why('To mix with items as list of whole number:\n  Give count of items + (items at 1)\n'), /both as a place in a list and as a value/);
  assert.match(why('An Order has:\n  total is money\n\nTo free with n as whole number:\n  Give n is 0\n'), /Only functions are written as Rattle/);
  // Fixed answers become an enum, and a claim about an answer the rule never gives is refused.
  const refund = readFileSync(join(EXAMPLES, 'Refund.thunder'), 'utf8'), set = readClaims(readFileSync(join(EXAMPLES, 'Refund.claims.json'), 'utf8')).claims;
  const r = coreToRattle(refund, { claims: set });
  assert.equal(r.ok, true);
  assert.match(r.rattle, /pub enum RefundAnswer \{\n    Approve,\n    Review,\n\}\n\n#\[total\]\npub fn refund\(amount: i64, days: i64\) -> RefundAnswer\n    ensures refund_1 \{ result ≡ types\.RefundAnswer\.Approve → \(\(pos 0 ≤ℤ amount\) × \(amount ≤ℤ pos 10000\) × \(pos 0 ≤ℤ days\) × \(days ≤ℤ pos 30\)\) \}/);
  const other = coreToRattle(refund, { claims: { ...set, claims: [{ id: 'X', says: 'x', when: 'answer is "refuse"', then: 'days is above 30' }] } });
  assert.ok(other.functions[0].notes.some((n) => /the rule never gives "refuse"/i.test(n)));
});

test('a clause as a Thunder condition: exact, or nothing', () => {
  assert.deepEqual(clauseCondition('(result ≡ true) → (amount ≤ 10000 × days ≤ 30)'), { when: 'answer is true', then: 'amount is at most 10000 and days is at most 30', usesAnswer: true });
  assert.deepEqual(clauseCondition('result ≤ length items.now'), { when: null, then: 'answer is at most count of items', usesAnswer: true });
  assert.equal(clauseCondition('¬ (a ≡ 0) × (b <ℤ pos 5 ⊎ c ≥ℤ pos 2)').then, 'not (a is 0) and (b is less than 5 or c is at least 2)');
  assert.equal(clauseCondition('n % 2 ≡ 0').then, '(the remainder of n / 2) is 0');
  // Not exact, so not said: Rattle's minus stops at 0, a word from specs/, a value after the call, a binder, a division by a name.
  for (const c of ['result ≡ limit - balance', 'result ≡ specs.larger x y', 'self.new ≡ self.old ++ [ value ]', '(x : ℕ) → result ≡ x', 'result ≡ a / b', 'a ≡ b → c ≡ d → e ≡ f']) assert.equal(clauseCondition(c), null, c);
  // The signed comparisons are read in words too.
  assert.equal(clauseWords('x >ℤ pos 3 × y ≥ℤ x'), 'x is more than 3, and y is at least x');
});

test('a Rattle contract becomes Thunder claims, and Z3 proves or breaks them on Thunder\'s translation', { skip: !hasZ3 && 'Z3 is not installed' }, async () => {
  const src = (lt) => `#[total]\npub fn approve(amount: u64, days: u64) -> bool\n    requires { amount ≤ 1000000 }\n    ensures only { result ≡ true → (amount ≤ 10000) × (days ≤ 30) }\n    ensures every { (amount ≤ 10000) × (days ≤ 30) → result ≡ true }\n    ensures { specs.Audited result }\n{\n    amount <= 10000 && days ${lt} 30\n}\n`;
  const sets = claimsFromRattle(codeToCore(src('<='), 'rattle'), { file: 'approve.rt' });
  assert.equal(sets.length, 1);
  assert.deepEqual(sets[0].claims, { schema: 'thunder-claims-v1', rule: { file: 'approve.rt', name: 'approve' }, inputs: { amount: { kind: 'whole number', from: 0, to: '18446744073709551615' }, days: { kind: 'whole number', from: 0, to: '18446744073709551615' } }, given: ['amount is at most 1000000'],
    claims: [{ id: 'ONLY', says: 'Rattle: if the answer is yes, then amount is at most 10000, and days is at most 30', when: 'answer is true', then: 'amount is at most 10000 and days is at most 30' }, { id: 'EVERY', says: 'Rattle: if amount is at most 10000, and days is at most 30, then the answer is yes', when: 'amount is at most 10000 and days is at most 30', then: 'answer is true' }] });
  // What has no exact Thunder condition is listed, never dropped quietly.
  assert.deepEqual(sets[0].left.map((l) => [l.kind, l.code]), [['ensures', 'specs.Audited result']]);
  const set = readClaims(sets[0].claims); assert.deepEqual(set.problems, []);
  const good = await proveClaims([{ path: 'approve.rt', source: src('<=') }], set.claims, {});
  assert.deepEqual(good.claims.map((c) => c.evidenceLevel), ['proven', 'proven']);
  assert.equal(good.scope, 'translation'); assert.ok(good.notes.some((n) => /Thunder's translation/.test(n)));
  // The same contract on a body with `<` for `<=`: the promise breaks, with the input that breaks it.
  const bad = await proveClaims([{ path: 'approve.rt', source: src('<') }], set.claims, {});
  assert.deepEqual(bad.claims.map((c) => c.evidenceLevel), ['proven', 'violated']);
  assert.equal(bad.claims[1].example.says, 'amount is 0 and days is 30');
});

test('a need read from Rattle can be checked when the program runs, the same in six languages', { timeout: 600000 }, () => {
  const src = `pub fn room(balance: u64, daily_limit: u64) -> u64\n    requires { balance ≤ daily_limit }\n    requires { specs.Fits balance }\n    ensures { result + balance ≡ daily_limit }\n{\n    daily_limit - balance\n}\n`;
  // By default a contract is comments only, as before.
  const plain = codeToCore(src, 'rattle');
  assert.match(plain.core, /# What the Rattle code claims \(Thunder has not proved it here\):\n#   Needs: balance is at most daily limit\n/);
  assert.doesNotMatch(plain.core, /Stop with "Needs/);
  const r = codeToCore(src, 'rattle', { contracts: 'checks' });
  assert.match(r.core, /#   Needs \(checked when this runs\): balance is at most daily limit\n#   Needs: Fits\(balance\)\n/);
  assert.match(r.core, /To room with balance as whole number and daily limit as whole number:\n  Stop with "Needs: balance is at most daily limit" when not \(balance is at most daily limit\)\n/);
  assert.deepEqual(r.functions[0].contract.map((c) => [c.kind, c.checked ?? null]), [['requires', 'when it runs'], ['requires', null], ['ensures', null]]);
  const program = `${r.core}\n\nTest "a met need gives the answer":\n  Expect room with 30 and 100 to be 70\nTest "a need that is not met stops":\n  Expect room with 300 and 100 to fail with "Needs: balance is at most daily limit"\n`;
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rattle-')), file = join(dir, 'room.thunder');
  try {
    writeFileSync(file, program);
    const all = testEverywhere({ root: null, single: file, cwd: dir });
    const checked = all.targets.filter((t) => t.state !== 'not installed');
    assert.ok(checked.length >= 2, 'Python and TypeScript are always here');
    for (const t of checked) assert.equal(t.state, 'agrees', JSON.stringify(t));
    assert.equal(all.agree, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a list step other than the count is refused, never written as the length', () => {
  // Up to 2.9.0, "the sum of prices" in a promise was written as `length prices.now`, and in a step as `prices.len()`.
  const rule = `To add up with prices as list of whole number:
  Needs the count of prices is at most 8
  Promise "the sum of the prices": the answer is the sum of prices
  Promise "at most 100 for each price": the answer is at most 100 * the count of prices
  Set total to 0
  For each price in prices:
    Increase total by price
  Give total
`;
  const r = coreToRattle(rule, { file: 'sum.thunder' });
  const f = r.functions[0];
  assert.equal(f.written, true); assert.equal(r.ok, false);
  assert.doesNotMatch(r.rattle, /result ≡ length/);
  assert.match(r.rattle, /ensures add_up_2 \{ result ≤ 100 \* length prices\.now \}/);
  assert.deepEqual(f.left.map((l) => [l.from, l.why]), [['claim ADD-UP-1', '"sum" is not written in a clause yet']]);
  const step = coreToRattle('To add up with prices as list of whole number:\n  Give the sum of prices\n', { file: 'sum.thunder' });
  assert.equal(step.functions[0].written, false); assert.doesNotMatch(step.rattle ?? '', /\.len\(\)/);
  assert.match(step.functions[0].why, /sum/);
});
