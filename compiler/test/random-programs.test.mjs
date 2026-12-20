// A few random typed programs, always the same ones, answer as Thunder does in the languages that start quickly. Many
// more, in all six: node scripts/random-programs.mjs --rounds 25
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomProgram, runRandom } from '../scripts/random-programs.mjs';

test('random programs answer as Thunder does', { timeout: 300000 }, () => {
  assert.deepEqual(randomProgram(3), randomProgram(3), 'a seed always writes the same program');
  for (const seed of [3, 104]) {
    const p = randomProgram(seed); assert.ok(p.tests.length >= 12);
    const r = runRandom(`${p.rules}\n${p.tests.map((t) => t.text).join('\n')}`, { targets: ['python', 'typescript'] }); assert.equal(r.problems, undefined);
    for (const t of r.targets) assert.ok(t.state === 'agrees' || t.state === 'not installed', `seed ${seed}, ${t.name}: ${t.state} ${JSON.stringify(t.differences?.[0] ?? t.why)}`);
  }
});
