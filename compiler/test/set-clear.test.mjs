// Emptying a set (Python set.clear(), TypeScript Set.clear()) empties the very set the caller has; a set has no
// last item to take off, so each item is removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

const run = (source, lang) => {
  const r = codeToCore(source, lang), c = compileCore(r.core, { file: 'main.thunder' });
  assert.ok(c.ok, r.core);
  return runInProcess({ entry: c, cwd: '.' }).stdout.trim();
};

test('Python: a set passed in is emptied, and a name already called item is left alone', () => {
  assert.equal(run('def w(t: set[int]):\n    item = 3\n    t.clear()\n    return len(t) + item\n\ns = {1, 2}\nprint(w(s), len(s))\n', 'python'), '3 0');
});

test('TypeScript: Set.clear() empties the set the caller holds (found by the random check, seed 29)', () => {
  assert.equal(run('function work(total: Set<number>): boolean {\n  total.clear();\n  return total.size === 0;\n}\nconst s = new Set<number>([12, -2]);\nconsole.log(work(s) ? "T" : "F", s.size);\n', 'typescript'), 'T 0');
});

test('a set is emptied also when a name called last is in use (seed 29: "Remove the last" then read as that name)', () => {
  assert.equal(run('def w(t: set[int]):\n    for last in []:\n        t.discard(0)\n    t.clear()\n    return len(t)\n\ns = {12, -2}\nprint(w(s), len(s))\n', 'python'), '0 0');
  assert.equal(run('function work(total: Set<number>): boolean {\n  for (const last of []) {\n    total.delete(0);\n  }\n  total.clear();\n  return false;\n}\n\nconsole.log(work(new Set<number>([12, -2])) ? "T" : "F");\n', 'typescript'), 'F');
});

test('a list is still emptied from the end', () => {
  assert.equal(run('def w(t: list[int]):\n    t.clear()\n    return len(t)\n\nx = [1, 2, 3]\nprint(w(x), len(x))\n', 'python'), '0 0');
});
