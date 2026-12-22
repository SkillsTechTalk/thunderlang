// Sharing and copying: x equals y (the same items), x is the same list as y (the very same list), a copy of x (a new
// outer list that shares what is inside), a full copy of x (nothing shared; one row used twice stays one row in the
// copy; a record that points to itself copies as one that points to itself). Run on the Thunder engine and on every
// language Thunder writes; a language whose tools are not installed is skipped and said, never counted as passing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { codeToCore } from '../src/core/from-code.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const SPEC = "Set x to [1, 2, 3]\nSet y to [1, 2, 3]\nSet z to x\nSay x equals y\nSay x is the same list as y\nSay x is the same list as z\n\nSet value to nothing\nSay value is nothing\n\nSet grid to [[0, 0], [0, 0]]\nSet shallow to a copy of grid\nSet deep to a full copy of grid\nSet grid at 1 at 1 to 7\nSay \"{shallow at 1 at 1} {deep at 1 at 1}\"\n";
const FIXTURE = "A Box has:\n  items is a list of whole number\n  label is text\n\nA Node has:\n  value is whole number\n  next is optional Node\n\nTo make grid with n:\n  Say \"made\"\n  Give [[n, n], [n, n]]\n\nSet grid to [[0, 0], [0, 0]]\nSet shallow to a copy of grid\nSet deep to a full copy of grid\nSet grid at 1 to [9, 9]\nSay \"{shallow at 1 at 1} {deep at 1 at 1}\"\n\nSet row to [0, 0]\nSet linked to [row, row]\nSet copied to a full copy of linked\nSet copied at 1 at 1 to 5\nSay \"{copied at 2 at 1} {linked at 1 at 1} {linked at 2 at 1}\"\nSay copied at 1 is the same list as copied at 2\nSay copied at 1 is the same list as row\nSay copied at 1 is not the same list as row\n\nSet looped to a Node with value 1\nSet looped's next to looped\nSet again to a full copy of looped\nSet again's value to 2\nSay again's next is the same one as again\nSay again's next is the same one as looped\nSay \"{looped's value} {again's value} {again's next's value}\"\n\nSet fresh to a full copy of (make grid with 3)\nSay fresh\n\nSet counts to {\"a\": [1], \"b\": [2]}\nSet c1 to a copy of counts\nSet c2 to a full copy of counts\nAdd 7 to counts at \"a\"\nSet counts at \"b\" to [0]\nSay \"{c1} {c2}\"\n\nSet seen to a set of [1, 2]\nSet s2 to a copy of seen\nAdd 3 to seen\nSay \"{the count of s2} {the count of seen}\"\n\nSet box to a Box with items [1, 2] and label \"x\"\nSet b1 to a copy of box\nSet b2 to a full copy of box\nAdd 3 to box's items\nSet box's label to \"y\"\nSay b1's items\nSay b1's label\nSay b2's items\nSay b2's label\n\nSet empty to a full copy of []\nSay empty\nSet copy to 4\nSet full to copy + 1\nSay \"{copy} {full}\"\nSay a copy of 5\nSay [] equals a copy of []\nSay [] is the same list as a copy of []\n";
const FIXTURE_OUT = "0 0\n5 0 0\nyes\nno\nyes\nyes\nno\n1 2 2\nmade\n[[3, 3], [3, 3]]\n{a: [1, 7], b: [2]} {a: [1], b: [2]}\n2 3\n[1, 2, 3]\nx\n[1, 2]\nx\n[]\n4 5\n5\nyes\nno\n";
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;

const engine = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
function onTarget(t, target, src) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-copies-'));
  try {
    writeFileSync(join(dir, 'main.thunder'), src);
    const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
    if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) { t.skip(`${target} is not installed here`); return null; }
    return r;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the specification program prints yes, no, yes, yes, 7 0 on the Thunder engine', () => {
  assert.equal(engine(SPEC).stdout, 'yes\nno\nyes\nyes\n7 0\n');
});
test('replacing a row, one row used twice, a record that points to itself, maps, sets, records: on the engine', () => {
  assert.equal(engine(FIXTURE).stdout, FIXTURE_OUT);
});
for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same two programs, the same output, in ${target}`, { timeout: 600000 }, (t) => {
    const spec = onTarget(t, target, SPEC);
    if (!spec) return;
    assert.equal(spec.stdout, 'yes\nno\nyes\nyes\n7 0\n', spec.stderr);
    const fixture = onTarget(t, target, FIXTURE);
    assert.equal(fixture.stdout, FIXTURE_OUT, fixture.stderr);
  });
}

test('"is the same list as" asks about two lists: anything else is refused at its line, with the reason', () => {
  const c = compileCore('Set x to [1]\nSay 5 is the same list as x\n', { file: 'main.thunder' });
  assert.equal(c.ok, false);
  const d = c.diagnostics.find((x) => x.line === 2);
  assert.ok(d, JSON.stringify(c.diagnostics));
  assert.match(d.message, /"is the same list as" asks about two lists/);
});

test('a copy and a full copy keep the kind they copy (a list of lists stays one)', () => {
  const c = compileCore('Set grid to [[1]]\nSet g to a full copy of grid\nAdd 2 to g at 1\nSay (g at 1) + [3]\n', { file: 'main.thunder' });
  assert.ok(c.ok, JSON.stringify(c.diagnostics));
});

test('Python copies read as the copies they are, and run as Python does', () => {
  const r = codeToCore("import copy\nfrom copy import deepcopy\n\ndef f(grid: list[list[int]], xs: list[int], m: dict[str, list[int]], st: set[int]):\n    a = list(xs)\n    b = xs[:]\n    c = xs.copy()\n    d = copy.copy(grid)\n    e = copy.deepcopy(grid)\n    e2 = deepcopy(grid)\n    g = [row[:] for row in grid]\n    h = dict(m)\n    k = m.copy()\n    s = copy.deepcopy(m)\n    t = st.copy()\n    grid[0][0] = 7\n    m[\"a\"].append(9)\n    xs.append(5)\n    st.add(4)\n    print(xs is a, grid == e, d is grid, d[0] is grid[0], e is not grid)\n    print(a, b, c, d[0][0], e[0][0], e2[0][0], g[0][0])\n    print(h[\"a\"], k[\"a\"], s[\"a\"], len(t))\n\nf([[0, 0], [0, 0]], [1, 2], {\"a\": [1]}, {1})\n", 'python');
  for (const line of ['Set a to a copy of xs', 'Set b to a copy of xs', 'Set d to a copy of grid', 'Set e to a full copy of grid', 'Set e2 to a full copy of grid', 'Set h to a copy of m', 'Set s to a full copy of m', 'Set t to a copy of st']) assert.ok(r.core.includes(`  ${line}\n`), `${line}\n${r.core}`);
  assert.match(r.core, /xs is the same list as a\b/);
  // Nothing is assumed about the copies. What is said is only how the prints write yes/no (Python: True, False).
  assert.deepEqual(r.core.split('\n').filter((l) => /# assumes/.test(l)).map((l) => l.trim()), ['# assumes: yes and no are printed where Python prints True and False; a value here is text or a whole number where it is printed']);
  // (python3 prints: False False False True True / [1, 2] [1, 2] [1, 2] 7 0 0 0 / [1, 9] [1, 9] [1] 1)
  assert.equal(engine(r.core).stdout, 'no no no yes yes\n[1, 2] [1, 2] [1, 2] 7 0 0 0\n[1, 9] [1, 9] [1] 1\n');
});
