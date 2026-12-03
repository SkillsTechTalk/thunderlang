import test from 'node:test';
import assert from 'node:assert/strict';
import { BEGINNER_LESSONS, beginnerJob, restoreBeginner, tokenizeLine, friendlyProblem, CODE_MEANINGS } from '../src/beginner.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
for (const lesson of BEGINNER_LESSONS) test(`${lesson.id}: starter needs a change; solution runs and checks`, () => {
  assert.equal(beginnerJob({ lessonId: lesson.id, source: lesson.source }).complete, false);
  assert.equal(beginnerJob({ lessonId: lesson.id, source: lesson.solution }).complete, true);
});
test('failed example shows the expected and actual answers, not a compiler failure', () => {
  const l = BEGINNER_LESSONS[4], r = beginnerJob({ lessonId: l.id, source: l.source });
  assert.equal(r.ok, true); assert.equal(r.tests.passed, false); assert.match(r.tests.output, /FAIL/);
});
test('displaying a hard-coded answer does not pass a rule or value lesson', () => {
  for (const id of ['keep', 'when', 'rule']) assert.equal(beginnerJob({ lessonId: id, source: `Say ${id === 'when' ? '"Enough"' : id === 'keep' ? '20' : '5'}` }).complete, false);
  const l = BEGINNER_LESSONS[3];
  assert.equal(beginnerJob({ lessonId: l.id, source: l.solution.replace('people / 2', 'people - 5') }).complete, false);
});
test('native lesson subset refuses loops, recursion, imports and large repeats', () => {
  for (const source of ['Repeat while yes:\n  Say "loop"', 'Use os as os', 'To packs needed:\n  Receive people as whole number\n  Give back packs needed with people\nSay packs needed with 10', 'Keep boxes at "word"\nSay boxes * 100000']) assert.equal(beginnerJob({ lessonId: 'keep', source }).ok, false);
});
test('optional engine budget stops repeated execution', () => {
  const r = runInProcess({ entry: compileCore('Repeat 5000 times:\n  Say "hi"'), cwd: '.', steps: 5 });
  assert.equal(r.status, 1); assert.ok(r.stdout.length < 100);
});
test('known compiler failures keep the line, source and a specific recovery hint', () => {
  const r = beginnerJob({ lessonId: 'fix', source: 'Say Ready' });
  assert.equal(r.problem.line, 1); assert.match(r.problem.hint, /double quotes/); assert.equal(r.problem.excerpt, 'Say Ready');
  assert.match(friendlyProblem({ code: 'TC106', message: 'Missing quote', line: 2 }).hint, /closing double quote/);
  assert.equal(friendlyProblem('lesson.thunder, line 2: Divided by zero. [TC501]').code, 'TC501');
});
test('draft storage validates version, size and known lesson ids', () => {
  assert.equal(restoreBeginner('{broken'), null);
  assert.equal(restoreBeginner(JSON.stringify({ version: 2, drafts: {} })), null);
  assert.deepEqual(restoreBeginner(JSON.stringify({ version: 1, lessonId: 'missing', drafts: { say: 'Say "kept"', other: 'x' } })).drafts, { say: 'Say "kept"' });
});
test('color roles preserve source and identify names, values, text and kinds', () => {
  for (const source of ['Keep boxes at 5', 'Say "Ready"', 'Receive people as whole number']) assert.equal(tokenizeLine(source).map(t => t.text).join(''), source);
  assert.equal(tokenizeLine('Keep boxes at 5').find(t => t.text === 'boxes').cls, 'tok-name');
  assert.equal(tokenizeLine('Say "Ready"').find(t => t.text === '"Ready"').cls, 'tok-str');
  assert.ok(CODE_MEANINGS.every(m => m.label && m.meaning));
});
