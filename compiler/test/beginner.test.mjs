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

// The test lesson asks for one example: two people need one pack. Only a test that runs that example counts.
const RULE = 'To packs needed:\n  Receive people as whole number\n  Give back people / 2\n';
const inTest = (...lines) => `${RULE}\nTest "an example":\n${lines.map(l => `  ${l}`).join('\n')}\n`;
const testLesson = source => beginnerJob({ lessonId: 'test', source });
test('the test lesson needs the example it asks for, in any way Thunder lets you write it', () => {
  for (const line of ['Expect (packs needed with 2) is 1', 'Expect packs needed with 2 to be 1', 'Expect 1 is (packs needed with 2)', 'Expect (packs needed with (2)) is (1)', 'Expect (packs needed with 1 + 1) is 3 - 2']) {
    const r = testLesson(inTest(line));
    assert.equal(r.complete, true, line); assert.equal(r.tests.passed, true);
  }
  // A named value counts when it is the asked-for number.
  assert.equal(testLesson(`Keep pair at 2\n${inTest('Expect (packs needed with pair) is 1')}`).complete, true);
  // The asked-for example next to another true one still counts.
  assert.equal(testLesson(inTest('Expect (packs needed with 18) is 9', 'Expect (packs needed with 2) is 1')).complete, true);
});
test('another passing example, an answer in a note, or a check that runs no rule does not finish the test lesson', () => {
  const other = testLesson(inTest('Expect (packs needed with 18) is 9'));
  assert.equal(other.complete, false); assert.equal(other.tests.passed, true);
  // The feedback describes what was run, not the example the lesson hoped for.
  assert.match(other.feedback, /18 people/); assert.match(other.feedback, /expects 9/); assert.match(other.feedback, /2 people/);
  assert.doesNotMatch(other.feedback, /gives 1 for 2 people/);
  for (const [why, source] of [
    ['a note holding the answer', inTest('# Expect (packs needed with 2) is 1', 'Expect (packs needed with 4) is 2')],
    ['a check that calls no rule', inTest('Expect 1 is 1')],
    ['a looser comparison', inTest('Expect (packs needed with 2) is at least 1')],
    ['the right input in a test that never states the answer', inTest('Expect (packs needed with 2) is (packs needed with 2)')],
    ['a named value that is not 2', `Keep pair at 18\n${inTest('Expect (packs needed with pair) is 9')}`],
  ]) {
    const r = testLesson(source);
    assert.equal(r.ok, true, why); assert.equal(r.tests.passed, true, why); assert.equal(r.complete, false, why);
    assert.doesNotMatch(r.feedback, /gives 1 for 2 people/, why);
  }
  assert.match(testLesson(inTest('Expect 1 is 1')).feedback, /does not run packs needed/);
  // No test at all: say that, not that an example failed.
  const none = testLesson(RULE);
  assert.equal(none.complete, false); assert.match(none.feedback, /no Test/i);
});
test('a failing example withholds completion in every lesson, is shown first, and a correction completes it', () => {
  for (const id of ['say', 'keep', 'when', 'rule', 'fix']) {
    const l = BEGINNER_LESSONS.find(x => x.id === id);
    const extra = '\nTest "extra":\n  Expect 1 is 2\n';
    const wrong = beginnerJob({ lessonId: id, source: l.solution + extra });
    assert.equal(wrong.output, l.expected, id);
    assert.equal(wrong.tests.passed, false, id); assert.equal(wrong.complete, false, id);
    assert.match(wrong.feedback, /^The test “extra” failed on line \d+\./, id);
    assert.notEqual(wrong.feedback, l.explanation);
    const fixed = beginnerJob({ lessonId: id, source: l.solution + extra.replace('is 2', 'is 1') });
    assert.equal(fixed.tests.passed, true, id); assert.equal(fixed.complete, true, id);
    assert.ok(fixed.feedback.endsWith(l.explanation));
    // Lessons that ask for no test still complete without one.
    const plain = beginnerJob({ lessonId: id, source: l.solution });
    assert.equal(plain.complete, true, id); assert.equal(plain.tests, null);
  }
  const rule = BEGINNER_LESSONS.find(x => x.id === 'rule');
  const r = beginnerJob({ lessonId: 'rule', source: rule.solution + '\nTest "example":\n  Expect (packs needed with 2) is 9\n' });
  assert.equal(r.complete, false);
  assert.match(r.feedback, /^The test “example” failed on line 8\. packs needed with 2 gives 1, and the test expects 9\./);
  // In the test lesson, a right example beside a wrong one is not complete either.
  const mixed = testLesson(inTest('Expect (packs needed with 2) is 1', 'Expect (packs needed with 4) is 3'));
  assert.equal(mixed.complete, false); assert.match(mixed.feedback, /packs needed with 4 gives 2, and the test expects 3/);
});

test('the explanation describes the learner’s code only when that code is the lesson’s answer', () => {
  for (const l of BEGINNER_LESSONS) assert.equal(beginnerJob({ lessonId: l.id, source: `\n# my note\n${l.solution}\n` }).feedback, l.explanation, l.id);
  // Passing the checks another way is complete, and is not described as if it were the lesson's code.
  for (const [id, source] of [
    ['when', 'Keep stock at 40\nWhen stock >= 30:\n  Say "Enough"\nOtherwise:\n  Say "Order"\n'],
    ['keep', 'Keep boxes at 5\nSay boxes + boxes + boxes + boxes\n'],
  ]) {
    const r = beginnerJob({ lessonId: id, source });
    assert.equal(r.complete, true, id);
    assert.match(r.feedback, /^Your code passes this lesson's checks in its own way\. In the lesson's version: /, id);
  }
});
test('when the result is close, the feedback names the difference and not the answer', () => {
  const say = source => beginnerJob({ lessonId: 'say', source });
  const cases = [
    ['Say "ready"\n', /displayed “ready”.*only in capital letters/],
    ['Say "READY"\n', /displayed “READY”.*only in capital letters/],
    ['Say "Ready!"\n', /displayed “Ready!”.*only in punctuation/],
    ['Say "Ready."\n', /displayed “Ready\.”.*only in punctuation/],
    ['Say " Ready"\n', /only in spaces/],
    ['Say "Rea dy"\n', /only in spaces/],
    ['Say "Hello"\n', /still displays “Hello”, as it did before/],
    ['Say "Raedy"\n', /displayed “Raedy”, which is not what the task asks for/],
    ['Say "Ready"\nSay "again"\n', /displayed 2 lines.*asks for 1/],
  ];
  for (const [source, says] of cases) {
    const r = say(source);
    assert.equal(r.complete, false, source); assert.match(r.feedback, says, source);
    // The difference is named; the answer is not spelled out beyond the task the learner already has.
    assert.ok(r.feedback.endsWith(BEGINNER_LESSONS[0].task), source);
    assert.doesNotMatch(r.feedback.slice(0, -BEGINNER_LESSONS[0].task.length), /“Ready”|"Ready"/, source);
  }
  // The same in another lesson, with a number: the kind of difference, never the number wanted.
  const keep = beginnerJob({ lessonId: 'keep', source: 'Keep boxes at 3\nSay boxes * 4\n' });
  assert.match(keep.feedback, /still displays “12”, as it did before/); assert.doesNotMatch(keep.feedback, /“20”/);
  // The right result reached without the lesson's idea says so, and points at the idea.
  const hard = beginnerJob({ lessonId: 'keep', source: 'Keep count at 5\nSay count * 4\n' });
  assert.equal(hard.complete, false); assert.match(hard.feedback, /displays what the task asks for, but not in the way this lesson teaches/);
});
test('a different word that Thunder also takes is named, next to the lesson’s word', () => {
  for (const [id, source, wrote, lesson] of [
    ['say', 'print("Ready")\n', 'print', 'Say'], ['say', 'Print "Ready"\n', 'Print', 'Say'], ['say', 'say "Ready"\n', 'say', 'Say'],
    ['keep', 'Keep boxes at 5\nprint(boxes * 4)\n', 'print', 'Say'],
  ]) {
    const r = beginnerJob({ lessonId: id, source });
    assert.equal(r.complete, true, source);
    assert.ok(r.feedback.startsWith(`You wrote “${wrote}” where the lesson writes “${lesson}”. Thunder takes both, and they do the same thing. In the lesson's version: `), `${source}: ${r.feedback}`);
  }
});
