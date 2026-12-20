// Files opened in a block: what the checker refuses (use after close, double close, escape, conflicts), and, on every
// target, that the file is closed exactly once however the block ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { runBoth, csharpAgrees } from './core-engines.mjs';

const problems = (src) => compileCore(src).diagnostics.map((d) => [d.code, d.line]);
const first = (src) => compileCore(src).diagnostics[0];
const LOG = 'Open file "log.txt" to write as log:\n';

// A file system that keeps an event log, so "closed exactly once" is counted, not assumed.
function watched({ text = 'a\nb\n', closing = null } = {}) {
  const events = [];
  return { events, files: { open(path, cwd, mode) {
    events.push(`open ${path} to ${mode}`);
    const lines = text.split('\n').slice(0, -1);
    return { nextLine: () => lines.shift() ?? null, writeLine: (t) => events.push(`write ${t}`), close: () => { events.push(`close ${path}`); if (closing) throw new Error(closing); } };
  } } };
}
const run = (src, opts) => { const entry = compileCore(src); assert.deepEqual(entry.diagnostics, [], src); const w = watched(opts); const r = runInProcess({ entry, files: w.files }); return { ...r, events: w.events }; };

test('closed exactly once: at the end, after Give, after Stop, after Close, after a loop is left, and when handed over', () => {
  const closes = (src, opts) => { const r = run(src, opts); assert.equal(r.events.filter((e) => e.startsWith('close')).length, 1, `${src}\n${r.events}`); return r; };
  assert.deepEqual(closes(`${LOG}  Write "a" to log\nsay "done"\n`).events, ['open log.txt to write', 'write a', 'close log.txt']);
  assert.equal(closes(`To f:\n  Open file "in.txt" to read as lines:\n    Give next line of lines\n\nsay f\n`).stdout, 'a\n');
  assert.match(closes(`${LOG}  Write "a" to log\n  Stop with "no"\n`).stderr, /line 3: no/);
  assert.deepEqual(closes(`${LOG}  Write "a" to log\n  Close log\n  say "after"\n`).events.at(-1), 'close log.txt');
  closes(`For each n from 1 to 3:\n  Open file "log.txt" to write as log:\n    Write n to log\n    Leave the loop\n`);
  const finish = 'To finish:\n  Receive log as file to write and close, word as text\n  Write word to log\n\n';
  assert.deepEqual(closes(`${finish}${LOG}  Write "a" to log\n  finish with log and "end"\n  say "after"\n`).events, ['open log.txt to write', 'write a', 'write end', 'close log.txt']);
  assert.match(closes(`To finish:\n  Receive log as file to write and close\n  Stop with "in finish"\n\n${LOG}  finish with log\n`).stderr, /in finish/);
  // Handed over on one way only: closed once on both.
  for (const n of [1, 2]) closes(`${finish}Set n to ${n}\n${LOG}  When n is 1:\n    finish with log and "end"\n`);
});

test('a problem while closing: told when the block went well; never hides the problem inside the block', () => {
  assert.match(run(`${LOG}  Write "a" to log\n`, { closing: 'disk full' }).stderr, /disk full/);
  const r = run(`${LOG}  Stop with "the first problem"\n`, { closing: 'disk full' });
  assert.match(r.stderr, /the first problem/); assert.doesNotMatch(r.stderr, /disk full/);
  assert.equal(run(`${LOG}  Stop with "no"\nIf this fails:\n  say error\n`).stdout, 'no\n');
});

test('refused before it runs: after closing, closing twice, the wrong use, and letting the file escape', () => {
  const inside = (body) => problems(`${LOG}${body}`);
  assert.deepEqual(inside('  Close log\n  Write "a" to log\n'), [['TC220', 3]]);
  assert.deepEqual(inside('  Close log\n  Close log\n'), [['TC220', 3]]);
  const d = first(`${LOG}  Write "a" to log\n  Close log\n  Write "b" to log\n`);
  assert.equal(d.message, '"log" was closed on line 3, so it can\'t be written to here.'); assert.match(d.hint, /Move this line before line 3/); assert.deepEqual(d.related.map((r) => r.line), [3]);
  assert.deepEqual(problems(`Set n to 1\n${LOG}  When n is 1:\n    Close log\n  Write "a" to log\n`), [['TC220', 5]], 'closed on one way: not after them');
  assert.deepEqual(problems(`Set n to 1\n${LOG}  When n is 1:\n    Close log\n  Otherwise:\n    Write "a" to log\n`), []);
  assert.deepEqual(inside('  Repeat 2 times:\n    Close log\n'), [['TC220', 3]], 'the next round would use it');
  assert.deepEqual(inside('  say next line of log\n'), [['TC222', 2]]);
  for (const escape of ['  Set other to log\n', '  Set xs to [log]\n', '  say log\n', '  say "{log}"\n', '  Set b to log is nothing\n']) assert.deepEqual(inside(escape), [['TC221', 2]], escape);
  assert.deepEqual(problems('To f:\n  Receive log as file to write\n  Give log\n'), [['TC221', 3]]);
  assert.deepEqual(problems('A Job has:\n  Log is file to write\n'), [['TC221', 2]]);
  assert.deepEqual(inside('  Write "a" to log\nWrite "b" to log\n'), [['TC201', 3]], 'the name ends with the block');
  assert.deepEqual(inside('  Set log to 5\n'), [['TC203', 2]]);
  assert.deepEqual(problems(`To f:\n  Open file "a.txt" to read as lines:\n    Set xs to [next line of lines for each n in [1, 2]]\n`), [['TC221', 3]]);
  // An inner function, or a function kept as a value, could run after the block.
  assert.deepEqual(problems('To f:\n  To inner:\n    Write "a" to log\n  Open file "log.txt" to write as log:\n    inner\n').map((x) => x[0]), ['TC201']);
  assert.deepEqual(problems('To g:\n  Receive log as file to write\n  Write "a" to log\n\nSet h to the function g\n'), [['TC221', 5]]);
});

test('lending and handing over: what the function says it does is all it may do', () => {
  const use = (inputs, body, call) => problems(`To work:\n  Receive ${inputs}\n  ${body}\n\n${LOG}  ${call}\n`);
  assert.deepEqual(use('log as file to write', 'Write "x" to log', 'work with log'), []);
  assert.deepEqual(use('log as file to write', 'Close log', 'work with log'), [['TC222', 3]], 'only lent');
  assert.deepEqual(use('log as file to read', 'say next line of log', 'work with log'), [['TC222', 6]], 'opened to write, not to read');
  assert.deepEqual(use('one as file to write, two as file to write', 'Write "x" to one', 'work with log and log'), [['TC223', 6]]);
  assert.deepEqual(use('log as file to write', 'Write "x" to log', 'work with "log.txt"'), [['TC303', 6]]);
  assert.deepEqual(problems(`To finish:\n  Receive log as file to write and close\n  Write "x" to log\n\n${LOG}  finish with log\n  Write "y" to log\n`), [['TC220', 7]]);
  assert.match(first(`To finish:\n  Receive log as file to write and close\n  Write "x" to log\n\n${LOG}  finish with log\n  Write "y" to log\n`).message, /"log" was handed over on line 6/);
  assert.deepEqual(problems(`${LOG}  Open file "log.txt" to read as again:\n    say next line of again\n`), [['TC223', 2]]);
  assert.deepEqual(problems(`Open file "a.txt" to read as one:\n  Open file "a.txt" to read as two:\n    say next line of two\n`), [], 'two readers are fine');
});

test('every target: the same output, the same file, and the same words for a file that is not there', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-files-'));
  try {
    writeFileSync(join(dir, 'in.txt'), 'first\r\n\nthird — é');
    const r = runBoth(`To copy:
  Receive from as file to read, to file as file to write
  Set line to next line of from
  Repeat while line is not nothing:
    Write line to to file
    Set line to next line of from
`.replaceAll('to file', 'target').replaceAll('from', 'source') + `
To finish:
  Receive log as file to write and close, word as text
  Write word to log

To opening line:
  Receive name as text
  Open file name to read as lines:
    Give next line of lines

To count:
  Set total to 0
  For each n from 1 to 400:
    Open file "in.txt" to read as lines:
      Set line to next line of lines
      Skip to the next one when n is more than 390
      Increase total by 1
  Give total

Open file "in.txt" to read as source:
  Open file "out.txt" to write as log:
    copy with source and log
    Write $2.50 to log
    finish with log and "the end"
Open file "out.txt" to read as lines:
  Set line to next line of lines
  Repeat while line is not nothing:
    say "[{line}]"
    Set line to next line of lines
say opening line with "in.txt"
say count
Open file "missing.txt" to read as lines:
  say next line of lines
If this fails:
  say error
Open file "no/such.txt" to write as log:
  Write "a" to log
If this fails:
  say error
Open file "." to write as log:
  Write "a" to log
If this fails:
  say error
Open file "in.txt" to read as lines:
  Stop with "stopped inside"
`, { cwd: dir });
    assert.equal(r.out, '[first]\n[]\n[third — é]\n[$2.50]\n[the end]\nfirst\n390\nThere is no file "missing.txt" (looked in the folder the program runs in).\n"no/such.txt" can\'t be written: there is no such folder.\n"." is a folder, so it can\'t be written as a file.');
    assert.match(r.err, /stopped inside/); assert.equal(r.status, 1);
    assert.equal(readFileSync(join(dir, 'out.txt'), 'utf8'), 'first\n\nthird — é\n$2.50\nthe end\n');
  } finally { test.after(() => rmSync(dir, { recursive: true, force: true })); }
});

csharpAgrees(test);
