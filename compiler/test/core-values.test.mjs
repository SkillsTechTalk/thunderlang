// What a value is and how it shows (docs/meaning.md sections 1, 4, and 5): text read as a number, the names a record
// shows, a function that ends without Give, yes/no next to numbers, and the 28-digit limit. Every program here runs
// on Python, the Thunder engine, TypeScript, C#, Rust, Go (and Java where a JDK is installed), and must give the same
// output, the same error, and the same exit status everywhere (runBoth).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBoth, csharpAgrees, PY } from './core-engines.mjs';
import { compileCore } from '../src/core/index.mjs';
import { typedNumber } from '../src/core/screen-values.mjs';
import { parseMoney } from '../src/money.mjs';

const skip = PY ? false : 'Python is not installed';
const HINT = ' Write a comma only between groups of three digits (1,234), and a point before the decimals (12.5).';

test('text with commas is read as a number only when the commas group three digits; any other comma stops with TC509 and says what to write', { skip }, () => {
  // [the text, as number, as whole number, as money]; null: refused.
  const READ = [
    ['1,234', '1234', '1234', '$1,234.00'], ['12,345,678.90', '12345678.9', '12345678.9 is not a whole number.', '$12,345,678.90'],
    ['-1,234.5', '-1234.5', '-1234.5 is not a whole number.', '-$1,234.50'], [' 2,000 ', '2000', '2000', '$2,000.00'],
    ['1_000', '1000', '1000', '$1,000.00'], ['+7', '7', '7', '$7.00'], ['12.50', '12.5', '12.5 is not a whole number.', '$12.50'],
    ['1,23', null], ['12,5', null], ['1.234,5', null], ['1,,234', null], [',5', null], ['1,234,5', null], ['0,123', null], ['1234,567', null], ['1,234.', null],
    ['1 000', null], ['1e3', null],
  ];
  const MONEY = [['$1,234.50', '$1,234.50'], ['-$1,234.50', '-$1,234.50'], ['$12,5', null], ['$1.234,50', null], ['$0,50', null]];
  const list = (rows) => `[${rows.map(([t]) => JSON.stringify(t)).join(', ')}]`;
  const r = runBoth(`To read with words and kind:
  When kind is "money":
    Give words as money
  When kind is "whole":
    Give words as whole number
  Give words as number
For each words in ${list(READ)}:
  For each kind in ["number", "whole", "money"]:
    say "{words} as {kind}: {read with words and kind}"
    If this fails:
      say "{words} as {kind}! {error}"
For each words in ${list(MONEY)}:
  say "{words}: {words as money}"
  If this fails:
    say "{words}! {error}"
say "3,14" as whole number
`);
  const refused = (t, what) => `the text "${t}" is not ${what}.${t.includes(',') ? HINT : ''}`;
  const want = [];
  for (const [t, number, whole, money] of READ) {
    for (const [kind, got] of [['number', number], ['whole', whole], ['money', money]]) {
      if (number === null) want.push(`${t} as ${kind}! ${refused(t, kind === 'money' ? 'an amount of money' : 'a number')}`);
      else want.push(/ is not /.test(got) ? `${t} as ${kind}! ${got}` : `${t} as ${kind}: ${got}`);
    }
  }
  for (const [t, money] of MONEY) want.push(money === null ? `${t}! ${refused(t, 'an amount of money')}` : `${t}: ${money}`);
  assert.deepEqual(r.out.split('\n'), want);
  assert.equal(r.status, 1);
  assert.match(r.err, /line 16: the text "3,14" is not a number\. Write a comma only between groups of three digits \(1,234\), and a point before the decimals \(12\.5\)\. {2}\[TC509\]/);
});

test('a number typed into a box, and an amount written with $, follow the same comma rule', () => {
  assert.equal(typedNumber('1,234', 'whole'), 1234n);
  assert.equal(String(typedNumber('12,345.5', 'number')), '12345.5');
  for (const [text, kind] of [['1,23', 'whole'], ['12,5', 'number'], ['1.234,5', 'number'], ['1,,234', 'whole']]) {
    assert.throws(() => typedNumber(text, kind), (e) => e.code === 'TC509' && e.message.endsWith(HINT), text);
  }
  assert.equal(parseMoney('$1,234.50', { allowDollar: true }), 123450n);
  assert.equal(parseMoney('-$12,345', { allowDollar: true }), -1234500n);
  for (const text of ['$1,23', '$12,5', '$1.234,5', '$0,500', '$1,,000']) assert.throws(() => parseMoney(text, { allowDollar: true }), /is not an amount/, text);
});

test('a record and its fields are shown under the names they were written with, also names a target language keeps for itself', { skip }, () => {
  const r = runBoth(`A Ticket has:
  Type is text
  Class is text
  Id is whole number
A Decimal has:
  Name is text
A line item has:
  Unit price is money
  Int is whole number
  Match is text
  Object is text
Set t to a Ticket with type "bug" and class "urgent" and id 7
say t
say "{t}"
say [t]
say a Decimal with name "x"
say a line item with unit price $2 and int 3 and match "m" and object "o"
`);
  assert.equal(r.out, ['Ticket(type: bug, class: urgent, id: 7)', 'Ticket(type: bug, class: urgent, id: 7)', '[Ticket(type: bug, class: urgent, id: 7)]',
    'Decimal(name: x)', 'LineItem(unit price: $2.00, int: 3, match: m, object: o)'].join('\n'));
});

test('a function that ends without Give shows as nothing in say, in text, in a list, and in Stop with, whatever kind its other ways give', { skip }, () => {
  const r = runBoth(`To label with x:
  When x is more than 10:
    Give "big"
To size with x:
  When x is more than 10:
    Give 5
To greet with name as text:
  say "Hi {name}"
  say name
Set r to label with 3
say r
say "{r}"
say r is nothing
say [r]
say r as text
Set n to size with 3
say n
say "n is {n}"
say "{label with 30}, {size with 30}"
greet with r
Set who to "Ada"
Set total to 2 + 3
say "Hi {who}, {total} items"
Set who to r
say who
Stop with r
`);
  assert.equal(r.out, ['nothing', 'nothing', 'yes', '[nothing]', 'nothing', 'nothing', 'n is nothing', 'big, 5', 'Hi nothing', 'nothing', 'Hi Ada, 5 items', 'nothing'].join('\n'));
  assert.equal(r.status, 1);
  assert.match(r.err, /line 26: nothing {2}\[TC507\]/);
});

test('yes/no is never the number 1 or 0: not with "is", in a list, as a position or a count, when removing, or as a key of a map or a set', { skip }, () => {
  const r = runBoth(`To same with x and y:
  Give x is y
To differ with x and y:
  Give x is not y
To pick with m and k:
  Give m at k otherwise "missing"
To mixed with first and second:
  Give [first, second, 0, 1.0]
To put with s and x:
  Add x to s
To drop with s and x:
  Remove x from s
To holds with s and x:
  Give x is in s
To nought with x:
  Give x is zero
say true is in [1, 2]
say 1 is in [true, false]
say holds with [0, 1] and false
say holds with [false, true] and true
say the position of true in [0, 1]
If this fails:
  say "! {error}"
Set seen to an empty map
Set seen at 1 to "one"
say seen at true otherwise "missing"
say pick with seen and true
say pick with seen and 1.0
say true is in seen
say holds with seen and true
say holds with seen and 1
Set seen at true to "yes"
If this fails:
  say "! {error}"
say seen
Set flags to an empty map
Set flags at true to "on"
Set flags at false to "off"
say flags at true
say pick with flags and 1
say pick with flags and 0
say pick with flags and false
Set flags at 0 to "zero"
If this fails:
  say "! {error}"
say flags
say same with 1 and 1.0
say same with 1 and true
say same with false and 0
say differ with false and 0
say same with true and true
say same with [true] and [1]
say same with [1, 2] and [1.0, 2]
say same with nothing and false
say same with $1 and true
say same with seen and flags
say nought with false
say nought with 0.0
Set xs to mixed with 1 and true
say xs
say the count of 1 in xs
say the count of true in xs
say the position of 0 in mixed with false and 5
say the position of false in mixed with 5 and false
drop with xs and true
say xs
drop with xs and false
If this fails:
  say "! {error}"
Set s to an empty set
put with s and 1
put with s and 1.0
say true is in s
say holds with s and true
put with s and true
If this fails:
  say "! {error}"
say s
drop with s and true
If this fails:
  say "! {error}"
say the count of s
Set keys to an empty set
put with keys and mixed with true and 2
say holds with keys and mixed with 1 and 2
say holds with keys and mixed with true and 2
`);
  assert.equal(r.out, ['no', 'no', 'no', 'yes', '! yes is not in the list, so it has no position.',
    'missing', 'missing', 'one', 'no', 'no', 'yes',
    "! This map already has the key 1, so yes can't be a key in it too. Keep yes/no and numbers in separate maps.", '{1: one}',
    'on', 'missing', 'missing', 'off',
    "! This map already has the key no, so 0 can't be a key in it too. Keep yes/no and numbers in separate maps.", '{yes: on, no: off}',
    'yes', 'no', 'no', 'yes', 'yes', 'no', 'yes', 'no', 'no', 'no', 'no', 'yes',
    '[1, yes, 0, 1]', '2', '1', '3', '2', '[1, 0, 1]', "! no is not in the list, so it can't be removed.",
    'no', 'no', "! This set already holds 1, so yes can't be in it too. Keep yes/no and numbers in separate sets.", '{1}',
    "! yes is not in the set, so it can't be removed.", '1', 'no', 'yes'].join('\n'));
  assert.equal(r.err, '');
});

test('yes/no and numbers: the tests of a program agree everywhere too', { skip }, () => {
  const r = runBoth(`To same with x and y:
  Give x is y
To mixed with first and second:
  Give [first, second, 0]

Test "yes is not one":
  Expect same with true and 1 to be false
  Expect same with 1 and 1.0 to be true
  Expect mixed with true and 2 to contain true
  Expect (the count of 0 in mixed with false and 5) to be 1
Test "one is not yes":
  Expect mixed with 1 and 2 to contain true
`, { tests: true });
  assert.match(r.out, /2 tests: 1 passed, 1 failed/);
  assert.match(r.out, /FAIL {2}one is not yes .*\n.*Expect mixed with 1 and 2 to contain true, but it was \[1, 2, 0\]\./);
  assert.doesNotMatch(r.out, /FAIL {2}yes is not one/);
});

test('past 28 digits a result is rounded, as docs/meaning.md says, and whole numbers stay exact among themselves', { skip }, () => {
  const r = runBoth(`say 99999999999999999999999999999 * 2 + 1
say 99999999999999999999999999999 / 7 without the remainder
say 99999999999999999999999999999 mod 7
say 99999999999999999999999999999 / 1
say 0.5 + 10000000000000000000000000000
say 1 / 3 * 3
say $1 / 3 * 3
say 1 / 3 + 1 / 3 + 1 / 3 is 1
say round (1 / 3 * 3) to 10 places is 1
`);
  assert.equal(r.out, ['199999999999999999999999999999', '14285714285714285714285714285', '4', '100000000000000000000000000000', '10000000000000000000000000000',
    '0.9999999999999999999999999999', '$0.9999999999999999999999999999', 'no', 'yes'].join('\n'));
});

test('Python folds signed number literals in nothing checks but still evaluates calculations', () => {
  const result = compileCore('Say (-1) is nothing\nSay -(2) is not nothing\nSay -(1 / 0) is nothing\n', { file: 'main.thunder' });
  assert.deepEqual(result.diagnostics, []);
  assert.doesNotMatch(result.python, /-\d+ is (?:not )?None/);
  assert.match(result.python, /-divide\(1, 0\) is None/);
});

test('"is nothing" next to a number or text written out: the same answers, and nothing on the error stream (no SyntaxWarning from Python)', { skip }, () => {
  const r = runBoth(`say 1 is nothing
say "a" is nothing
say nothing is nothing
say 1 is not nothing
say (2) is nothing
say 1.5 is nothing
say -1 is nothing
say $2 is nothing
say [1] is nothing
say true is nothing
say "a{1}" is not nothing
When 3 is not nothing:
  say "three"
`);
  assert.equal(r.out, ['no', 'no', 'yes', 'yes', 'no', 'no', 'no', 'no', 'no', 'no', 'yes', 'three'].join('\n'));
  assert.equal(r.err, '');
});

test('a name with a word of Thunder in it is refused with the same words after Set, Keep, in a record, and on a To line', () => {
  const problems = (source) => compileCore(source, { file: 'main.thunder' }).diagnostics.map((d) => [d.line, d.code, d.message, d.hint]);
  const refused = (line, word) => [line, 'TC202', `A name can't contain the word "${word}", because it belongs to Thunder.`, `Try a name without "${word}".`];
  assert.deepEqual(problems('Set in stock to 3\nSet number of items to 3\nSet total with tax to 5\nSet is active to true\nSet first of all to 1\n'),
    [refused(1, 'in'), refused(2, 'of'), refused(3, 'with'), refused(4, 'is'), refused(5, 'of')]);
  assert.deepEqual(problems('Keep in stock at 3\nA Product has:\n  In stock is whole number\n  Is active is yes/no\nTo check in stock:\n  Give 1\n'),
    [refused(1, 'in'), refused(3, 'In'), refused(4, 'Is'), refused(5, 'in')]);
  // What can be set still is, and what is not a name keeps its own message.
  assert.deepEqual(problems('Set counts to an empty map\nSet counts at "tea" to 1\nSet the total to 2\nSet xs to [1]\nSet xs at 1 to 2\n'), []);
  assert.deepEqual(problems('Set 5 to 3\n').map((d) => d[1]), ['TC305']);
});

csharpAgrees(test);
