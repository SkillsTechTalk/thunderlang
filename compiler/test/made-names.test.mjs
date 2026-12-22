// A name Thunder makes for the items of a list it builds in one value ("item for each item in xs where …") lives only
// inside that value. So two such values in one function both say item, never item2. It still stays clear of the
// author's own names. No grammar changed: a name inside a built list hid an outer one before, in every language.
// Every language Thunder writes gives the same output; one whose tools are not installed is skipped and said.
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
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0]?.message ?? null;
const core = (py) => { const r = codeToCore(py, 'python'); assert.ok(r.functions.every((f) => f.exact), JSON.stringify(r.functions.filter((f) => !f.exact))); return r.core; };

// (Two sets compared: bisect, the first example here, now reads as "count below x in sorted xs" and makes up no name.)
const SETS = 'def shared(xs, ys, zs):\n    a = set(xs)\n    b = set(ys)\n    c = set(zs)\n    return len(a & b) + len(a - c)\n\ndef mine(xs, item):\n    a = set(xs)\n    b = {item}\n    return len(a - b)\n\nprint(shared([1, 3, 5, 7], [3, 5, 9], [1]))\nprint(mine([1, 3, 5], 3))\n';
const SETS_WANT = '5\n2\n';
const INNER = 'To f with xs:\n  Set item to 5\n  Set zs to ((item, count of (item for each item in xs where item is above 1)) for each item in xs) as list\n  Say item\n  Give zs\n\nSay f with [1, 2, 3]\n';
const INNER_WANT = '5\n[[1, 2], [2, 2], [3, 2]]\n';

test('two lists built in one function both say item; an author\'s item is left alone', () => {
  const c = core(SETS);
  assert.doesNotMatch(c.split('To mine')[0], /item2/);
  assert.equal((c.split('To mine')[0].match(/for each item in a\b/g) ?? []).length, 2);
  assert.match(c.split('To mine')[1], /item2 for each item2 in a where item2 is not in b\b/);
  assert.equal(run(c).stdout, SETS_WANT);
  // The name lives inside its own list, also when one is inside another and a value outside has the name too.
  assert.equal(run(INNER).stdout, INNER_WANT);
});

// ── every language ──

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 900000 }, (t) => {
    const cases = [[core(SETS), SETS_WANT], [INNER, INNER_WANT]];
    for (const [src, want] of cases) {
      const dir = mkdtempSync(join(tmpdir(), 'thunder-names-'));
      try {
        writeFileSync(join(dir, 'main.thunder'), src);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, want);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });
}
