// The fixed programs of the translation check (translation-check/corpus.mjs), and the check itself. Each program is
// run in Python and as its Core; value, printing, stops and changes are compared apart, and not valid, refused,
// qualified, same and different are counted apart. Then the check is given Core that is wrong on purpose, written
// by hand: it has to find each one, in the right place, or a passing corpus would say nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEED, corpus, checkCorpus, differences } from './translation-check/corpus.mjs';
import { verifyRoundTrip } from '../src/core/round-trip.mjs';
import { findPython } from '../src/core/project.mjs';

const skip = findPython().error ? 'Python 3.10+ is not installed' : false;

test('the corpus is the same every time it is made from its seed', () => {
  assert.deepEqual(corpus(SEED), corpus(SEED));
  assert.notDeepEqual(corpus(SEED).filter((p) => p.family === 'amounts'), corpus(SEED + 1).filter((p) => p.family === 'amounts'));
  for (const family of ['positions', 'precedence', 'kinds', 'lookups', 'amounts', 'changes', 'stops', 'not valid']) assert.ok(corpus().some((p) => p.family === family), family);
});

test('every program of the corpus does what it is there to do, and each outcome is counted apart', { skip, timeout: 600000 }, () => {
  const r = checkCorpus();
  assert.deepEqual(r.unexpected, []);
  // A refusal or a program that is not valid is never counted as the same; a difference only where one is named.
  assert.deepEqual(r.count, { programs: 78, 'not valid': 1, refused: 4, same: 71, different: 2, qualified: 13, outside: 2 });
  assert.equal(r.count['not valid'] + r.count.refused + r.count.same + r.count.different, r.count.programs);
  // What is taken for granted is said per program, and is about that program: none of the amounts needs any.
  assert.equal(r.done.filter((d) => d.family === 'amounts' && d.is === 'same' && !d.qualified).length, 20);
  for (const d of r.done.filter((x) => x.is === 'refused')) assert.ok(d.why.every((w) => /^line \d+: \S/.test(w)), JSON.stringify(d.why));
});

/** What the check finds between a Python function and Core written by hand, per input. */
function found(python, core, inputs, name = 'f') {
  const r = verifyRoundTrip({ python, core, name, inputs }); assert.equal(r.ran, true, r.error);
  return Object.fromEntries(r.cases.map((c) => [c.input, differences(c).join(',')]));
}
test('the check finds Core that is wrong on purpose, and says what differs', { skip }, () => {
  // a start that was dropped
  assert.deepEqual(found('def f(xs, v, start):\n    return v in xs[start:]\n', 'To f with xs, v and start:\n  Give v is in xs\n', ['[42, 7], 42, 0', '[42, 7], 42, 1', '[7, 42], 42, 1']), { '[42, 7], 42, 0': '', '[42, 7], 42, 1': 'value', '[7, 42], 42, 1': '' });
  // what is worked out first
  assert.deepEqual(found('def f(x, y, z):\n    return x + y * z\n', 'To f with x, y and z:\n  Give (x + y) * z\n', ['2, 3, 4', '0, 0, 5', '2, 3, 1']), { '2, 3, 4': 'value', '0, 0, 5': '', '2, 3, 1': '' });
  assert.deepEqual(found('def f(status):\n    return not (status == "cancelled")\n', 'To f with status:\n  Give status is "cancelled"\n', ['"active"', '"cancelled"']), { '"active"': 'value', '"cancelled"': 'value' });
  // the kind of what is given back: no is not the text "false", and 0 is not the text "0"
  assert.deepEqual(found('def f(days):\n    return days > 10\n', 'To f with days:\n  Give "yes" when days is more than 10 otherwise "no"\n', ['11', '3']), { 11: 'value', 3: 'value' });
  assert.deepEqual(found('def f(days):\n    return "false" if days > 10 else "true"\n', 'To f with days:\n  Give days is at most 10\n', ['11']), { 11: 'value' });
  assert.deepEqual(found('def f(n):\n    return n - n\n', 'To f with n:\n  Give "0"\n', ['4']), { 4: 'value' });
  // what a missing key gives
  assert.deepEqual(found('def f(m, k):\n    return m.get(k, 0)\n', 'To f with m and k:\n  Give (m at k otherwise nothing)\n', ['{"a": 1}, "a"', '{"a": 1}, "zz"']), { '{"a": 1}, "a"': '', '{"a": 1}, "zz"': 'value' });
  // one cent on each side of a limit: only the limit itself differs
  assert.deepEqual(found('def f(total):\n    return 0 if total >= 5000 else 499\n', 'To f with total:\n  Give 0 when total is more than 5000 otherwise 499\n', ['4999', '5000', '5001']), { 4999: '', 5000: 'value', 5001: '' });
  // text and whole numbers: one letter or one unit is a difference
  assert.deepEqual(found('def f(n):\n    return "O\'Neil"\n', 'To f with n:\n  Give "ONeil"\n', ['1']), { 1: 'value' });
  assert.deepEqual(found('def f(n):\n    return 1000000000 + n\n', 'To f with n:\n  Give 1000000001 + n\n', ['0']), { 0: 'value' });
  // printing, apart from the value
  assert.deepEqual(found('def f(n):\n    print("paid")\n    return n\n', 'To f with n:\n  say "Paid"\n  Give n\n', ['1']), { 1: 'printed' });
  // a stop in one only
  assert.deepEqual(found('def f(x, y):\n    return x // y\n', 'To f with x and y:\n  Give 0 when y is 0 otherwise x / y rounded down\n', ['7, 2', '7, 0']), { '7, 2': '', '7, 0': 'stops' });
});
test('the check finds a list that was left unchanged, apart from the value given back', { skip }, () => {
  const python = 'def f(xs, v):\n    xs.append(v)\n    return len(xs)\n\ndef f_after(xs, v):\n    f(xs, v)\n    return xs\n';
  const core = 'To f with xs and v:\n  Give (the count of xs) + 1\n\nTo f after with xs and v:\n  f with xs and v\n  Give xs\n';
  assert.deepEqual(found(python, core, ['[3], 9']), { '[3], 9': '' }); // (the value alone agrees)
  const r = verifyRoundTrip({ python, core, name: 'f_after', coreFunction: 'f after', inputs: ['[3], 9'] }); assert.equal(r.ran, true, r.error);
  assert.deepEqual(differences({ python: { value: 2, printed: '', error: null }, core: { value: 2, printed: '', error: null } }, r.cases[0]), ['changes']);
});
