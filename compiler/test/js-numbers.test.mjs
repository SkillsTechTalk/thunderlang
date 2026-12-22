// A JavaScript number is a double. parseInt and Number in translated TypeScript give the number JavaScript gives:
// past 2^53 the nearest one a double holds (a tie goes to the even one), so a comparison takes JavaScript's branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';

const src = `function same(s: string): string { return parseInt(s, 10) === 9007199254740992 ? "same" : "other"; }
function val(s: string): number { return parseInt(s); }
function num(s: string): number { return Number(s); }
`;
function run(calls) {
  const r = codeToCore(src, 'typescript');
  const c = compileCore(`${r.core}\n${calls.join('\n')}\n`, { file: 'main.thunder' });
  assert.ok(c.ok, `${r.core}\n${JSON.stringify(c.diagnostics)}`);
  return runInProcess({ entry: c, cwd: '.' });
}

test('the witnessed case: parseInt("9007199254740993", 10) === 9007199254740992 takes the true branch', () => {
  assert.deepEqual(run(['say same with "9007199254740993"', 'say same with "9007199254740995"']).stdout.trim().split('\n'), ['same', 'other']);
});

test('values around 2^53, signs, leading zeros, and long digit strings are the numbers JavaScript gives', () => {
  const xs = [];
  for (let k = 9007199254740990n; k <= 9007199254740996n; k++) xs.push(String(k), `-${k}`);
  xs.push('0', '42', '007', '-0012', '18014398509481987', '9223372036854775807', '123456789012345678901234567890', `17976931348623157${'0'.repeat(292)}`);
  const out = run(xs.flatMap((s) => [`say val with ${JSON.stringify(s)}`, `say num with ${JSON.stringify(s)}`])).stdout.trim().split('\n');
  assert.deepEqual(out, xs.flatMap((s) => [BigInt(parseInt(s, 10)).toString(), BigInt(Number(s)).toString()]));
});

test('a number JavaScript reads as Infinity stops with the reason; another base stays refused', () => {
  const r = run([`say val with "${'9'.repeat(320)}"`]);
  assert.match(r.stderr, /JavaScript reads this number as Infinity/);
  const hex = codeToCore('function h(s: string): number { return parseInt(s, 16); }\n', 'typescript');
  assert.match(hex.core, /base 16/);
});

test('a JavaScript number literal is the number JavaScript gives, however it is spelled', () => {
  const r = codeToCore('function f(q: number) { return q > 10 ? 1.00 : 7.0 / 2; }\nfunction g(q: number) { return q * 1.50 + 1e3 + 2.50e1 + .5; }\nfunction h() { return 1.0000000000000001 === 1 ? "same" : "other"; }\n', 'typescript');
  assert.doesNotMatch(r.core, /1\.00|7\.0\b|1\.50/, r.core);
  const c = compileCore(`${r.core}\nsay f with 11\nsay f with 1\nsay g with 2\nsay h\n`, { file: 'main.thunder' });
  assert.ok(c.ok, r.core);
  assert.deepEqual(runInProcess({ entry: c, cwd: '.' }).stdout.trim().split('\n'), [String(1.00), String(7.0 / 2), String(2 * 1.50 + 1e3 + 2.50e1 + 0.5), 'same']);
});
