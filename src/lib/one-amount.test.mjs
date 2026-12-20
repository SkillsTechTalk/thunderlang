// The home page's "one amount is still wrong": its facts are what a real run gives, and the rule it runs is the rule in the example.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { centsOf, dollars } from '../components/one-amount/amounts.mjs';
import { CHANGED, RULE, transfer } from '../components/one-amount/rule.mjs';
import { findZ3 } from '../../compiler/src/solver-z3.mjs';

const ROOT = new URL('../../', import.meta.url), FOUND = JSON.parse(readFileSync(new URL('src/lib/one-amount.json', ROOT), 'utf8'));

test('the rule on the page is the rule in examples/verification', () => { assert.ok(readFileSync(new URL('examples/verification/Transfer.thunder', ROOT), 'utf8').startsWith(RULE)); assert.notEqual(CHANGED, RULE); });
test('of all 5,000 amounts, only $7.31 is wrong', () => {
  const wrong = []; for (let c = 1; c <= 5000; c++) if (!transfer(c).right) wrong.push(dollars(c)); assert.deepEqual(wrong, ['$7.31']);
  assert.deepEqual(transfer(731), { sender: '$50.00', recipient: '$5.00', right: false }); assert.equal(transfer(731, RULE).right, true);
});
test('amounts as people type them', () => { for (const [t, c] of [['7.31', 731], ['$7.31', 731], [' 10 ', 1000], ['7.5', 750], ['50', 5000]]) assert.equal(centsOf(t), c); for (const t of ['', '0', '50.01', '-3', '1.234', 'ten', '1e3']) assert.equal(centsOf(t), null, t); });
test('the facts are what the real run gives', { skip: findZ3().missing ?? false, timeout: 300000 }, () => {
  const r = spawnSync(process.execPath, ['examples/verification/one-amount.mjs', '--json'], { cwd: ROOT, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.deepEqual(JSON.parse(r.stdout), FOUND);
});
