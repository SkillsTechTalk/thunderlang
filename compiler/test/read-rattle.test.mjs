// Rattle (.rt): Rust-like code with contracts. The code reads as Rust does; each contract is put into words, or shown
// as its own code, and never called proved. The programs here were written for these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rattleParts, clauseWords } from '../src/rattle.mjs';
import { readCode, detectLanguage } from '../src/read.mjs';
import { thunderModel, modelText } from '../src/model.mjs';
import { thunderReview } from '../src/review.mjs';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

const BANK = `pub struct Account {
    pub balance: u64,
    pub limit: u64,
    ghost within: { balance ≤ limit },
}

// How much is still free.
#[total]
pub fn room(balance: u64, limit: u64) -> u64
    requires { balance ≤ limit }
    ensures { result ≡ limit - balance }
{
    limit - balance
}

pub fn fee(amount: u64, member: bool) -> u64
    ensures { member.now ≡ true → result ≡ 0 }
{
    prove! { 0 ≤ amount };
    if member { 0 } else if amount > 100 { 5 } else { 2 }
}
`;
const review = (from, to, src = BANK) => {
  const next = src.replace(from, to);
  assert.notEqual(next, src, 'the change was applied');
  return thunderReview([{ path: 'bank.rt', source: src }], [{ path: 'bank.rt', source: next }]).items;
};

test('lifting the contracts out leaves every line and column where it was', () => {
  const { code, clauses } = rattleParts(BANK);
  assert.equal(code.length, BANK.length);
  assert.deepEqual(code.split('\n').map((l) => l.length), BANK.split('\n').map((l) => l.length));
  assert.doesNotMatch(code, /requires|ensures|prove!|ghost|≤/);
  assert.deepEqual(clauses.map((c) => [c.kind, c.line]), [['requires', 10], ['ensures', 11], ['ensures', 17], ['prove', 19]]);
});

test('a clause is put into words only when all of it is known', () => {
  for (const [code, words] of [
    ['amount ≤ balance', 'amount is at most balance'],
    ['result ≡ true → list.new ≡ list.old', 'if the answer is yes, then list after is list before'],
    ['result ≡ specs.larger x y', 'the answer is larger(x, y)'],
    ['self.new ≡ self.old ++ [ value ]', 'this after is this before with value added at the end'],
    ['n < types.sizes-MOST', 'n is less than MOST'],
    ['result ≡ a - b', 'the answer is a minus b (never below 0)'], // (a natural number: 2 - 5 is 0)
    ['half + half < 2 ^ 8', 'half plus half is less than 2 to the power 8'],
  ]) assert.equal(clauseWords(code), words, code);
  for (const code of ['(P : Bool → Type 0) → P flag', 'a < b < c', 'n ≡ 1 ⊎ n ≡ 2 × m ≡ 3', 'let x = 1 in x ≡ 1', 'F-Made.up inner ≡ 1']) assert.equal(clauseWords(code), null, code);
});

test('Rattle is found by its name or by what only Rattle writes; Rust stays Rust', () => {
  assert.equal(detectLanguage(BANK), 'rattle');
  assert.equal(readCode(BANK, { file: 'bank.rt' }).language, 'rattle');
  assert.equal(detectLanguage('pub fn double(n: u32) -> u32 {\n    let requires = n;\n    requires * 2\n}\n'), 'rust');
  // "ensures" as an ordinary name is not a clause.
  assert.equal(rattleParts('fn f(spec: bool) -> u8 { if spec { 1 } else { 2 } }').clauses.length, 0);
});

test('each function carries its own contract, and the reading says Thunder does not check proofs', () => {
  const r = readCode(BANK, { file: 'bank.rt' });
  const of = (name) => r.items.find((i) => i.name === name).contract.map((c) => `${c.lead}: ${c.says}`);
  assert.deepEqual(of('room'), ['Promises: it never crashes, and it always finishes', 'Needs: balance is at most limit', 'Promises: the answer is limit minus balance (never below 0)']);
  assert.deepEqual(of('fee'), ['Promises: if member is yes, then the answer is 0', 'Claims on the way: amount is at least 0']);
  assert.match(r.contractNote, /does not check the proofs/);
  const model = thunderModel([{ path: 'bank.rt', source: BANK }]);
  assert.match(modelText(model, model.things[0].id), /Always true: balance is at most limit/);
});

test('review: a broken promise or a new need is a risk; a change of contract is never lost', () => {
  const [gone] = review(/    ensures \{ result ≡ limit[^\n]*\n/, '');
  assert.equal(gone.severity, 'risk'); assert.match(gone.says, /No longer promises: the answer is limit minus balance/);
  const [more] = review('requires { balance ≤ limit }', 'requires { balance < limit }');
  assert.equal(more.severity, 'risk'); assert.match(more.says, /Every caller must meet the new need/);
  assert.equal(review(/    requires [^\n]*\n/, '')[0].severity, 'meaning');
  assert.ok(review('#[total]\n', '').some((i) => i.severity === 'risk' && /never crashes/.test(i.says)));
  assert.ok(review('ghost within: { balance ≤ limit }', 'ghost within: { balance ≤ limit + 1 }').some((i) => i.severity === 'risk'));
  assert.ok(review(/^/, '#![dialect(Rust)]\n').some((i) => i.severity === 'risk' && /stops the program when it runs/.test(i.says)));
  assert.ok(review('#[total]', '#[unconfined]\n#[total]').length, 'a mark Thunder has no words for is still shown as a change');
  assert.ok(review('limit - balance\n}', 'limit + balance\n}').some((i) => i.severity !== 'form'), 'the code itself changed');
  assert.deepEqual(review('prove! { 0 ≤ amount };', '').map((i) => i.severity).filter((s) => s !== 'form'), []);
});

test('review: a contract of a function Thunder does not read is not given to its neighbor', () => {
  const src = `pub fn one() -> u8 {\n    1\n}\n\npub trait Shape {\n    fn area(&self) -> u32\n        ensures { result < 100 };\n}\n`;
  const r = readCode(src, { file: 's.rt', language: 'rattle' });
  assert.equal(r.items.find((i) => i.name === 'one').contract, undefined);
  assert.ok(review('result < 100', 'result < 200', src).length);
});

test('a Rattle file prints as Thunder, with its claims as comments and the same answers', () => {
  const r = codeToCore(BANK, 'rattle');
  assert.equal(r.language, 'rattle');
  assert.ok(r.functions.every((f) => f.exact));
  assert.match(r.core, /# What the Rattle code claims \(Thunder has not proved it here\):\n#   Promises: it never crashes/);
  assert.doesNotMatch(r.core, /\bRust\b/);
  const out = compileCore(`${r.core}\n\nsay room with 30 and 100\nsay fee with 500 and no\nsay fee with 500 and yes\n`);
  assert.ok(out.ok, JSON.stringify(out.diagnostics));
  assert.deepEqual(runInProcess({ entry: out }).stdout.trim().split('\n'), ['70', '5', '0']);
});
