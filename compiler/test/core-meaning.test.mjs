// Thunder's meaning in its own words (roadmap 3.1, docs/meaning.md): the rules that had no cross-target test yet.
// Every program here runs on Python, the Thunder engine, TypeScript, C#, Rust, Go (and Java where a JDK is
// installed), and must give the same output everywhere (runBoth).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBoth, csharpAgrees, PY } from './core-engines.mjs';

const skip = PY ? false : 'Python is not installed';

test('lists and records are shared, not copied: a change through one name is seen through every name', { skip }, () => {
  const r = runBoth(`A Account has:
  Balance is money
Set one to an Account with balance $10
Set two to one
Set two's balance to $99
say one's balance
Set xs to [1, 2]
Set ys to xs
Add 3 to xs
say ys
To bump:
  Receive items as list of number
  Add 1 to items
  Give the count of items
Set nums to [5]
say bump with nums
say nums
`);
  assert.equal(r.out, '$99.00\n[1, 2, 3]\n2\n[5, 1]');
});

test('a list a Never rule watches: a change that breaks the rule is refused, and the old list stays', { skip }, () => {
  const r = runBoth(`A Cart has:
  Items is list of number
  Never allow the count of items is more than 2
Set cart to a Cart with items [1, 2]
Add 3 to cart's items
If this fails:
  say "refused: {error}"
say cart's items
Remove 1 from cart's items
say cart's items
Set seats to [1, 2]
Never allow the count of seats is more than 2
Add 3 to seats
If this fails:
  say "refused"
say seats
`);
  assert.equal(r.out, [
    'refused: Never allow the count of items is more than 2 (the rule on line 3), but the value is [1, 2, 3].',
    '[1, 2]', '[2]', 'refused', '[1, 2]',
  ].join('\n'));
});

test('whole numbers have no limit: past 64 bits, factorials, and remainders stay exact', { skip }, () => {
  const r = runBoth(`say 2 * 9223372036854775807
say 18446744073709551615 + 1
say -9223372036854775808 - 1
Set f to 1
For each n from 1 to 25:
  Set f to f * n
say f
say 18446744073709551616 mod 7
say 18446744073709551616 / 3
`);
  assert.equal(r.out, [
    '18446744073709551614', '18446744073709551616', '-9223372036854775809', '15511210043330985984000000', '2',
    '6148914691236517205.333333333',
  ].join('\n'));
});

test('decimals keep 28 significant digits; tiny and huge decimals stay exact', { skip }, () => {
  const r = runBoth(`say 1 / 3
say 12345678901234567890.123456789 * 1000
Set d to 1
Repeat 40 times:
  Set d to d / 10
say d
say d * 10000000000000000000000000000000000000000
`);
  assert.equal(r.out, ['0.3333333333333333333333333333', '12345678901234567890123.45679', '0.0000000000000000000000000000000000000001', '1'].join('\n'));
});

test('text: length counts code points; comparing and sorting follow code points, not a language', { skip }, () => {
  const r = runBoth(`say the length of "héllo"
say the length of "👍🏽"
say "Ab" < "ab"
say "é" < "z"
say "10" < "9"
say ["b", "B", "a", "é"] sorted
`);
  assert.equal(r.out, ['5', '2', 'yes', 'no', 'yes', '[B, a, b, é]'].join('\n'));
});

test('uppercase and lowercase follow Unicode as Python and JavaScript do: ß, a final Σ, and İ', { skip }, () => {
  const r = runBoth(`say the uppercase of "straße"
say the lowercase of "ΟΔΟΣ"
say the lowercase of "ΣΑ ΟΔΟΣ. Σ"
say the lowercase of "İstanbul"
`);
  assert.equal(r.out, ['STRASSE', 'οδος', 'σα οδος. σ', 'i̇stanbul'].join('\n'));
});

test('rounding goes half away from zero, for numbers and money alike', { skip }, () => {
  const r = runBoth(`say round 2.5
say round -2.5
say round 0.5
say round $2.345 to 2 places
say round -$2.345 to 2 places
say round ($1 / 3) to 2 places
`);
  assert.equal(r.out, ['3', '-3', '1', '$2.35', '-$2.35', '$0.33'].join('\n'));
});

test('nothing cannot be ordered: comparing it with a number stops with TC502', { skip }, () => {
  const r = runBoth(`Set x to nothing
If the count of [1] is 1:
  Set y to x
say y is more than 1
`);
  assert.equal(r.out, '');
  assert.match(r.err, /line 4: A value was nothing where a value was needed\.  \[TC502\]/);
});

test('If this fails catches a failure; the statements before it have already happened', { skip }, () => {
  const r = runBoth(`Set log to []
Add "started" to log
Set y to 10 / 0
If this fails:
  say "caught: {error}"
say log
`);
  assert.equal(r.out, 'caught: You divided by zero.\n[started]');
});

csharpAgrees(test);
