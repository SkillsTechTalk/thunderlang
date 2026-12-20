// Python's `0 <= a <= 100` is said about a, the way a person says it, and the faithfulness gate still counts both ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountsFor, unchained } from '../src/faithful.mjs';
import { thunderModel } from '../src/model.mjs';

const asks = (cond, lang = 'py') => {
  const source = lang === 'py' ? `def f(a, b, lo, hi):\n    if ${cond}:\n        return 1\n    return 2\n` : `function f(a, b) {\n  if (${cond}) return 1;\n  return 2;\n}\n`;
  return thunderModel([{ path: `f.${lang}`, source }]).members[0].flow.nodes.map((n) => n.text).find((t) => /\?$/.test(t));
};

test('a chain is said about the value in the middle', () => {
  for (const [code, said] of [
    ['0 <= a <= 100 and 0 <= b <= 30', 'A is between 0 and 100 and b is between 0 and 30?'],
    ['0 < a < 100', 'A is more than 0 and less than 100?'],
    ['lo <= a < hi or b', 'A is at least lo and less than hi or b is set?'],
    ['not 5 <= a <= 6 and b', 'A is not between 5 and 6 and b is set?'],
  ]) assert.equal(asks(code), said);
});

test('JavaScript compares yes or no with the last number there, so it is never called "between"', () => { assert.doesNotMatch(asks('0 <= a <= 100', 'js'), /between/); });

test('the gate: words that change an end, or drop the "not", are refused', () => {
  assert.equal(accountsFor('0 <= a <= 100', 'a is between 0 and 100'), true);
  assert.equal(accountsFor('not 0 <= a <= 100', 'a is between 0 and 100'), false);
  assert.equal(accountsFor('0 <= a <= 100 and b', 'a is between 0 and 100'), false);
  assert.equal(unchained('x is at least 5 and y is less than 3'), 'x is at least 5 and y is less than 3', 'two separate comparisons are left alone');
});
