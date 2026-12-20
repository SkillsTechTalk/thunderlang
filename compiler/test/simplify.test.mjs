// thunder build --simplify: a simpler form is used only where Z3 proves it is the same function. A wrong rewrite is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSimplify } from '../src/simplify-check.mjs';
import { RULES } from '../src/core/simplify.mjs';
import { compileCore } from '../src/core/index.mjs';
import { testInProcess } from '../src/core/engine-core.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs'), noZ3 = findZ3().missing ?? false;
const RULE = 'To refund with amount as money and days as whole number:\n  Give "approve" when not (amount is more than $100) and days is at most 10 * 3\n  Give "review"\n\nTest "edges":\n  Expect refund with $100 and 30 to be "approve"\n  Expect refund with $100.01 and 30 to be "review"\n  Expect refund with $100 and 31 to be "review"\n';

test('simpler conditions are proved the same; "at most" turned into "less than" is refused, with the input where it differs', { skip: noZ3, timeout: 60000 }, async () => {
  const [ok] = await checkSimplify('r.thunder', RULE); assert.deepEqual([ok.function, ok.result, ok.rewrites], ['refund', 'same', 2]); assert.notEqual(ok.before, ok.after); assert.equal(ok.pass, 'thunder-simplify-1');
  const wrong = { ...RULES, strict: (e) => (e.k === 'cmp' && e.op === '<=' ? { ...e, op: '<' } : null) };
  const [bad] = await checkSimplify('r.thunder', RULE, { rules: wrong }); assert.equal(bad.result, 'different'); assert.match(bad.example.says, /amount is \$100\.00|days is 30/);
  // Dropping a check that can stop the program is a difference too, even when the answers agree.
  const maybe = 'To pick with d1 as whole number or nothing:\n  Give 1 when d1 is at least 2 and no\n  Give 2\n', drop = { ...RULES, drop: (e) => (e.k === 'bin' && e.op === 'and' && e.r.k === 'bool' && !e.r.v ? { k: 'bool', v: false, line: e.line } : null) };
  const r = compileCore(maybe); if (r.ok) { const [d] = await checkSimplify('r.thunder', maybe, { rules: drop }); assert.equal(d.result, 'different'); }
});

test('no solver, or a function that can\'t be modeled: built as written, and said so', { timeout: 60000 }, async () => {
  const none = await checkSimplify('r.thunder', RULE, { z3: '/no/such/z3' }); assert.equal(none[0].result, 'not settled'); assert.ok(none[0].reason);
  const loop = 'To total with ns as list of whole number:\n  Set t1 to 2 + 3\n  For each n1 in ns:\n    Increase t1 by n1\n  Give t1\n';
  assert.equal((await checkSimplify('r.thunder', loop))[0].result, 'not settled');
  assert.deepEqual(await checkSimplify('r.thunder', 'To same with n1 as whole number:\n  Give n1\n'), [], 'nothing to change, nothing to check');
});

test('the rewrites keep what the engine answers, and constant conditions leave one way', () => {
  const src = `${RULE}\nTo pick with n1 as whole number:\n  If 2 is more than 3:\n    Give "never"\n  Otherwise if not (not (n1 is 4)):\n    Give "four"\n  If yes:\n    Give "other"\n\nTest "pick":\n  Expect pick with 4 to be "four"\n  Expect pick with 5 to be "other"\n`;
  const plain = compileCore(src), simple = compileCore(src, { simplify: () => true }); assert.equal(plain.ok && simple.ok, true, JSON.stringify(plain.diagnostics));
  const run = (r) => testInProcess({ results: [{ ...r, path: 'r.thunder', module: 'r', kind: 'src' }], cwd: '.' }).stdout;
  assert.equal(run(simple), run(plain)); assert.match(run(simple), /PASS {2}pick/); assert.ok(simple.python.length < plain.python.length || simple.simplified.some((s) => s.rewrites));
});

test('thunder build --simplify writes the simpler code, and the build record says what was proved', { skip: noZ3, timeout: 60000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-simplify-'));
  try {
    const file = join(dir, 'refund.thunder'), build = (...a) => { const r = spawnSync(process.execPath, [CLI, 'build', file, '--target', 'typescript', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return { said: r.stdout, code: readFileSync(join(dir, 'generated/typescript/refund.ts'), 'utf8'), record: JSON.parse(readFileSync(join(dir, 'generated/typescript/thunder-build.json'), 'utf8')) }; };
    writeFileSync(file, RULE); const plain = build(), simple = build('--simplify');
    assert.equal(plain.record.simplified, undefined); assert.match(simple.said, /refund is simpler \(2 changes\)\. Proven/); assert.notEqual(simple.code, plain.code); assert.doesNotMatch(simple.code, /10[^\n]*\*[^\n]*3/);
    assert.deepEqual(simple.record.simplified.map((s) => [s.file, s.function, s.result]), [['refund.thunder', 'refund', 'same']]);
    const t = spawnSync(process.execPath, [CLI, 'run', file, '--simplify'], { encoding: 'utf8' }); assert.equal(t.status, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
