// thunder debug: one run, then moving through it forward and back, in the terminal and in an editor, on the same program;
// the steps of the Thunder engine, of the compiled Python, and of the compiled TypeScript are the same steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DebugSession, same } from '../src/core/debug-session.mjs';
import { recordProgram } from '../src/debug-record.mjs';
import { createAdapter, messages } from '../src/debug-adapter.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const SHIP = `To delivery fee with total as money:
  When total is at least $20:
    Give $0
  Otherwise:
    Give $3.99

Set total to $12.50
For each extra in [$1, $2]:
  Increase total by extra
Set fee to delivery fee with total
say "Delivery: {fee}"
`;
// Loops inside loops, skipping, leaving, a failure that is handled, calls in a sentence, a call that calls itself, and a
// thing changed through a second name.
const MIX = `A Card has:
  points is whole number

Keep most at 3

To climb with n as whole number:
  Give 0 when n is 0
  Give 1 + climb with n - 1

To reward with card as Card:
  Set card's points to card's points + 1

Set mine to a Card with points 1
Set same one to mine
reward with same one
say "{mine's points}"
Set found to []
For each one in [1, 2]:
  For each b in [10, 20]:
    Skip to the next one when one is 2 and b is 10
    Add one * b to found
Set n to 0
Repeat while n is less than 10:
  Increase n by 2
  Leave the loop when n is more than most
say "{found} {n}"
Repeat 2 times:
  say "climb {climb with 2}"
For each x in [2, 0]:
  Set part to 10 / x
  If this fails:
    say "no: {error}"
Set part to climb with (10 / 0)
`;
const folder = (files) => { const d = mkdtempSync(join(tmpdir(), 'thunder-debug-test-')); for (const [k, v] of Object.entries(files)) writeFileSync(join(d, k), v); return d; };
const inFolder = (files, go) => { const d = folder(files); const end = () => rmSync(d, { recursive: true, force: true }); let r; try { r = go(d); } catch (e) { end(); throw e; } return r?.then ? r.finally(end) : end(); };
const cli = (args, cwd, input = '') => spawnSync(process.execPath, [CLI, ...args], { cwd, input, encoding: 'utf8' });
const python = spawnSync('python3', ['-c', 'import sys; sys.exit(sys.version_info < (3, 10))']).status === 0;
const told = (t) => t.steps.map((s) => [s.line, s.depth, s.fn, s.kind, s.sets ?? {}, s.changes ?? [], s.gives ?? null, s.said ?? '', !!s.failed]);

test('moving: over, into, out, and the same backward; a chosen line stops any of them', () => inFolder({ 'Ship.thunder': SHIP }, (d) => {
  const r = recordProgram(join(d, 'Ship.thunder')); assert.equal(r.reason, undefined);
  const s = new DebugSession(r.trace), line = () => s.step?.line;
  assert.deepEqual(r.trace.steps.map((x) => x.line), [7, 8, 9, 9, 10, 2, 5, 11]);
  s.over(); s.over(); assert.deepEqual([line(), s.values()], [9, { total: '$12.50', extra: '$1.00' }]);
  s.over(); assert.deepEqual(s.values(), { total: '$13.50', extra: '$2.00' });
  s.over(); assert.equal(line(), 10); s.over(); assert.equal(line(), 11, 'over the call'); s.back(); assert.equal(line(), 10, 'and back over it');
  s.into(); assert.deepEqual([line(), s.values(), s.stack().map((f) => [f.fn, f.line])], [2, { total: '$15.50' }, [['delivery fee', 2], [null, 10]]]);
  s.into(); s.backOut(); assert.equal(line(), 10); s.into(); s.out(); assert.equal(line(), 11);
  assert.equal(s.on(), 'end'); assert.deepEqual(s.values(), { total: '$15.50', extra: '$2.00', fee: '$3.99' }); s.back(); assert.equal(line(), 11);
  assert.equal(s.stopAt(9, { when: { name: 'extra', is: '2' } }), 2); assert.equal(s.backOn(), 'stop'); assert.equal(s.values().extra, '$2.00');
  assert.equal(s.backOn(), 'start'); assert.equal(s.at, 0); assert.equal(s.stopAt(3), 0, 'a line that never ran'); assert.equal(s.stopAt(5), 1);
  assert.equal(s.clear(9), 1); assert.equal(s.on(), 'stop'); assert.equal(line(), 5, 'a stop inside a call');
}));

test('a value is found however it is written', () => { assert.ok(same('$13.50', '13.5')); assert.ok(same('1,000', '1000')); assert.ok(same('gift', '"gift"')); assert.ok(!same('$13.50', '13.05')); assert.ok(!same(undefined, 'x')); assert.ok(same('100', '100') && !same('100', '1')); });

test('the Thunder engine, the compiled Python, and the compiled TypeScript take the same steps with the same values', { timeout: 120000 }, () => inFolder({ 'Ship.thunder': SHIP, 'Mix.thunder': MIX }, (d) => {
  for (const [file, call] of [['Ship.thunder', null], ['Ship.thunder', 'delivery fee with $25'], ['Mix.thunder', null], ['Mix.thunder', 'climb with 3']]) {
    const own = recordProgram(join(d, file), { call }).trace;
    for (const target of [...(python ? ['python'] : []), 'typescript']) {
      const r = recordProgram(join(d, file), { call, target }); assert.equal(r.reason, undefined); assert.equal(r.trace.engine, target);
      assert.deepEqual(told(r.trace), told(own), `${file} ${call ?? ''} in ${target}`); assert.deepEqual([r.trace.gives, r.trace.status, r.trace.stdout, r.trace.stderr], [own.gives, own.status, own.stdout, own.stderr]);
    }
    if (file === 'Mix.thunder' && !call) {
      const failed = own.steps.filter((s) => s.failed).map((s) => s.line); assert.deepEqual(failed, [30, 33], 'skipping and leaving a loop are not failures');
      assert.deepEqual(own.steps.find((s) => s.line === 31).changes, [{ name: 'error', after: 'You divided by zero.' }], '"If this fails" is a step only when it did');
      assert.equal(own.steps.filter((s) => s.line === 31).length, 1);
    }
  }
}));

test('one rule with your inputs: only that runs, and a rule that reaches outside is refused', () => inFolder({ 'Ship.thunder': SHIP, 'Rules.thunder': SHIP.split('\n').slice(0, 5).join('\n'), 'Out.thunder': `A Rate has:
  usd is money

To live rate:
  Give the answer from GET "https://rates.example.com/usd" as Rate

To fee with amount as money:
  Give amount * 2

To both with days as whole number:
  Set r to live rate
  Give fee with r's usd
` }, (d) => {
  const r = recordProgram(join(d, 'Ship.thunder'), { call: 'delivery fee with $25' });
  assert.deepEqual([r.trace.gives, r.trace.stdout, r.trace.steps.map((s) => [s.n, s.line, s.depth])], ['$0.00', '', [[1, 2, 1], [2, 3, 1]]]);
  assert.match(recordProgram(join(d, 'Rules.thunder')).reason, /rules and nothing that runs them.*--with "delivery fee with \$50"/);
  assert.match(recordProgram(join(d, 'Ship.thunder'), { call: 'delivery fee' }).reason, /could not read the call "delivery fee": /);
  assert.match(recordProgram(join(d, 'Out.thunder'), { call: 'both with 1' }).reason, /reaches nothing outside the program, and Out\.thunder calls another service \(line 5\)/);
  assert.equal(recordProgram(join(d, 'Out.thunder'), { call: 'fee with $2' }).trace.gives, '$4.00', 'a rule beside it is fine');
}));

test('in the terminal: the same moves, what a line did, and the whole run on one screen', () => inFolder({ 'Ship.thunder': SHIP }, (d) => {
  const r = cli(['debug', 'Ship.thunder', '--stop', '9'], d, 'stop 9 when extra is 2\ngo\ngo\nb\nin\nw\nt\nstop 3\nj 99\nhuh\nq\n'); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Ship\.thunder ran once: 8 steps\. You are looking at what it did, so going back repeats nothing/);
  assert.match(r.stdout, /Step 3 of 8 · Ship\.thunder, line 9 · in the program\n[^]*▶ {2}9 {2} {2}Increase total by extra\n[^]*total = \$12\.50\n {4}extra = \$1\.00\n\n {2}This line:\n {4}total: \$12\.50 → \$13\.50/);
  assert.match(r.stdout, /Stopped at line 9, where you asked\.\nStep 4 of 8/); assert.match(r.stdout, /End of the run, after 8 steps\./);
  assert.match(r.stdout, /That line does not run in this run, so it won't stop there/); assert.match(r.stdout, /Jump to a step from 1 to 8/); assert.match(r.stdout, /I don't know "huh"/);
  assert.equal(cli(['debug', 'nope.thunder'], d).status, 2); assert.equal(cli(['debug', 'Ship.thunder', '--target', 'cobol'], d).status, 2);
}));

test('a saved recording has no values unless you ask, and opens again; one from an older Thunder is refused', () => inFolder({ 'Ship.thunder': SHIP, 'old.json': JSON.stringify({ schema: 'thunder-time-machine-v1', steps: [{ n: 1, line: 1, depth: 1 }] }) }, (d) => {
  cli(['debug', 'Ship.thunder', '--save', 'r.json'], d, 'q\n'); const saved = readFileSync(join(d, 'r.json'), 'utf8'), steps = JSON.stringify(JSON.parse(saved).steps);
  assert.doesNotMatch(steps, /15\.50|3\.99/); assert.match(steps, /"total":"\(hidden\)"/); assert.equal(JSON.parse(saved).stdout, '');
  assert.match(cli(['debug', 'r.json'], d, 'q\n').stdout, /8 steps/);
  cli(['debug', 'Ship.thunder', '--save', 'v.json', '--show-values'], d, 'q\n'); assert.match(readFileSync(join(d, 'v.json'), 'utf8'), /15\.50/);
  assert.match(cli(['debug', 'old.json'], d).stderr, /made by an older Thunder/); assert.equal(cli(['run', 'Ship.thunder', '--record', 'run.json'], d).status, 0); assert.match(cli(['debug', 'run.json'], d, 'q\n').stdout, /8 steps/);
}));

test('going back and forward never repeats what the program did outside itself', () => inFolder({ 'Habit.thunder': `A Habit has:
  title is text

Store habits as a list of Habit

Add a Habit with title "Read" to habits
say "{the count of habits}"
` }, (d) => {
  for (const target of [[], ['--target', 'typescript']]) {
    const r = cli(['debug', 'Habit.thunder', ...target], d, 'go\nbg\ngo\nbg\nin\nb\nin\nq\n'); assert.equal(r.status, 0, r.stderr);
  }
  const kept = readdirSync(d, { recursive: true }).map((f) => join(d, f)).filter((f) => /habits/i.test(f) && f.endsWith('.json')); assert.equal(kept.length, 1);
  assert.equal(readFileSync(kept[0], 'utf8').match(/Read/g).length, 2, 'two runs saved one each');
}));

/** Drive `thunder debug --adapter` as an editor does: each request, then everything that came back until its answer and stop. */
function editor(cwd) {
  const p = spawn(process.execPath, [CLI, 'debug', '--adapter'], { cwd }), got = []; let seq = 0, wake = () => {};
  p.stdout.on('data', messages((m) => { got.push(m); wake(); }));
  const until = async (f) => { for (;;) { const i = got.findIndex(f); if (i >= 0) return got.splice(i, 1)[0]; await new Promise((ok) => { wake = ok; }); } };
  const ask = async (command, args) => { const n = ++seq, t = JSON.stringify({ seq: n, type: 'request', command, arguments: args }); p.stdin.write(`Content-Length: ${Buffer.byteLength(t)}\r\n\r\n${t}`); return until((m) => m.request_seq === n); };
  const stop = () => until((m) => m.event === 'stopped' || m.event === 'terminated');
  const at = async () => { const f = (await ask('stackTrace', { threadId: 1 })).body.stackFrames; const sc = (await ask('scopes', { frameId: f[0].id })).body.scopes; return { lines: f.map((x) => x.line), name: f[0].name, values: Object.fromEntries((await ask('variables', { variablesReference: sc[0].variablesReference })).body.variables.map((v) => [v.name, v.value])) }; };
  return { ask, stop, at, until, p, over: new Promise((ok) => p.on('exit', ok)) };
}

test('in an editor: the Debug Adapter Protocol, on the same program and with the same moves', { timeout: 60000 }, () => inFolder({ 'Ship.thunder': SHIP }, async (d) => { const e = editor(d); try {
  const program = join(d, 'Ship.thunder');
  const can = await e.ask('initialize', { adapterID: 'thunder' }); assert.equal(can.body.supportsStepBack, true); await e.until((m) => m.event === 'initialized');
  assert.equal((await e.ask('launch', { program, target: 'typescript' })).success, true);
  const b = await e.ask('setBreakpoints', { source: { path: program }, breakpoints: [{ line: 9, condition: 'extra is 2' }, { line: 3 }, { line: 6 }] });
  assert.deepEqual(b.body.breakpoints.map((x) => [x.line, x.verified]), [[9, true], [3, false], [6, false]]); assert.match(b.body.breakpoints[1].message, /did not run this time/);
  await e.ask('configurationDone'); assert.equal((await e.stop()).body.reason, 'entry');
  await e.ask('continue', { threadId: 1 }); assert.equal((await e.stop()).body.reason, 'breakpoint'); assert.deepEqual(await e.at(), { lines: [9], name: 'the program', values: { total: '$13.50', extra: '$2.00' } });
  await e.ask('next', { threadId: 1 }); await e.stop(); await e.ask('stepIn', { threadId: 1 }); await e.stop(); assert.deepEqual(await e.at(), { lines: [2, 10], name: 'delivery fee', values: { total: '$15.50' } });
  await e.ask('stepBack', { threadId: 1 }); await e.stop(); assert.deepEqual((await e.at()).lines, [10]);
  assert.equal((await e.ask('evaluate', { expression: 'total' })).body.result, '$15.50'); assert.equal((await e.ask('evaluate', { expression: 'total + 1' })).success, false);
  await e.ask('continue', { threadId: 1 }); assert.match((await e.stop()).body.description, /End of the run/); assert.equal((await e.at()).values.fee, '$3.99');
  writeFileSync(program, `# new\n${SHIP}`); await e.ask('reverseContinue', { threadId: 1 }); assert.equal((await e.stop()).body.reason, 'breakpoint');
  assert.match((await e.until((m) => m.event === 'output' && m.body.category === 'important')).body.output, /Ship\.thunder changed after this run/);
  await e.ask('continue', { threadId: 1 }); await e.stop(); await e.ask('continue', { threadId: 1 }); assert.equal((await e.stop()).event, 'terminated');
  await e.ask('disconnect'); assert.equal(await e.over, 0);
} finally { e.p.kill(); } }));

test('an editor is told why a program cannot be stepped through', () => inFolder({ 'Bad.thunder': 'Set x to y\n' }, (d) => {
  const sent = [], a = createAdapter((m) => sent.push(m)); a.receive({ type: 'request', seq: 1, command: 'launch', arguments: { program: join(d, 'Bad.thunder') } });
  assert.equal(sent[0].success, false); assert.match(sent[0].message, /Bad\.thunder, line 1: /); a.receive({ type: 'request', seq: 2, command: 'next' }); assert.match(sent[1].message, /No program is being debugged/);
  assert.ok(existsSync(d));
}));
