// e to the power of x: Python's math.exp, kept to 28 digits as Python's Decimal(x).exp() gives it. The Thunder engine, the
// IR (written on its own), and every language Thunder writes give the same digits; a language whose tools are not installed
// is skipped and said, never counted as passing.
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
import { toIr } from '../src/core/ir.mjs';
import { runIr, say, decimal } from '../src/core/ir-run.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
// (python3: Decimal(x).exp() for each x; Thunder writes decimals without trailing zeros.)
const XS = ['1', '0', '-1', '-0.5', '2', '10', '-10', '100', '-100', '0.0000001', '3.14159', '709', '-745', '12.5', '-2000', '-1000001'];
const WANT = ['2.718281828459045235360287471', '1', '0.3678794411714423215955237702', '0.606530659712633423603799535', '7.389056098930650227230427461',
  '22026.46579480671651695790065', '0.00004539992976248485153559151556', '26881171418161354484126255520000000000000000',
  '0.00000000000000000000000000000000000000000003720075976020835962959695804', '1.000000100000005000000166667', '23.14063122695496316451720759'];
const PROGRAM = `${XS.map((x) => `say e to the power of ${x.startsWith('-') ? `(${x})` : x}`).join('\n')}\n`;
const run = (src) => { const c = compileCore(src, { file: 'main.thunder' }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return runInProcess({ entry: c, cwd: '.' }); };

test('the digits are Python\'s Decimal(x).exp(), from tiny to very large', () => {
  const out = run(PROGRAM).stdout.split('\n');
  WANT.forEach((w, i) => assert.equal(out[i], w, XS[i]));
  assert.match(out[11], /^82184074615549721892413723870{280}$/);
  assert.match(out[12], /^0\.0{323}2822350730471937076353440082$/);
  assert.equal(out[13], '268337.2865208744569564796738');
  assert.match(out[14], /^0\.0{868}25765358729611496521901505$/);
  assert.equal(out[15], '0');
});
test('the IR works it out on its own and agrees', () => {
  const c = compileCore('To grow with rate and years:\n  Give e to the power of (rate * years)\n', { file: 'main.thunder' });
  const ir = toIr(c);
  assert.equal(say(runIr(ir, 'grow', [decimal('0.05'), 10n]).gives), '1.648721270700128146848650788');
  assert.equal(say(runIr(ir, 'grow', [decimal('-0.5'), 1n]).gives), '0.606530659712633423603799535');
  assert.equal(say(runIr(ir, 'grow', [100n, 1n]).gives), '26881171418161354484126255520000000000000000');
  assert.equal(say(runIr(ir, 'grow', [-2000000n, 1n]).gives), '0');
});
test('below -1000000 it is 0, as Python\'s math.exp is already below -745; above 1000000 it stops and says why', () => {
  assert.equal(run('say e to the power of (-1000001)\nsay e to the power of (-1 / 0.000000000000000000001)\n').stdout, '0\n0\n');
  assert.match(run('say e to the power of (-999999.5)\n').stdout, /^0\.0{434294}5435556183838349986013454010?\n$/);
  const r = run('Set x to 1000001\nsay e to the power of x\n');
  assert.match(r.stderr, /e to the power of a number above 1000000 is too large to work out/);
  const c = compileCore('say e to the power of "two"\n', { file: 'main.thunder' });
  assert.equal(c.ok, false); assert.match(c.diagnostics[0].message, /"e to the power of" needs a number/);
});
test('Python\'s math.exp and exp read as "e to the power of"', () => {
  const r = codeToCore('import math\nfrom math import exp\n\ndef sigmoid(x: float) -> float:\n    return 1 / (1 + math.exp(-x))\n\ndef grow(r, t):\n    return exp(r * t)\n', 'python');
  assert.match(r.core, /Give 1 \/ \(1 \+ \(e to the power of -x\)\)/);
  assert.match(r.core, /Give e to the power of \(r \* t\)/);
});
test('a name e keeps its meaning', () => {
  assert.equal(run('Set e to 5\nsay e * 2\n').stdout, '10\n');
});
for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the same digits in ${target}`, { timeout: 600000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-exp-'));
    try {
      writeFileSync(join(dir, 'main.thunder'), PROGRAM);
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 300000 });
      if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
      assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, run(PROGRAM).stdout);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
