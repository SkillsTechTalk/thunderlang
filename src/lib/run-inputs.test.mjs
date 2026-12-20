// The mission lab (/playground/missions) runs a decision on values a person types. A number that was not
// understood must never get an answer: before this, "1,23" and "two hundred" both answered "big", and "1,000"
// was compared as text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIntent } from '../../compiler/src/parse.mjs';
import { runDecision } from './run-inputs.mjs';

const ast = parseIntent(`Mission: Tiers

To tier:
  Receive amount and region
  Give Small when amount is at most 100 (small)
  Give Home when region is "home" (home)
  Give Big
`);
const run = (inputs) => runDecision(ast.decisions[0], inputs, ast);

test('a number that can be read is answered, however it was typed', () => {
  for (const [typed, answer] of [['50', 'Small'], ['100', 'Small'], ['1,000', 'Big'], ['99.5', 'Small'], [50, 'Small']]) {
    const r = run({ amount: typed, region: 'away' });
    assert.equal(r.notRead, undefined, String(typed));
    assert.equal(r.run.result, answer, String(typed));
  }
});

test('a number that was not understood gets no answer, and the reason names the input', () => {
  for (const typed of ['1,23', 'two hundred', '', '12abc', '1.2.3']) {
    const r = run({ amount: typed, region: 'home' });
    assert.equal(r.run, undefined, `"${typed}" must not be answered`);
    assert.equal(r.notRead.length, 1);
    assert.equal(r.notRead[0].input, 'amount');
    assert.ok(r.notRead[0].why.length > 10);
  }
});

test('text inputs are left as typed, and an input that was not given stays not given', () => {
  assert.equal(run({ amount: '500', region: 'home' }).run.result, 'Home');
  assert.equal(run({ region: 'home' }).run.result, 'Home');
});

test('the run route answers through this reader', () => {
  const route = readFileSync(new URL('../app/api/run/route.ts', import.meta.url), 'utf8');
  assert.match(route, /runDecision\(/);
  assert.doesNotMatch(route, /evaluateDecision\(/);
});
