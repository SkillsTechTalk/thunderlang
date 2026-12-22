// Integer.bitCount(x) from Java: how many binary digits of x are 1. Thunder has no word for it, so the translation
// writes a small function that counts them, and uses it only where the number is known to be 0 or more (Java counts
// the bits of a negative number in two's complement, which a count by halving does not give). Otherwise the line is
// still refused, and said. Every language Thunder writes gives the same output; a language whose tools are not
// installed is skipped and said, never counted as passing.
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

const JAVA = `class Solution {
    public int free(int used) {
        int count = 9 - Integer.bitCount(used & 0x3FE);
        return count;
    }
    public int ones(int[] nums) {
        int total = 0;
        for (int x : nums) total += Integer.bitCount(Math.abs(x));
        return total;
    }
}
`;
const CALLS = '\nSay free with 6\nSay free with 1023\nSay ones with [7, 8, 255, 0, -3]\n';
const WANT = '7\n0\n14\n'; // 6 = 110 (two 1s); 1023 & 1022 has nine; 7, 8, 255, 0, 3 have 3 + 1 + 8 + 0 + 2

test('Integer.bitCount of a number that is 0 or more is translated, and counts the 1s', () => {
  const r = codeToCore(JAVA, 'java');
  assert.deepEqual(r.functions.map((f) => [f.name, f.exact]), [['free', true], ['ones', true]]); // (the small function is not one of the Java's)
  assert.match(r.core, /^To binary ones with n:/m);
  assert.equal(run(r.core + CALLS).stdout, WANT);
});

test('a number that can be below 0, or code with its own binaryOnes, is still refused and says why', () => {
  const neg = codeToCore('class Solution {\n    public int raw(int x) { return Integer.bitCount(x); }\n}\n', 'java');
  assert.equal(neg.functions[0].exact, false);
  assert.match(neg.functions[0].notTranslated[0].why, /bits of a number that can be below 0/);
  const own = codeToCore('class Solution {\n    static int binaryOnes(int x) { return x + 100; }\n    public int f(int x) { return Integer.bitCount(x & 6) + binaryOnes(x); }\n}\n', 'java');
  assert.equal(own.functions.find((f) => f.name === 'f').exact, false);
  assert.match(own.functions.find((f) => f.name === 'f').notTranslated[0].why, /its own binaryOnes/);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same output in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-bits-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), codeToCore(JAVA, 'java').core + CALLS);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, WANT);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
