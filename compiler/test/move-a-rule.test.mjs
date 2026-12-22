// docs/move-a-rule.md, done for real: compare, switch, go back, and take Thunder out, with a wrong rule on the way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPython } from '../src/core/project.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), CLI = join(ROOT, 'compiler/src/cli.mjs'), PY = findPython(), RULE = 'delivery rule.thunder';
const inCopy = (fn) => { const d = mkdtempSync(join(tmpdir(), 'thunder-move-')); try { cpSync(join(ROOT, 'examples/adoption/move-a-rule'), d, { recursive: true, filter: (f) => !/generated|__pycache__/.test(f) }); return fn(d); } finally { rmSync(d, { recursive: true, force: true }); } };
const thunder = (d, ...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };
const change = (d, a, b) => { const p = join(d, RULE), t = readFileSync(p, 'utf8'); assert.ok(t.includes(a)); writeFileSync(p, t.replace(a, b)); };

test('the rule in the guide is the rule in the example', () => {
  const guide = /```thunder\n([^`]*)```/.exec(readFileSync(join(ROOT, 'docs/move-a-rule.md'), 'utf8'))[1], rule = readFileSync(join(ROOT, 'examples/adoption/move-a-rule', RULE), 'utf8');
  for (const part of guide.split('\n\n')) assert.ok(rule.includes(part.trim()), part);
});
test('Python: the old code answers until told otherwise, a wrong rule never reaches a customer, and going back needs nothing from Thunder', { skip: PY.error ?? false }, () => inCopy((d) => {
  const fee = (who, cents, member = 'False') => { const r = spawnSync(PY.cmd, ['-c', `import delivery\nprint(delivery.delivery_fee(${cents}, ${member}))`], { cwd: d, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...(who ? { DELIVERY_RULE: who } : { DELIVERY_RULE: '' }) } }); return { says: r.stdout.trim(), log: r.stderr, ok: r.status === 0 }; };
  const compare = () => spawnSync(PY.cmd, ['compare.py'], { cwd: d, encoding: 'utf8' });
  assert.equal(fee(null, 4999).says, '495', 'nothing built yet, and the app works');
  thunder(d, 'test', RULE); thunder(d, 'build', RULE); let c = compare(); assert.equal(c.status, 0, c.stderr); assert.match(c.stdout, /20,006 asked, 0 different/);
  for (const who of ['old', 'compare', 'thunder']) { assert.deepEqual([fee(who, 4999), fee(who, 5000), fee(who, 1, 'True')].map((x) => [x.says, x.log]), [['495', ''], ['0', ''], ['0', '']], who); assert.equal(fee(who, -1).ok, false, who); }
  change(d, 'at least $50', 'more than $50'); thunder(d, 'build', RULE); c = compare(); assert.equal(c.status, 1); assert.match(c.stdout, /1 different\n.*total_cents=5000 member=False: old 0, Thunder 495/);
  let f = fee('compare', 5000); assert.equal(f.says, '0'); assert.match(f.log, /delivery differs: total_cents=5000 .*old=0 thunder=495/); assert.equal(fee('thunder', 5000).says, '495'); assert.equal(fee('old', 5000).says, '0');
  writeFileSync(join(d, 'generated/python/delivery_rule.py'), 'this is not Python'); f = fee('compare', 4999); assert.equal(f.says, '495'); assert.match(f.log, /thunder stopped/);
  rmSync(join(d, 'generated'), { recursive: true }); rmSync(join(d, RULE)); assert.deepEqual(fee('old', 4999), { says: '495', log: '', ok: true });
}));
test('TypeScript: the same switch', { skip: Number(process.versions.node.split('.')[0]) < 22 && 'needs Node 22' }, () => inCopy((d) => {
  const ask = () => { writeFileSync(join(d, 'ask.ts'), `import { deliveryFee } from './delivery.ts';\nconst said: string[] = [], out: any = {};\nfor (const who of ['old', 'compare', 'thunder'] as const) out[who] = [4999, 5000, 1].map((c, i) => deliveryFee(c, i === 2, who, (t) => said.push(t)));\nlet n = 0; for (let c = -2; c <= 10000; c++) for (const m of [false, true]) try { deliveryFee(c, m, 'compare', () => n++); } catch { /* both stop */ }\nconsole.log(JSON.stringify({ ...out, said, n }));\n`); const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', 'ask.ts'], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
  thunder(d, 'build', RULE, '--target', 'typescript'); assert.deepEqual(ask(), { old: [495, 0, 0], compare: [495, 0, 0], thunder: [495, 0, 0], said: [], n: 0 });
  change(d, 'at least $50', 'more than $50'); thunder(d, 'build', RULE, '--target', 'typescript'); const r = ask(); assert.deepEqual([r.compare, r.thunder, r.n], [[495, 0, 0], [495, 495, 0], 1]); assert.match(r.said[0], /totalCents=5000 .*old=0 thunder=495/);
}));
