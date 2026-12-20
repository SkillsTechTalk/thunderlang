// The comparison the translation check stands on (translation-check/run.mjs): two outputs are the same only when the
// text, the whole numbers and the yes/no values are the same. What one language writes differently (True and yes,
// 2.0 and 2, 'a' inside a list) still matches, and only a decimal may differ in its last digits, which is counted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same, compared, differs } from './translation-check/run.mjs';

test('text is compared letter for letter', () => {
  assert.equal(same("O'Neil\n", 'ONeil\n'), false);
  assert.equal(same("O'Neil\n", "O'Neil\n"), true);
  assert.equal(same('say "hi"\n', 'say hi\n'), false);
  assert.equal(same('it\'s\n', 'its\n'), false);
  assert.equal(same("['O\\'Neil', 'Li']\n", "[O'Neil, Li]\n"), true); // (Python writes text in a list in quotes; Thunder does not)
  assert.equal(same("[\"O'Neil\", 'Li']\n", '[ONeil, Li]\n'), false);
  assert.equal(same("{'a': 1}\n", '{a: 1}\n'), true);
  assert.equal(same("'a'\n", 'a\n'), false); // (outside a list the quotes were printed by the program itself)
  assert.equal(same('priority_delivery\n', 'prioritydelivery\n'), false);
  assert.equal(same('a  b\n', 'a b\n'), false);
});

test('whole numbers are compared exactly, however large', () => {
  assert.equal(same('1000000000\n', '1000000001\n'), false);
  assert.equal(same('id 1000000000\n', 'id 1000000001\n'), false);
  assert.equal(same('[1000000000, 7]\n', '[1000000001, 7]\n'), false);
  assert.equal(same('12345678901234567890\n', '12345678901234567891\n'), false); // (past what a float holds)
  assert.equal(same('4999\n', '5000\n'), false); // (money in cents)
  assert.equal(same('731\n', '731\n'), true);
  assert.equal(same('1000000000\n', '1000000000.0000001\n'), false); // (a whole number is never "about" a decimal)
  assert.equal(same('-0\n', '0\n'), false);
});

test('yes/no values keep their kind', () => {
  assert.equal(same('True\n', 'yes\n'), true);
  assert.equal(same('false\n', 'no\n'), true);
  assert.equal(same('[True, False]\n', '[yes, no]\n'), true);
  assert.equal(same('True\n', 'no\n'), false);
  assert.equal(same('yes\n', 'True\n'), false); // (the original printed the text "yes"; Thunder printed the text "True")
  assert.equal(same('true\n', '1\n'), false);
  assert.equal(same('1\n', 'yes\n'), false);
  assert.equal(same('0\n', 'no\n'), false);
  assert.equal(same('false\n', 'false\n'), true); // (the same text on both sides)
});

test('a number written another way is the same number; only a decimal may differ in its last digits, and that is said', () => {
  assert.deepEqual(compared('2.0\n', '2\n'), { same: true, approximate: false });
  assert.deepEqual(compared('1e3\n', '1000\n'), { same: true, approximate: false });
  assert.deepEqual(compared('0.30000000000000004\n', '0.3\n'), { same: true, approximate: true });
  assert.deepEqual(compared('7.155624999999999\n', '7.155625\n'), { same: true, approximate: true });
  assert.deepEqual(compared('12.34\n', '12.35\n'), { same: false, approximate: false });
  assert.deepEqual(compared('0.1\n', '0.2\n'), { same: false, approximate: false });
  assert.deepEqual(compared('3\n', '3.0000000001\n'), { same: false, approximate: false });
  assert.deepEqual(compared('same\n', 'same\n'), { same: true, approximate: false });
});

test('output, errors and refusals are told apart', () => {
  assert.equal(differs({ out: '1\n' }, { out: '1\n' }), null);
  assert.equal(differs({ out: '1\n' }, { out: '2\n' }), 'prints something else');
  assert.equal(differs({ out: '1\n', failed: 'ValueError' }, { out: '1\n' }), 'only the original stops');
  assert.equal(differs({ out: '1\n' }, { out: '1\n', failed: 'TC509' }), 'only Thunder stops');
  assert.equal(differs({ out: '', failed: 'ValueError' }, { out: '', failed: 'TC509' }), null);
  assert.equal(differs({ out: '1\n' }, { crash: 'Error' }), 'crash');
  assert.equal(differs({ out: '1\n' }, { refused: ['why'] }), null); // (counted as refused, never as the same: check.mjs)
  const note = {};
  assert.equal(differs({ out: '0.30000000000000004\n' }, { out: '0.3\n' }, note), null);
  assert.equal(note.approximate, true);
});
