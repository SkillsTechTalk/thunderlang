// thunder prove --replay: a broken claim's example, run in the person's real function. --save-test: kept as a test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replayExample } from '../src/replay.mjs';
import { findPython } from '../src/core/project.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs'), skip = findPython().error ?? false;
const inFolder = (f) => { const dir = mkdtempSync(join(tmpdir(), 'thunder-replay-')); try { return f(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const cli = (dir, ...a) => spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8' });
const claims = (file) => JSON.stringify({ schema: 'thunder-claims-v1', rule: { file, name: 'refund', version: '1' }, inputs: { cents: 'whole number', days: 'whole number' }, enforce: 'block', claims: [{ id: 'R-1', says: 'Every request at or under $100 is approved', when: 'cents is between 0 and 10000 and days is between 0 and 30', then: 'answer is "approve"' }] });
const PY = 'def refund(cents: int, days: int) -> str:\n    if 0 <= cents < 10000 and 0 <= days <= 30:\n        return "approve"\n    return "review"\n';
const TS = 'export function refund(cents: number, days: number): string {\n  if (cents >= 0 && cents < 10000 && days >= 0 && days <= 30) return "approve";\n  return "review";\n}\n';

for (const [lang, name, src] of [['Python', 'refund.py', PY], ['TypeScript', 'refund.ts', TS]]) test(`a broken ${lang} rule: the example gives the same in the real function, and is kept as a test only when asked`, { skip: lang === 'Python' ? skip : false }, () => inFolder((dir) => {
  writeFileSync(join(dir, name), src); writeFileSync(join(dir, 'refund.claims.json'), claims(name));
  const plain = cli(dir, 'prove', 'refund.claims.json'); assert.equal(plain.status, 1); assert.doesNotMatch(plain.stdout, /Run in/, 'the person\'s code is not run unless asked');
  const r = cli(dir, 'prove', 'refund.claims.json', '--replay'); assert.equal(r.status, 1); assert.match(r.stdout, /cents is 10000[^\n]*gives review/); assert.match(r.stdout, new RegExp(`Run in ${name} itself: the same`));
  const to = lang === 'Python' ? 'test_refund.py' : 'refund.test.ts', head = lang === 'Python' ? 'from refund import refund\n' : "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { refund } from './refund.ts';\n";
  assert.equal(existsSync(join(dir, to)), false); writeFileSync(join(dir, to), head);
  assert.match(cli(dir, 'prove', 'refund.claims.json', '--save-test', to).stderr, /1 test added to .*It fails until the rule is fixed/);
  const once = readFileSync(join(dir, to), 'utf8'); assert.ok(once.startsWith(head)); assert.match(once, /10000, 0\)/);
  cli(dir, 'prove', 'refund.claims.json', '--save-test', to); assert.equal(readFileSync(join(dir, to), 'utf8'), once, 'the same test is not added twice');
  const runs = () => (lang === 'Python' ? spawnSync(findPython().cmd, ['-B', '-c', `import test_refund as t\n[getattr(t, n)() for n in dir(t) if n.startswith("test_")]`], { cwd: dir, encoding: 'utf8' }) : spawnSync(process.execPath, ['--experimental-strip-types', to], { cwd: dir, encoding: 'utf8' })).status;
  assert.notEqual(runs(), 0, 'it fails on the broken rule');
  writeFileSync(join(dir, name), src.replace(/cents < 10000/, 'cents <= 10000')); assert.equal(runs(), 0, 'and passes on the fixed one'); assert.equal(cli(dir, 'prove', 'refund.claims.json').status, 0);
}));

test('a different answer, a stop, code that can\'t be loaded, and one that never ends are each said, and none counts as the same', { skip }, () => inFolder((dir) => {
  const path = join(dir, 'r.py'), at = (src, example, more = {}) => { writeFileSync(path, src); return replayExample({ path, language: 'python', name: 'f', inputs: ['x'], example: { values: { x: 1 }, ...example }, ...more }); };
  assert.deepEqual(at('def f(x): return x + 1\n', { answer: '2' }), { ran: true, same: true, answer: '2' });
  assert.deepEqual(at('def f(x): return x + 1\n', { answer: '3' }), { ran: true, same: false, answer: '2' });
  assert.deepEqual(at('def f(x): return None\n', { answer: 'nothing' }), { ran: true, same: true, answer: 'nothing' });
  assert.deepEqual(at('def f(x): return True\n', { answer: 'yes' }), { ran: true, same: true, answer: 'yes' });
  assert.deepEqual(at('def f(x): raise ValueError("no")\n', { answer: '2' }), { ran: true, same: false, stops: 'ValueError: no' });
  assert.equal(at('def f(x): raise ValueError("no")\n', { answer: null, stops: 'other words' }).same, true);
  assert.match(at('import no_such_module\n', { answer: '2' }).reason, /could not be loaded: ModuleNotFoundError/);
  assert.match(at('def f(x):\n  while True: pass\n', { answer: '2' }, { timeout: 1500 }).reason, /did not finish/);
  assert.match(at('def f(x): return [x]\n', { answer: '2' }).reason, /answered with a list/);
  assert.equal(at('print("thunder-replay:{}")\ndef f(x): return 7\n', { answer: '7' }).same, true, 'what the program prints is not its answer');
  assert.match(replayExample({ path, language: 'go', name: 'f', inputs: ['x'], example: { values: { x: 1 } } }).reason, /not in go/);
}));
