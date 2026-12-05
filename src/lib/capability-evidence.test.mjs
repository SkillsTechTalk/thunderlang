import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evidenceProblems } from './capability-evidence.mjs';

const status = (o) => new Map(Object.entries(o));
const fake = (files) => ({ exists: (p) => p in files, read: (p) => files[p], root: '' });

test('every claim in the real manifest names tests that exist and have tests in them', () => {
  const ts = readFileSync('src/lib/capabilities.ts', 'utf8');
  const caps = new Map([...ts.matchAll(/\{ key: "([^"]+)",[^}]*?status: "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  assert.ok(caps.size > 20);
  assert.deepEqual(evidenceProblems(caps), []);
});

test('an available claim with no tests is a problem', () => {
  assert.match(evidenceProblems(status({ x: 'available' }), { evidence: {} }).join(), /x is "available" but names no tests/);
});

test('a planned item that names tests is a problem: nothing is built yet', () => {
  assert.match(evidenceProblems(status({ x: 'planned' }), { evidence: { x: ['a.test.mjs'] }, ...fake({ 'a.test.mjs': 'test(' }) }).join(), /nothing is built/);
});

test('a missing test file, an empty one, and an unknown key are each named', () => {
  const p = evidenceProblems(status({ x: 'available' }), { evidence: { x: ['gone.test.mjs', 'empty.test.mjs'], y: ['a.test.mjs'] }, ...fake({ 'empty.test.mjs': '// nothing' }) });
  assert.equal(p.length, 3);
  assert.match(p.join('\n'), /gone\.test\.mjs does not exist/);
  assert.match(p.join('\n'), /empty\.test\.mjs has no tests/);
  assert.match(p.join('\n'), /y has tests listed but is not in/);
});

test('a planned item with no tests, and a tested available one, pass', () => {
  assert.deepEqual(evidenceProblems(status({ x: 'available', z: 'planned' }), { evidence: { x: ['a.test.mjs'] }, ...fake({ 'a.test.mjs': "test('ok', () => {})" }) }), []);
});
