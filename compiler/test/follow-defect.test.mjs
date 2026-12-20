// A wrong answer followed back to its line: in the generated code when that was changed, in the Thunder file when the
// rule is wrong, and in Thunder itself when the code it writes is wrong. Marks that may be wrong are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtIn, carry, changedLines, compareBuilt, generatedFrom, thunderLineOf } from '../src/core/follow.mjs';
import { claimsEverywhere } from '../src/claims-everywhere.mjs';
import { readClaims } from '../src/claims.mjs';
import { findDotnet } from '../src/core/csharp-run.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), EX = join(ROOT, 'examples/verification'), CLI = join(ROOT, 'compiler/src/cli.mjs');
const inCopy = (f) => { const dir = mkdtempSync(join(tmpdir(), 'thunder-follow-test-')); try { for (const x of ['Transfer.thunder', 'Transfer.claims.json']) cpSync(join(EX, x), join(dir, x)); return f(dir, (...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8' }); return { ...r, json: () => JSON.parse(r.stdout) }; }); } finally { rmSync(dir, { recursive: true, force: true }); } };
const change = (at, from, to) => { const s = readFileSync(at, 'utf8'); assert.ok(s.includes(from), from); writeFileSync(at, s.replace(from, to)); };

for (const lang of ['typescript', ...(findDotnet().error ? [] : ['csharp'])]) test(`the demonstration runs in ${lang}: the $1 is found in the code, then in the rule`, { timeout: 300000 }, () => {
  const r = spawnSync(process.execPath, [join(EX, 'follow-a-defect.mjs'), lang], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout); assert.match(r.stdout, /adds \$9 to recipient\. \$1 is gone/); assert.match(r.stdout, /made from Transfer\.thunder, line 9/); assert.match(r.stdout, /the code is not the problem/);
});

test('code Thunder itself writes wrong is called a fault in Thunder, with both lines and the claims it breaks', { timeout: 120000 }, () => {
  const set = readClaims(readFileSync(join(EX, 'Transfer.claims.json'), 'utf8')).claims, files = [{ path: 'Transfer.thunder', source: readFileSync(join(EX, 'Transfer.thunder'), 'utf8') }];
  const r = claimsEverywhere(files, set, { targets: ['typescript'], change: (_, out) => change(join(out, 'transfer.ts'), 'T.add(recipient, amount)', 'recipient') });
  assert.equal(r.level, 'violated'); const d = r.report.targets[0].differences[0];
  assert.deepEqual([d.where.by, d.where.thunder.line, d.where.code[0].file, d.where.edits], ['generator', 9, 'transfer.ts', undefined]);
  assert.equal(d.moves.here, 'takes $10 from sender and leaves recipient as it was'); assert.ok(d.breaks.some((c) => c.id === 'TRANSFER-1'));
});

test('code that stops, and code made from another version of the rule, are never counted as agreeing', { timeout: 200000 }, () => inCopy((dir, thunder) => {
  assert.equal(thunder('build', 'Transfer.thunder', '--target', 'typescript').status, 0);
  const code = join(dir, 'generated/typescript/transfer.ts'), at = () => thunder('prove', 'Transfer.claims.json', '--built', 'generated', '--json');
  assert.equal(at().status, 0); assert.equal(at().json().everywhere.report.targets[0].built, 'generated/typescript');
  change(code, 'T.add(recipient, amount)', 'T.add(recipient, nowhere)'); const stops = at(); assert.equal(stops.status, 1);
  const s = stops.json().everywhere.report.targets[0], d = s.differences.find((x) => x.where); assert.equal(s.state, 'stopped'); assert.match(s.why, /nowhere/); assert.ok(s.differences.some((x) => /nowhere is not defined/.test(x.here)));
  assert.equal(d.where.by, 'edit'); assert.equal(d.here, 'no result'); assert.deepEqual(d.breaks, []);
  change(join(dir, 'Transfer.thunder'), 'amount is at most $0', 'amount is less than $1'); const old = at();
  assert.notEqual(old.status, 0); const t = old.json().everywhere.report.targets[0]; assert.equal(t.state, 'out of date'); assert.match(t.why, /another version/); assert.equal(t.differences, undefined);
  change(join(dir, 'Transfer.thunder'), 'amount is less than $1', 'amount is at most $0');
  rmSync(join(dir, 'generated/typescript/thunder-build.json')); const none = at(); assert.equal(none.status, 3); assert.match(none.json().everywhere.reason, /No code made by thunder build/);
  assert.equal(thunder('prove', 'Transfer.claims.json', '--try', 'amount is $1').status, 2); assert.equal(thunder('prove', 'Transfer.claims.json', '--all-targets', '--try', 'amount is $1').status, 2);
}));

test('a test added at the end of the file keeps the line marks; any other change to it does not', { timeout: 60000 }, () => inCopy((dir, thunder) => {
  thunder('build', 'Transfer.thunder', '--target', 'python'); const rule = join(dir, 'Transfer.thunder'), [b] = builtIn(join(dir, 'generated')), was = readFileSync(rule, 'utf8');
  writeFileSync(rule, `${was}\nTest "one more":\n  Set x to 1\n\n  Expect x to be 1\n\nTest "two":\n  Expect 1 to be 1\n`); assert.deepEqual(compareBuilt(b, rule), { ok: true, files: [] });
  writeFileSync(rule, `\n${was}`); assert.equal(compareBuilt(b, rule).ok, false);
  assert.equal(compareBuilt({ ...b, record: { ...b.record, sources: [...b.record.sources, ...b.record.sources] } }, rule).ok, false);
  assert.deepEqual(generatedFrom(b.dir, 9).map((x) => x.file), ['transfer.py']); assert.equal(existsSync(join(b.dir, 'transfer.py')), true);
}));

test('lines: changes are found in order, carried into the code with tests, and refused where they meet', () => {
  const fresh = ['a', 'b', 'c', 'd'], withTests = ['a', 'b', 'x', 'c', 'd', 'test'];
  assert.deepEqual(changedLines(fresh, ['a', 'B', 'c', 'd', 'e']), [{ from: 1, to: 2, was: ['b'], now: ['B'], line: 2 }, { from: 4, to: 4, was: [], now: ['e'], line: 5 }]);
  assert.deepEqual(carry(fresh, ['a', 'B', 'c', 'd'], withTests), ['a', 'B', 'x', 'c', 'd', 'test']);
  assert.deepEqual(carry(fresh, ['0', 'a', 'b', 'd'], withTests), ['0', 'a', 'b', 'x', 'd', 'test']);
  assert.equal(carry(fresh, ['a', 'Z', 'd'], withTests), null, 'the tests start inside the change');
  assert.deepEqual(['  return 1;  // thunder:12', 'x = 1  # thunder:3', 'say("// thunder:4")', ''].map(thunderLineOf), [12, 3, null, null]);
});
