import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { compileCore, diagnosticsText, runInProcess, recordedRun } from '../src/program.mjs';

const compile = source => {
  const entry = compileCore(source, { file: 'main.thunder' });
  assert.equal(entry.ok, true, diagnosticsText(entry));
  return entry;
};

const count = `To count down with n:
  Give 0 when n is 0
  Set rest to count down with n - 1
  Give rest + 1
`;

test('a browser-sized stack can run a recursive local helper over 500 items', () => {
  // Use the browser entry without the CLI's larger-stack retry. Reduce the native
  // stack in a child process so this regression also fails on large-stack hosts.
  const source = `To total with nums:
  To subtotal:
    Receive i
    Give 0 when i is count of nums
    Set rest to subtotal with i + 1
    Give (nums at index i) + rest
  Give subtotal with 0
Say total with [${Array.from({ length: 500 }, (_, i) => i + 1).join(', ')}]
`;
  const entryURL = new URL('../src/program.mjs', import.meta.url);
  const child = spawnSync(process.execPath, ['--stack-size=256', '--input-type=module', '-e', `
    import { compileCore, runInProcess } from '${entryURL.href}';
    const entry = compileCore(${JSON.stringify(source)}, { file: 'main.thunder' });
    const result = runInProcess({ entry, steps: 3000 });
    process.stderr.write(result.stderr);
    process.stdout.write(result.stdout);
    process.exitCode = result.status;
  `], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  assert.equal(child.stdout, '125250\n');
});

test('the program frame plus 996 calls fits and one more stops at the Thunder limit', () => {
  const pass = runInProcess({ entry: compile(count + 'Say count down with 995\n') });
  assert.equal(pass.stdout, '995\n', pass.stderr);
  const fail = runInProcess({ entry: compile(count + 'Say count down with 996\n') });
  assert.equal(fail.stop.code, 'TC512');
  assert.equal(fail.stop.line, 2);
  assert.deepEqual(fail.stop.reachedFrom, [3, 5]);
});

test('each suspended assignment still costs exactly one step', () => {
  const entry = compile(count + 'Say count down with 3\n');
  // Say + three rounds of (condition, assignment, return) + base condition and return.
  assert.equal(runInProcess({ entry, steps: 12 }).stdout, '3\n');
  assert.equal(runInProcess({ entry, steps: 11 }).stop.kind, 'StepLimit');
});

test('a recursive expression keeps the conditional lazy and evaluates both operands in order once', () => {
  const entry = compile(`To echo with n:
  Say n
  Give n
To climb with n:
  Give 0 when n is 0 otherwise (echo with n) + (climb with n - 1) + (echo with 0 - n)
Say climb with 3
`);
  assert.equal(runInProcess({ entry, steps: 24 }).stdout, '3\n2\n1\n-1\n-2\n-3\n0\n');
  const deep = compile(`To climb with n:
  Give 0 when n is 0 otherwise n + (climb with n - 1)
Say climb with 900
`);
  assert.equal(runInProcess({ entry: deep }).stdout, '405450\n');
});

test('a statement call resumes with its own locals and a tail call returns its child result', () => {
  const entry = compile(`To echo down with n:
  Give nothing when n is 0
  Echo down with n - 1
  Say n
To finish with n:
  Give 42 when n is 0
  Give finish with n - 1
Echo down with 3
Say finish with 900
`);
  assert.equal(runInProcess({ entry }).stdout, '1\n2\n3\n42\n');
});

test('debugger keeps each suspended step and records the returned values in the correct call', () => {
  const result = recordedRun({ entry: compile(count + 'Say count down with 2\n') });
  assert.equal(result.stdout, '2\n');
  assert.deepEqual(result.steps.filter(s => s.kind === 'set').map(s => [s.depth, s.changes]), [
    [2, [{ name: 'rest', after: '1' }]], [3, [{ name: 'rest', after: '0' }]],
  ]);
  assert.deepEqual(result.steps.filter(s => s.kind === 'give').map(s => [s.depth, s.gives]),
    [[4, '0'], [3, '1'], [2, '2']]);
});

test('a Never rule still checks each result before assignment, including the way back up', () => {
  const entry = compile('Never allow a negative rest\n' + count.replace('Give 0', 'Give -1') + 'Say count down with 3\n');
  const result = recordedRun({ entry });
  assert.equal(result.stop.code, 'TC504');
  assert.equal(result.stop.line, 4);
  assert.deepEqual(result.steps.filter(s => s.failed).map(s => s.line), [6, 4, 4, 4]);
});

test('a handled failure records the original stop and frees every frame before the next call', () => {
  const entry = compile(count.replace('Give 0', 'Stop "bottom"') + `Say count down with 995
If this fails:
  Say "caught"
` + count.replaceAll('count down', 'measure') + 'Say measure with 995\n');
  const result = recordedRun({ entry });
  assert.equal(result.stdout, 'caught\n995\n', result.stderr);
  assert.equal(result.handled.length, 1);
  assert.equal(result.handled[0].message, 'bottom');
  assert.equal(result.handled[0].line, 2);
  assert.deepEqual(result.handled[0].reachedFrom, [3, 5]);
});
