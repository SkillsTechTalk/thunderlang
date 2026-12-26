// Python's xs.count(x) and xs.index(x) read as Thunder Core when the reader cannot tell what xs is (a parameter with
// no type hint, the everyday case). They mean the same on a list, a tuple, and a text, so the reading says that as an
// assumption. Each program here was written fresh for this test, not used to build the reading. Each runs next to its
// original Python on normal, boundary, and failure inputs, compiled to Python and on the Thunder engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { pythonToCore } from '../src/core/from-python.mjs';
import { verifyRoundTrip } from '../src/core/round-trip.mjs';
import { findPython } from '../src/core/project.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const PY = findPython();
const skip = PY.error ? `Python 3.10+ not found: ${PY.error}` : false;

// The arguments of one input, split at the commas between them (not those inside a list or a text).
const args = (input) => { const out = [''], depth = []; for (const ch of input) { if (ch === '"' ) { if (depth.at(-1) === '"') depth.pop(); else depth.push('"'); } else if (depth.at(-1) !== '"' && ch === '[') depth.push('['); else if (depth.at(-1) === '[' && ch === ']') depth.pop(); if (ch === ',' && !depth.length) out.push(''); else out[out.length - 1] += ch; } return out.map((a) => a.trim()); };

// name, Python, inputs (normal, boundary, failure), the Core it reads as.
const FRESH = [
  ['votes_for', 'def votes_for(ballots, name):\n    return ballots.count(name)\n',
    ['["ann", "bo", "ann"], "ann"', '[], "ann"', '["bo"], "ann"', '["ann"], "ann"'],
    'To votes_for with ballots and name:\n  Give count of name in ballots\n'],
  ['seat', 'def seat(row, guest):\n    return row.index(guest) + 1\n',
    ['["kim", "lee", "max"], "max"', '["kim"], "kim"', '["kim", "lee"], "zoe"', '[], "zoe"'],
    'To seat with row and guest:\n  Give (the position of guest in row) - 1 + 1\n'],
  ['letter_gap', 'def letter_gap(word, ch):\n    return word.index(ch)\n',
    ['"banana", "n"', '"banana", "b"', '"abc", ""', '"abc", "z"', '"", "a"'],
    'To letter gap with word and ch:\n  Give (the position of ch in word) - 1\n'],
  ['pairs_in', 'def pairs_in(text, pair):\n    return text.count(pair)\n',
    ['"aaaa", "aa"', '"abc", ""', '"", ""', '"abc", "zz"'],
    'To pairs_in with text and pair:\n  Give count of pair in text\n'],
  ['after', 'def after(stops, here):\n    i = stops.index(here)\n    return stops[i + 1:]\n',
    ['["a", "b", "c"], "a"', '["a", "b", "c"], "c"', '["a", "b"], "x"'],
    null],
  ['weekday', 'def weekday(day):\n    days = ("mon", "tue", "wed")\n    return days.index(day)\n',
    ['"mon"', '"wed"', '"sun"', '""'],
    null],
  ['repeats', 'def repeats(nums):\n    out = []\n    for n in nums:\n        if nums.count(n) > 1 and n not in out:\n            out.append(n)\n    return out\n',
    ['[3, 1, 3, 2, 1]', '[]', '[7]', '[1.0, 1, 2]'],
    null],
];

for (const [name, python, inputs, expected] of FRESH) {
  test(`${name}: reads as Core with an assumption about what it is given, and runs the same as the Python`, { skip }, () => {
    const r = pythonToCore(python), f = r.functions.find((x) => x.name === name);
    assert.equal(f.exact, true, r.core);
    if (expected) assert.equal(r.core, expected);
    // A parameter with nothing else said about it: what it is, is assumed and said. (A tuple written in the function, or
    // a list it is sliced or looped like, is known.)
    if (expected) assert.match(f.assumptions.map((a) => a.says).join(' | '), /is a list, a tuple, or a text \(\.(count|index)\(\) of anything else means something else\)/);
    // Compiled to Python, next to the original: the same value, or the same failure.
    const v = verifyRoundTrip({ python, core: r.core, name, inputs });
    assert.equal(v.ran, true, v.error);
    for (const c of v.cases) {
      const fails = c.python.error != null;
      assert.equal(c.core.error != null, fails, `${name}(${c.input}): Python ${JSON.stringify(c.python)} Core ${JSON.stringify(c.core)}`);
      if (!fails) assert.equal(c.same, true, `${name}(${c.input}): ${c.why}`);
    }
    assert.ok(v.cases.some((c) => c.python.error == null), 'a normal input');
    // On the Thunder engine: the same printed answers, and a stop where Python raises.
    const dir = mkdtempSync(join(tmpdir(), 'thunder-count-index-'));
    try {
      for (const input of inputs) {
        writeFileSync(join(dir, 'main.thunder'), `${r.core.trim()}\n\nsay ${f.coreName} with ${args(input).join(' and ')}\n`);
        const t = spawnSync(process.execPath, [CLI, 'run', '--core', '--engine', 'thunder', 'main.thunder'], { cwd: dir, encoding: 'utf8' });
        // (Python writes the number 1.0 as "1.0" and Core as "1": the same number, so it is printed one way here.)
        const p = spawnSync(PY.cmd, ['-I', '-c', `${python}\nr = ${name}(${input})\ns = lambda x: str(int(x)) if isinstance(x, float) and x.is_integer() else str(x)\nprint("[" + ", ".join(s(x) for x in r) + "]" if isinstance(r, list) else s(r))`], { encoding: 'utf8' });
        assert.equal(t.status === 0, p.status === 0, `${name}(${input}) on the engine: ${t.stdout}${t.stderr} / Python: ${p.stdout}${p.stderr}`);
        if (p.status === 0) assert.equal(t.stdout, p.stdout, `${name}(${input}) on the engine`);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}

test('what count() and index() cannot say the same way stays marked "not translated"', () => {
  const marked = (src, why) => {
    const r = pythonToCore(src), f = r.functions[0];
    assert.equal(f.exact, false, r.core);
    assert.match(f.notTranslated.map((n) => n.why).join(' | '), why);
    assert.match(r.core, /Stop with "Line \d of the Python was not translated/);
  };
  // A place to start or stop: Core's count and position have none.
  marked('def f(xs, x):\n    return xs.index(x, 2)\n', /calls xs\.index, which Core does not know/);
  marked('def f(xs, x):\n    return xs.index(x, 0, 3)\n', /calls xs\.index, which Core does not know/);
  marked('def f(xs: list, x):\n    return xs.index(x, 2)\n', /calls xs\.index, which Core does not know/);
  marked('def f(s: str):\n    return s.count("a", 2)\n', /\.count\(\) with a second value/);
  marked('def f(xs, x):\n    return xs.count(x, 1)\n', /calls xs\.count, which Core does not know/);
  marked('def f(t):\n    t = (1, 2)\n    return t.count(1, 2)\n', /./);
  // A map has no count() or index() in Python: never read as a list's.
  marked('def f(d: dict):\n    return d.count(3)\n', /calls d\.count, which Core does not know/);
});

test('a value whose kind is known needs no assumption (a list, a tuple, a text)', () => {
  for (const src of ['def f(xs: list):\n    return xs.count(1)\n', 'def f():\n    t = (1, 2, 1)\n    return t.index(2)\n', 'def f(s: str):\n    return s.lower().count("a")\n']) {
    const f = pythonToCore(src).functions[0];
    assert.equal(f.exact, true, src);
    assert.doesNotMatch(f.assumptions.map((a) => a.says).join(' | '), /is a list, a tuple, or a text/, src);
  }
});
