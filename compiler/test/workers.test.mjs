// thunder workers: several workers on one queue, in every order within limits. A safe step holds; split work breaks, with a
// shortest order that shows it; a deadlock and work that is never finished are told apart from a broken rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { readWorkers, checkWorkers, replayWorkers, scheduleOf, testOf, renderWorkers } from '../src/workers.mjs';
import { testInProcess } from '../src/core/engine-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), DIR = join(HERE, '../../examples/workers'), SRC = readFileSync(join(DIR, 'Transfer.thunder'), 'utf8');
const core = (s) => { const r = compileCore(s, { file: 'Transfer.thunder' }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r; };
const spec = (more = {}) => readWorkers({ schema: 'thunder-workers-v1', program: 'Transfer.thunder', start: 'opening bank', messages: 'waiting transfers', steps: ['pay'], always: ['money kept', 'paid once'], finished: ['paid'], ...more });
const SPLIT = { steps: ['look up', 'move', 'remember'] }, swap = (a, b) => { assert.ok(SRC.includes(a), a); return SRC.replace(a, b); };

test('one step that writes the money and the key together: paid once in every order, with the limits said', () => {
  const x = checkWorkers(spec(), core(SRC)); assert.deepEqual([x.safe.level, x.safe.complete, x.safe.failure, x.stuck], ['partially checked', true, null, null]);
  assert.match(renderWorkers(x), /Partially checked[^]*2 workers, 1 message, 1 crash, 1 extra delivery[^]*none left out[^]*were not looked at/); assert.doesNotMatch(renderWorkers(x), /Proven|exactly once/i);
  const more = checkWorkers(spec({ limits: { workers: 3, crashes: 2, repeats: 2 } }), core(SRC)); assert.equal(more.safe.complete, true); assert.ok(more.safe.states > x.safe.states);
});

test('the same work in three steps is paid twice: a shortest order, what it takes, and the same again when replayed', () => {
  const r = core(SRC), s = spec(SPLIT), x = checkWorkers(s, r), f = x.safe.failure; assert.deepEqual([x.safe.level, f.rule, f.trace.length], ['violated', 'paid once', 7]);
  assert.deepEqual(x.safe.needs, [['a crash'], ['a second worker', 'a message sent twice']]);
  const p = replayWorkers(s, r, scheduleOf(s, f)); assert.deepEqual([p.same, p.fixed, p.broken], [true, false, ['paid once']]);
  // The order is a Thunder test too, for every language. It fails for the split steps.
  const t = testOf(s, r, f), run = testInProcess({ results: [{ ...core(`${SRC}\n${t}`), path: 'Transfer.thunder', module: 'main', kind: 'src' }], cwd: '.' }); assert.match(run.stdout, /FAIL {2}paid once, when a worker crashes/);
  // Fixed: the key is written with the money. The saved order breaks nothing now, and no other order does.
  const good = core(swap("  Increase bank's Recipient by transfer's Amount\n\nTo remember with bank as Bank and transfer as Transfer:\n  Add transfer's Key to bank's Finished", "  Increase bank's Recipient by transfer's Amount\n  Add transfer's Key to bank's Finished\n\nTo remember with bank as Bank and transfer as Transfer:\n  Add transfer's Key to bank's Finished"));
  assert.equal(replayWorkers(s, good, scheduleOf(s, f)).broken.length, 0);
});

test('a look-up and a payment that are two steps: a race, with no crash', () => {
  const r = core(swap("  Decrease bank's Sender by transfer's Amount\n  Increase bank's Recipient by transfer's Amount\n\nTo remember", "  Decrease bank's Sender by transfer's Amount\n  Increase bank's Recipient by transfer's Amount\n  Add transfer's Key to bank's Finished\n\nTo remember"));
  const x = checkWorkers(spec({ steps: ['look up', 'move'] }), r); assert.equal(x.safe.level, 'violated'); assert.deepEqual(x.safe.needs, [['a second worker', 'a message sent twice']]); assert.ok(!x.safe.failure.trace.some((e) => e.do === 'crash')); assert.match(renderWorkers(x), /racing/);
});

test('money lost between two steps, and a step that is wrong on its own', () => {
  const half = core(`${SRC}\nTo take out with bank as Bank and transfer as Transfer:\n  Decrease bank's Sender by transfer's Amount\n`);
  const x = checkWorkers(spec({ steps: ['take out'] }), half); assert.equal(x.safe.failure.rule, 'money kept'); assert.deepEqual(x.safe.needs, [[]]); assert.match(renderWorkers(x), /the steps themselves are wrong/);
  const back = core(`${SRC}\nTo only forward with before as Bank and after as Bank:\n  Give after's Sender is before's Sender\n`);
  assert.equal(checkWorkers(spec({ change: ['only forward'] }), back).safe.failure.kind, 'change');
});

const LOCKS = `A Desk has:
  Held is list of text
  Moved is whole number

A Move has:
  First is text
  Second is text

To new desk:
  Give a new Desk with Held an empty list and Moved 0

To moves:
  Give [a new Move with First "a" and Second "b", a new Move with First "b" and Second "a"]

To lock first with desk as Desk and wanted as Move:
  Give "wait" when wanted's First is in desk's Held
  Add wanted's First to desk's Held

To lock second with desk as Desk and wanted as Move:
  Give "wait" when wanted's Second is in desk's Held
  Add wanted's Second to desk's Held

To swap them with desk as Desk and wanted as Move:
  Increase desk's Moved by 1
  Remove wanted's First from desk's Held
  Remove wanted's Second from desk's Held

To sane with desk as Desk:
  Give desk's Moved is at most 2
`;
test('two workers that wait for each other: stuck, which is not a broken rule', () => {
  const s = readWorkers({ schema: 'thunder-workers-v1', program: 'Transfer.thunder', start: 'new desk', messages: 'moves', steps: ['lock first', 'lock second', 'swap them'], always: ['sane'], limits: { crashes: 0, repeats: 0 } });
  const x = checkWorkers(s, core(LOCKS)); assert.equal(x.safe.failure, null); assert.equal(x.stuck.trace.length, 4); assert.equal(x.finishes[0].always, false); assert.match(renderWorkers(x), /can get stuck: worker 1 at "lock second", worker 2 at "lock second"/);
  const same = checkWorkers(s, core(LOCKS.replace('First "b" and Second "a"', 'First "a" and Second "b"'))); assert.equal(same.stuck, null); assert.equal(same.finishes[0].always, true, 'the same order of locks: never stuck');
});

test('something that is never there: the rules hold, and the work is not finished', () => {
  const x = checkWorkers(spec({ needs: { pay: 'the bank' } }), core(SRC)); assert.equal(x.safe.failure, null); assert.deepEqual(x.finishes.map((f) => [f.when, f.always]), [[null, true], ['the bank is never available', false]]); assert.match(renderWorkers(x), /Not always, when the bank is never available/);
});

test('too many states is said, never called checked; and a file with a mistake says what to fix', () => {
  const x = checkWorkers(spec({ limits: { states: 5 } }), core(SRC)); assert.deepEqual([x.safe.level, x.finishes[0].always], ['unverified', false]); assert.match(renderWorkers(x), /There are more/);
  for (const [bad, says] of [[{ schema: 'x' }, /"schema"/], [{ stpes: [] }, /I don't know "stpes"/], [{ steps: ['nope'] }, /no function "nope"/], [{ limits: { workers: 0 } }, /"workers" can't be 0/], [{ needs: { move: 'x' } }, /not one of the steps/], [{ always: [], finished: [] }, /Nothing to check/]]) assert.throws(() => checkWorkers(spec(bad), core(SRC)), says);
});

test('thunder workers: exit codes, --json, --test, --save and --replay', () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-workers-')), cli = (...a) => spawnSync(process.execPath, [join(HERE, '../src/cli.mjs'), 'workers', ...a], { cwd: d, encoding: 'utf8' });
  try {
    writeFileSync(join(d, 'Transfer.thunder'), SRC); for (const f of ['Transfer', 'TransferInThreeSteps']) writeFileSync(join(d, `${f}.workers.json`), readFileSync(join(DIR, `${f}.workers.json`)));
    assert.equal(cli('Transfer.workers.json').status, 0); const bad = cli('TransferInThreeSteps.workers.json', '--save', 'order.json'); assert.equal(bad.status, 1, bad.stderr); assert.match(bad.stdout, /7 events/);
    const again = cli('TransferInThreeSteps.workers.json', '--replay', 'order.json'); assert.equal(again.status, 1); assert.match(again.stdout, /the same as when it was saved/);
    assert.match(cli('TransferInThreeSteps.workers.json', '--test').stdout, /^Test "paid once/); assert.equal(JSON.parse(cli('Transfer.workers.json', '--json').stdout).safe.level, 'partially checked');
    assert.equal(cli('none.json').status, 2); assert.equal(cli('Transfer.workers.json', '--fast').status, 2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
