// Why a run ended, as data (src/core/stops.mjs, docs/for-graders.md): a grader must tell a program that refused its
// input on purpose from one that broke, from one that did not compile, from one that was cut short, from a harness
// that failed. The engine's results carry it (`stop`, `handled`, `tests`), and the same shape is read back from the
// sentence every compiled target prints, so all seven ways of running a program are judged alike.
// What was in a result before is still there, unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore, runInProcess, testInProcess, recordedRun, engineForCalls, stopOf, stopFromText, stopFromCode, runnerStop, isOwnStop, STOP_CATEGORIES, STOP_SCHEMA } from '../src/program.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs');
const NOT_INSTALLED = /needs (?:a |the )?(?:JDK|Go|Rust|cargo|\.NET|dotnet|Python)|none was found|is not installed|was not found on the PATH/i;
const compiled = (src) => compileCore(src, { file: 'main.thunder' });
const run = (src, more = {}) => runInProcess({ entry: compiled(src), cwd: '.', ...more });
const brief = (s) => s && [s.category, s.kind, s.code, s.operation, s.line];

// Each program stops for one reason. [name, program, what it says first, category, kind, code, operation, line, reached from]
const SHELF = `To item with xs and i:
  Stop with "the position must be at least 1" when i is below 1
  Give xs at i

To share with total and people:
  Give total / people

To first word with words:
  Give first of words

To price with prices and name:
  Give prices at name

To one more with n:
  Give n + 1

To number with t:
  Give t as number

`;
const STOPS = [
  ['its own Stop with', `${SHELF}Say item with [4, 5] and 2\nSay item with [4, 5] and 0\n`, '5\n', 'refusal', 'Stop', 'TC507', 'stop with', 2, [21], 'the position must be at least 1'],
  ['a missing item', `${SHELF}Say item with [4, 5] and 3\n`, '', 'runtime-error', 'MissingValue', 'TC503', 'item at', 3, [20], 'There is no item 3: the list has 2 items.'],
  ['a division by zero', `${SHELF}Say share with 10 and 0\n`, '', 'runtime-error', 'DividedByZero', 'TC501', 'divide', 6, [20], 'You divided by zero.'],
  ['an empty list', `${SHELF}Say first word with []\n`, '', 'runtime-error', 'MissingValue', 'TC503', 'item of empty list', 9, [20], 'An empty list has no first item.'],
  ['a missing entry', `${SHELF}Say price with {"tea": 3} and "milk"\n`, '', 'runtime-error', 'MissingValue', 'TC503', 'entry at', 12, [20], 'There is no entry for milk.'],
  ['text that is not a number', `${SHELF}Say number with "abc"\n`, '', 'runtime-error', 'ConversionFailed', 'TC509', 'convert', 18, [20], 'the text "abc" is not a number.'],
  ['a Never rule', 'A Product has:\n  stock is number\n  Never allow a negative stock\n\nSet p to a Product with stock 2\nSay p\'s stock\nSet p\'s stock to -3\n', '2\n', 'refusal', 'RuleBroken', 'TC504', 'never rule', 7, [], 'Never allow a negative stock (the rule on line 3), but the value is -3.'],
];

test('the engine says why a run ended: category, kind, code, operation, message and place', () => {
  assert.equal(STOP_SCHEMA, 'thunder-stop-v1');
  assert.deepEqual(STOP_CATEGORIES, ['refusal', 'runtime-error', 'compile-error', 'limit', 'runner-error']);
  for (const [name, src, said, category, kind, code, operation, line, reachedFrom, message] of STOPS) {
    const r = run(src);
    // What was there before is as it was.
    assert.equal(r.status, 1, name); assert.equal(r.stdout, said, name);
    assert.equal(r.stderr, `main.thunder, line ${line}${reachedFrom.length ? ` (reached from line ${reachedFrom[0]})` : ''}: ${message}  [${code}]\n`, name);
    // And the same, as data.
    assert.deepEqual(r.stop, { schema: 'thunder-stop-v1', category, kind, code, operation, message, file: 'main.thunder', line, reachedFrom }, name);
    assert.deepEqual(stopFromText(r.stderr), r.stop, name);
  }
  // A run that finishes has no stop.
  const ok = run('Say 1 + 1\n');
  assert.deepEqual(ok, { status: 0, stdout: '2\n', stderr: '' });
});

test('an unrelated stop is never the refusal a grader expects', () => {
  // The three a judge must keep apart for "this call must be refused": only the first is the program refusing.
  const refuse = `${SHELF}Say item with [4, 5] and 0\n`, broke = `${SHELF}Say item with [4, 5] and 3\n`;
  const said = `${SHELF}To careless with xs:\n  Stop with "Unexpected error in code"\n\nSay careless with []\n`;
  assert.equal(isOwnStop(run(refuse).stop), true);
  assert.equal(isOwnStop(run(broke).stop), false);
  // A message tells nothing: a Stop with any text is a refusal, and an engine stop is not, whatever it says.
  assert.equal(isOwnStop(run(said).stop), true);
  assert.equal(run(said).stop.message, 'Unexpected error in code');
  const fake = `${SHELF}Say item with ["the position must be at least 1"] and 5\n`;
  assert.deepEqual(brief(run(fake).stop), ['runtime-error', 'MissingValue', 'TC503', 'item at', 3]);
  for (const s of [null, undefined, runnerStop('x'), stopFromCode('TC505', 'Expect …'), stopFromCode('TC504', 'Never …')]) assert.equal(isOwnStop(s), false);
});

test('a program that does not compile, a step limit, a call depth and a runner failure are each their own category', () => {
  const bad = run('Say a thing nobody set\n');
  assert.equal(bad.status, 2); assert.equal(bad.notCompiled, true); assert.equal(bad.stdout, '');
  assert.equal(bad.stop.category, 'compile-error'); assert.equal(bad.stop.kind, 'Problems'); assert.equal(bad.stop.operation, 'compile');
  assert.equal(bad.stop.code, 'TC201'); assert.equal(bad.stop.line, 1);
  assert.deepEqual(bad.stop.diagnostics.map((d) => [d.file, d.code, d.line]), [['main.thunder', 'TC201', 1]]);
  assert.deepEqual(stopFromText(bad.stderr), bad.stop);

  const forever = run('Set n to 0\nWhile true:\n  Increase n by 1\n', { steps: 5000 });
  assert.equal(forever.status, 1);
  assert.equal(forever.stderr, 'Stopped after reaching the execution limit. Check for a rule or loop that does not finish.\n');
  assert.deepEqual(brief(forever.stop), ['limit', 'StepLimit', null, null, null]);
  assert.deepEqual(stopFromText(forever.stderr), forever.stop);

  const deep = run('To down with n:\n  Give down with n + 1\n\nSay down with 0\n');
  assert.deepEqual(brief(deep.stop), ['limit', 'CallDepth', 'TC512', 'call', 2]);
  assert.deepEqual(deep.stop.reachedFrom, [2, 4]); // "line 2, … times over, then line 4": said once
  assert.deepEqual(stopFromText(deep.stderr), deep.stop);

  // A harness that fails is not the program's doing: it gets its own category, and text that is no stop reads as none.
  const runner = runnerStop(new Error('the worker was terminated'));
  assert.deepEqual(brief(runner), ['runner-error', 'RunnerFailed', null, null, null]);
  assert.equal(runner.message, 'the worker was terminated');
  assert.equal(stopFromText('TypeError: Cannot read properties of undefined'), null);
  assert.equal(stopFromText(''), null);
  // An error that is not the program's is thrown on, not dressed up as a stop.
  assert.throws(() => stopOf(new TypeError('a bug in the harness')), /a bug in the harness/);
  // A code this version does not name is a runtime error of no kind (never a refusal); one below TC500 never ran.
  assert.deepEqual(brief(stopFromCode('TC599', 'Something new.')), ['runtime-error', null, 'TC599', null, null]);
  assert.deepEqual(brief(stopFromCode('TC305', "I can't add these.")), ['compile-error', 'Problems', 'TC305', null, null]);
});

test('the stops an "If this fails:" took over are listed in order, with the run still finishing', () => {
  const src = `${SHELF}Set seen to []
For each i in [0, 2, 9]:
  Set got to item with [4, 5] and i
  If this fails:
    Add error to seen
Say seen
`;
  const r = run(src);
  assert.equal(r.status, 0); assert.equal(r.stop, undefined);
  // What the program itself can see is the message only, as before.
  assert.equal(r.stdout, '[the position must be at least 1, There is no item 9: the list has 2 items.]\n');
  // The harness sees which was a refusal and which was not.
  assert.deepEqual(r.handled.map(brief), [['refusal', 'Stop', 'TC507', 'stop with', 2], ['runtime-error', 'MissingValue', 'TC503', 'item at', 3]]);
  assert.deepEqual(r.handled.map((h) => h.reachedFrom), [[22], [22]]);
  // The recorded run carries the same.
  assert.deepEqual(recordedRun({ entry: compiled(src), cwd: '.' }).handled.map(brief), r.handled.map(brief));
  // No handler ran: no list.
  assert.equal(run('Say 1\n').handled, undefined);
});

test('each test of a test run says how it ended', () => {
  const t = compiled(`${SHELF}Test "the second":
  Expect item with [4, 5] and 2 to be 5

Test "a wrong answer":
  Expect item with [4, 5] and 2 to be 4

Test "it broke":
  Expect item with [4, 5] and 7 to be 4

Test "it refused":
  Expect item with [4, 5] and 0 to be 4
`);
  const r = testInProcess({ results: [t], cwd: '.' });
  assert.equal(r.status, 1); assert.equal(r.stderr, '');
  assert.match(r.stdout, /^PASS {2}the second \(main\.thunder, line 20\)\nFAIL {2}a wrong answer \(main\.thunder, line 23\)\n {6}main\.thunder, line 24: Expect item with \[4, 5\] and 2 to be 4, but it was 5\. {2}\[TC505\]\n/);
  assert.match(r.stdout, /4 tests: 1 passed, 3 failed\n$/);
  assert.deepEqual(r.tests.map((x) => [x.title, x.line, x.passed, brief(x.stop)]), [
    ['the second', 20, true, null],
    ['a wrong answer', 23, false, ['refusal', 'ExpectationFailed', 'TC505', 'expect', 24]],
    ['it broke', 26, false, ['runtime-error', 'MissingValue', 'TC503', 'item at', 3]],
    ['it refused', 29, false, ['refusal', 'Stop', 'TC507', 'stop with', 2]],
  ]);
  const limited = testInProcess({ results: [compiled('To spin:\n  While true:\n    Set n to 1\n\nTest "never ends":\n  Expect spin to be 1\n')], cwd: '.', steps: 2000 });
  assert.deepEqual(brief(limited.stop), ['limit', 'StepLimit', null, null, null]);
  assert.deepEqual(limited.tests.map((x) => [x.title, x.passed, x.stop.category]), [['never ends', false, 'limit']]);
});

test('a harness that calls one function at a time gets the stop of each call', () => {
  const e = engineForCalls({ results: [compiled(SHELF)], steps: 5000 });
  const mod = e.mods[0], f = (name) => ({ py: name });
  const item = [...mod.globals.keys()].find((k) => /^item/.test(k));
  const ok = e.tryCall(mod, f(item), [[4n, 5n], 2n]);
  assert.equal(ok.ok, true); assert.equal(ok.value, 5n); assert.deepEqual(ok.handled, []);
  assert.deepEqual(brief(e.tryCall(mod, f(item), [[4n, 5n], 0n]).stop), ['refusal', 'Stop', 'TC507', 'stop with', 2]);
  assert.deepEqual(brief(e.tryCall(mod, f(item), [[4n, 5n], 9n]).stop), ['runtime-error', 'MissingValue', 'TC503', 'item at', 3]);
  // call still throws what the program threw, as before; stopOf reads it.
  let thrown = null; try { e.call(mod, f(item), [[4n, 5n], 0n]); } catch (x) { thrown = x; }
  assert.ok(thrown); assert.deepEqual(brief(e.stopOf(thrown)), ['refusal', 'Stop', 'TC507', 'stop with', 2]);
  assert.deepEqual(brief(e.stopOf(new TypeError('not the program'))), ['runner-error', 'RunnerFailed', null, null, null]);
});

for (const target of ['typescript', 'python', 'go', 'rust', 'java', 'csharp']) {
  test(`the sentence ${target} prints reads back as the same stop`, { timeout: 900000 }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-stops-'));
    try {
      for (const [name, src, said] of STOPS) {
        writeFileSync(join(dir, 'main.thunder'), src);
        const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', '--target', target], { cwd: dir, encoding: 'utf8', timeout: 600000 });
        if (r.status !== 0 && NOT_INSTALLED.test(r.stderr)) return t.skip(`${target} is not installed here`);
        assert.notEqual(r.status, 0, name); assert.equal(r.stdout, said, name);
        assert.deepEqual(stopFromText(r.stderr), run(src).stop, `${name}\n${r.stderr}`);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
}
