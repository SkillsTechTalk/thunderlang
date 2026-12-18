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
test('lessons accept the full Expect form, minus signs, and and/or/not', () => {
  const rule = 'To packs needed:\n  Receive people as whole number\n  Give back people / 2\n';
  assert.equal(beginnerJob({ lessonId: 'test', source: `${rule}\nTest "two":\n  Expect packs needed with 2 to be 1\n` }).complete, true);
  assert.equal(beginnerJob({ lessonId: 'test', source: `${rule}\nTest "two":\n  Expect packs needed with 2 to be 9\n` }).complete, false);
  const neg = beginnerJob({ lessonId: 'keep', source: 'Keep boxes at -5\nSay boxes * 4' });
  assert.equal(neg.ok, true); assert.equal(neg.output, '-20');
  for (const cond of ['stock < 30 and stock > 0', 'stock < 30 or not (stock > 0)']) {
    assert.equal(beginnerJob({ lessonId: 'when', source: `Keep stock at 40\nWhen ${cond}:\n  Say "Order"\nOtherwise:\n  Say "Enough"\n` }).complete, true, cond);
  }
});
test('a refusal names the line and the word outside the lessons', () => {
  const loop = beginnerJob({ lessonId: 'keep', source: 'Keep boxes at 5\nRepeat 3 times:\n  Say boxes' });
  assert.equal(loop.problem.line, 2); assert.match(loop.problem.message, /^Line 2: “Repeat”/); assert.equal(loop.problem.excerpt, 'Repeat 3 times:');
  assert.match(beginnerJob({ lessonId: 'keep', source: 'Use os as os' }).problem.message, /“Use”/);
  assert.match(beginnerJob({ lessonId: 'keep', source: 'Keep boxes at 5\nSay boxes * 1000000' }).problem.message, /“1000000” is too large/);
  assert.match(beginnerJob({ lessonId: 'keep', source: 'Keep boxes at "word"\nSay boxes' }).problem.message, /^Line 1: “Keep”/);
});
test('an answer in brackets counts', () => {
  const rule = 'To packs needed:\n  Receive people as whole number\n  Give back people / 2\n';
  assert.equal(beginnerJob({ lessonId: 'rule', source: `${rule}Say (packs needed with 10)\n` }).complete, true);
  assert.equal(beginnerJob({ lessonId: 'say', source: 'Say ("Ready")' }).complete, true);
});
test('messages do not end in a space after the code is removed', () => {
  assert.equal(friendlyProblem('lesson.thunder, line 2: You divided by zero.  [TC501]').message, 'You divided by zero.');
});
test('yes and no share a color; word comparisons color like symbols; arithmetic has a legend entry', () => {
  const cls = (line, word) => tokenizeLine(line).find(t => t.text === word).cls;
  assert.equal(cls('Set done to no', 'no'), cls('Set done to yes', 'yes'));
  const meaning = c => CODE_MEANINGS.find(m => m.classes.includes(c))?.id;
  assert.equal(meaning(cls('When stock is less than 30:', 'less')), meaning(cls('When stock < 30:', '<')));
  for (const [line, word] of [['Say boxes * 4', '*'], ['  Give back people / 2', '/'], ['When stock is less than 30:', 'than'], ['Set done to no', 'no']]) {
    assert.ok(CODE_MEANINGS.some(m => m.classes.includes(cls(line, word))), `${word} has a legend entry`);
  }
});

test('a single correct result cannot hide an incorrect branch or an off-by-one threshold', () => {
  const lesson = BEGINNER_LESSONS.find(l => l.id === 'when');
  for (const [source, value, expected] of [
    [lesson.solution.replace('Order', 'Enough'), 29, 'Order'],
    [lesson.solution.replace('< 30', '< 31'), 30, 'Enough'],
  ]) {
    const result = beginnerJob({ lessonId: 'when', source });
    assert.equal(result.output, 'Enough');
    assert.equal(result.complete, false);
    assert.match(result.feedback, new RegExp('stock at ' + value));
    assert.equal(result.cases.find(c => !c.passed).expected, expected);
  }
  const correct = beginnerJob({ lessonId: 'when', source: lesson.solution });
  assert.equal(correct.complete, true);
  assert.deepEqual(correct.cases.map(c => [c.value, c.actual]), [[29, 'Order'], [30, 'Enough'], [40, 'Enough']]);
});

test('checks the calculation with other inputs without rewriting the draft or the original result', () => {
  const source = '# Keep boxes at 5\nKeep boxes at (5)\nSay boxes + 15';
  const result = beginnerJob({ lessonId: 'keep', source });
  assert.equal(result.output, '20');
  assert.equal(result.complete, false);
  assert.deepEqual(result.cases.map(c => c.actual), ['16', '18', '20']);
  assert.match(result.feedback, /boxes at 1/);
  const correct = beginnerJob({ lessonId: 'keep', source: source.replace('+ 15', '* 4') });
  assert.equal(correct.complete, true);
  assert.deepEqual(correct.cases.map(c => c.actual), ['4', '12', '20']);
  assert.equal(beginnerJob({ lessonId: 'keep', source: 'Say 20' }).cases, undefined);
});

test('if a second input cannot run, explain the failure and withhold completion', () => {
  const result = beginnerJob({ lessonId: 'keep', source: 'Keep boxes at 5\nSay 80 / (boxes - 1)' });
  assert.equal(result.cases[0].actual, null);
  assert.equal(result.complete, false);
  assert.match(result.feedback, /stopped with boxes at 1/);
});
