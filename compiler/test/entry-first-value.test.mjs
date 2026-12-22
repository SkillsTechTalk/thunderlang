// "Set" gives a first value and "becomes" changes one. An entry of a list at a position is there already, so a
// translation prints "xs at i becomes v". An entry of a map may be new (counts[word] = … makes it), so it prints
// "Set counts at word to …", unless the translation knows the entry is there: the line above asked ("When word is
// in seen:"), or the line reads the entry before it changes it. When Thunder is not sure, it prints "Set".
// Both spellings mean the same to the compiler; this is about what a reader is told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';
import { respellCore } from '../src/core/core-printer.mjs';

const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, `${JSON.stringify(c.diagnostics)}\n${src}`); return runInProcess({ entry: c, cwd: '.' }).stdout; };
const core = (code, lang = 'python') => { const r = codeToCore(code, lang); assert.ok(r.functions.every((f) => f.exact), JSON.stringify(r.functions.filter((f) => !f.exact))); return r.core; };
const has = (text, lines) => { for (const l of lines) assert.ok(text.includes(l), `${l}\n${text}`); };
const lacks = (text, lines) => { for (const l of lines) assert.ok(!text.includes(l), `${l}\n${text}`); };

const PY = [
  'def tally(words, scores, n):',
  '    counts = {}',
  '    for word in words:',
  '        counts[word] = counts.get(word, 0) + 1',
  '    seen = {}',
  '    for word in words:',
  '        if word in seen:',
  '            seen[word] = seen[word] * 2',
  '        else:',
  '            seen[word] = 1',
  '    for i in range(n):',
  '        scores[i] = scores[i] * 2',
  '        scores[i + 1] = 0',
  '    scores[0] = 9',
  '    return counts, seen, scores',
  '',
  'print(tally(["a", "b", "a"], [1, 2, 3], 2))',
  '',
].join('\n');

test('a map entry that may be new is Set; a list position, and a map entry known to be there, becomes', () => {
  const c = core(PY);
  has(c, [
    'Set counts at word to (counts at word otherwise 0) + 1', // may be the word's first count
    'Set seen at word to 1',                                  // the Otherwise branch: it was not there
    'seen at word becomes (seen at word) * 2',                // asked on the line above, and read first
    'scores at index i becomes (scores at index i) * 2',      // a position in a list
    'scores at index (i + 1) becomes 0',
    'scores at 1 becomes 9',
  ]);
  lacks(c, ['counts at word becomes', 'seen at word becomes 1', 'Set scores at']);
  assert.equal(run(c), '[{a: 2, b: 1}, {a: 2, b: 1}, [9, 0, 0]]\n');
});

test('a defaultdict count and a setdefault are first values', () => {
  const c = core('from collections import defaultdict\n\ndef count(words):\n    counts = defaultdict(int)\n    first = {}\n    for i, word in enumerate(words):\n        counts[word] = counts[word] + 1\n        first.setdefault(word, i)\n    return counts, first\n\nprint(count(["a", "b", "a"]))\n');
  has(c, ['Set counts at word to (counts at word otherwise 0) + 1', 'Set first at word to i']);
  lacks(c, ['at word becomes']);
  assert.equal(run(c), '[{a: 2, b: 1}, {a: 0, b: 1}]\n');
});

test('a list Thunder worked out from its use says so, and its position becomes', () => {
  // table has no kind written. Thunder reads table[key] as a list position and writes that down ("assumes: table is
  // a list"); "at index" is refused for a map, so the line cannot quietly make a new map entry.
  const c = codeToCore('def put(table, key, value):\n    table[key] = value\n    return table\n', 'python').core;
  has(c, ['# assumes: table is a list', 'table at index key becomes value']);
  assert.match(compileCore('Set m to an empty map\nm at index 0 becomes 1\n', { file: 'main.thunder' }).diagnostics[0]?.message ?? '', /./);
});

test('one map entry set as a first value keeps every line with the same words Set', () => {
  // The same words, m at k, are a first value on one line, so no line with them is printed as a change.
  const c = core('def f(keys):\n    m = {}\n    for k in keys:\n        if k not in m:\n            m[k] = 0\n        m[k] = m[k] + 1\n    return m\n\nprint(f(["x", "y", "x"]))\n');
  has(c, ['Set m at k to 0']);
  lacks(c, ['m at k becomes 0']);
  assert.equal(run(c), '{x: 2, y: 1}\n');
});

test('a list from another language: its position becomes, its map entry is Set', () => {
  const ts = core('function fill(xs: number[], m: Map<string, number>, k: string): number[] {\n  xs[0] = 5;\n  m.set(k, 1);\n  return xs;\n}\n', 'typescript');
  has(ts, ['xs at 1 becomes 5']);
  lacks(ts, ['at k becomes']);
});

test('the respelling alone: what the words of the line show, and nothing more', () => {
  const r = (s) => respellCore(s);
  // "at index" counts a position (a map is refused there): it is there.
  assert.equal(r('Set xs at index i to 0\n'), 'xs at index i becomes 0\n');
  assert.equal(r('Set grid at index r at index c to 0\n'), 'grid at index r at index c becomes 0\n');
  // No kind is known from the words: Set stays, also for a second line with the same entry (k may have changed).
  assert.equal(r('Set m at k to 1\nSet m at k to 2\n'), 'Set m at k to 1\nSet m at k to 2\n');
  assert.equal(r('Set m at (k + 1) to 1\n'), 'Set m at (k + 1) to 1\n');
  // The line reads the entry first, so it was there.
  assert.equal(r('Set m at k to m at k * 2\n'), 'm at k becomes m at k * 2\n');
  assert.equal(r('Set m at k to (m at k) + 1\n'), 'm at k becomes (m at k) + 1\n');
  // A read with a value for when it is missing, or only on one side of "when", shows nothing.
  assert.equal(r('Set m at k to (m at k otherwise 0) + 1\n'), 'Set m at k to (m at k otherwise 0) + 1\n');
  assert.equal(r('Set m at k to m at k + 1 when ok otherwise 0\n'), 'Set m at k to m at k + 1 when ok otherwise 0\n');
  // Asked on the line above: there. Not in the Otherwise branch, and not two lines down.
  assert.equal(r('When k is in m:\n  Set m at k to 5\nOtherwise:\n  Set m at k to 1\n'), 'When k is in m:\n  m at k becomes 5\nOtherwise:\n  Set m at k to 1\n');
  assert.equal(r('When k is in m:\n  Remove k from m\n  Set m at k to 5\n'), 'When k is in m:\n  Remove k from m\n  Set m at k to 5\n');
  assert.equal(r('When k is not in m:\n  Set m at k to 5\n'), 'When k is not in m:\n  Set m at k to 5\n');
  // A list an entry points into the same way: the last "at" decides.
  assert.equal(r('Set m at k at index 0 to 5\n'), 'm at k at index 0 becomes 5\n');
  assert.equal(r('Set xs at index i at k to 5\n'), 'Set xs at index i at k to 5\n');
  // A field and a name are as before.
  assert.equal(r("Set node's left to nothing\nSet n to 1\nSet n to 2\n"), "node's left becomes nothing\nSet n to 1\nn becomes 2\n");
});

test('both spellings run the same', () => {
  const a = 'Set m to an empty map\nSet m at "a" to 1\nSet m at "a" to m at "a" + 1\nSet xs to [1, 2]\nSet xs at 1 to 7\nSay m\nSay xs\n';
  const b = 'Set m to an empty map\nm at "a" becomes 1\nm at "a" becomes m at "a" + 1\nSet xs to [1, 2]\nxs at 1 becomes 7\nSay m\nSay xs\n';
  assert.equal(run(a), run(b));
  assert.equal(run(a), '{a: 2}\n[7, 2]\n');
});
