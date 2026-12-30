// These cases used to overflow the JavaScript stack before the Thunder depth
// limit. A caught overflow could even look like a successful, incorrect answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileCore, diagnosticsText, recordedRun, runInProcess } from '../src/program.mjs';
import { testWithClaims } from '../src/core/claims-watch.mjs';
import { numericPlan } from '../src/core/numeric-loops.mjs';

function compile(source) {
  const entry = compileCore(source, { file: 'main.thunder' });
  assert.equal(entry.ok, true, diagnosticsText(entry));
  return entry;
}

function check(source, output, steps = 30000) {
  const entry = compile(source);
  const run = runInProcess({ entry, steps });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, output + '\n');
  return entry;
}

const turns = `To left turn with n:
  When n is 0:
    Give "left"
  Otherwise:
    Give right turn with n - 1
To right turn with n:
  Give "right" when n is 0
  Give left turn with n - 1
`;

test('mutual recursion through a branch reaches the same logical boundary as direct calls', () => {
  check(turns + 'Say left turn with 995\n', 'right');
  const run = runInProcess({ entry: compile(turns + 'Say left turn with 996\n') });
  assert.equal(run.stop.code, 'TC512');
  assert.equal(run.stop.line, 2);
  assert.deepEqual(run.stop.reachedFrom.slice(0, 4), [8, 5, 8, 5]);
  assert.equal(run.stop.reachedFrom.at(-1), 9);
});

test('iteration resumes in the caller and returns through the enclosing block', () => {
  check(`To walk with n:
  Give 0 when n is 0
  Repeat 1 times:
    Set part to walk with n - 1
    Give part + 1
  Give -1
Say walk with 900
`, '900');
});

test('a handler catches only the intended failure, and a short budget cannot be caught', () => {
  const entry = check(`To descend with n:
  Stop with "done" when n is 0
  Set v to descend with n - 1
  If this fails:
    Give 1
  Give v + 1
Say descend with 900
`, '900');
  const trace = recordedRun({ entry });
  assert.equal(trace.stdout, '900\n');
  assert.deepEqual(trace.handled.map(e => [e.code, e.line, e.message]), [['TC507', 2, 'done']]);
  assert.equal(trace.steps.filter(s => s.kind === 'set' && s.failed).length, 1);
  const limited = runInProcess({ entry, steps: 1500 });
  assert.equal(limited.stop.kind, 'StepLimit');
  assert.equal(limited.stdout, '');
});

test('nested arguments and list elements evaluate in order without replaying side effects', () => {
  check(`To bump with n:
  Give n + 1
To climb with n:
  Give 0 when n is 0
  Set boxed to [n, (bump with (climb with n - 1))]
  Say n when n is above 898
  Give boxed at 2
Say climb with 900
`, '899\n900\n900');
});

test('recursion inside a short-circuit expression skips the unused branch', () => {
  check(`To reaches with n:
  Give n is 0 or (n is positive and (reaches with n - 1))
Say reaches with 900
`, 'yes');
});

test('a call in interpolated text resumes at the original hole', () => {
  check(`To speak with n:
  Give "done" when n is 0
  Give "{speak with n - 1}"
Say speak with 900
`, 'done');
});

test('recursion through a function value uses the same driver', () => {
  check(`To bounce with n:
  Give 7 when n is 0
  Set again to the function bounce
  Give again with n - 1
Say bounce with 900
`, '7');
});

test('a recursive numeric loop keeps the optimized budget at every depth', () => {
  const entry = check(`To hops with n:
  Give 0 when n is 0
  For each i below 1:
    Set flag to n bits and 1
    Give (hops with n - 1) + flag
  Give -1
Say hops with 900
`, '450', 902);
  assert.ok(numericPlan(entry.info.funcs[0]));
  assert.equal(runInProcess({ entry, steps: 901 }).stop.kind, 'StepLimit');
  assert.equal(recordedRun({ entry }).stdout, '450\n');
});

test('a resumed numeric loop skips and leaves only its own iteration or loop', () => {
  const entry = check(`To rounds with n:
  Give 0 when n is 0
  Set total to 0
  For each i below 8:
    Skip to the next one when (i bits and 1) is 0
    Leave the loop when i is above 3
    Increase total by i
    When i is 1:
      Increase total by (rounds with n - 1)
  Give total
Say rounds with 100
`, '400');
  assert.ok(numericPlan(entry.info.funcs[0])?.canCall);
  assert.equal(recordedRun({ entry }).stdout, '400\n');
});

test('Needs and Promise observe all calls without wrapping the recursive execution', () => {
  const entry = compile(`To count down with n:
  Needs n is at least 0
  Promise "result": the answer is at least 0
  Give 0 when n is 0
  Give 1 + (count down with n - 1)
Test "deep":
  Expect count down with 900 to be 900
`);
  const result = testWithClaims({ results: [entry] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.watched.calls, 901);
  assert.deepEqual(result.watched.unchecked, []);
  assert.deepEqual(result.watched.broken, []);
});

test('Never can check a nested assignment even when the rule calls the assigning function', () => {
  check(`To blocked with n:
  Give no when n is 0
  Set level to n - 1
  Give no
Never allow (blocked with level)
Set level to 900
Say level
`, '900');
});

test('record construction and field assignment check rules before writing', () => {
  check(`A Counter has:
  level is whole number
  Never allow (blocked with level)
To blocked with n:
  Give no when n is 0
  Set meter to a Counter with level 0
  Set meter's level to n - 1
  Give no
Set meter to a Counter with level 900
Say meter's level
`, '900');
});
