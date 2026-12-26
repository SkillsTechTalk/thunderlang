// The decisions on Thunder Core (CORE2-02, 03, 05, 09, 15, 19, 29, 33, 35, 39, and the smaller ones): each test names
// its decision. Programs run on every target installed here that the decision touches, and all must agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runWithEngine, testWithEngine } from '../src/core/engine.mjs';
import { stopChild } from './servers.mjs';
import { PY, GO, TS, RS, runPython, runCompiledTypeScript, runCompiledGo, runCompiledRust, runBoth, csharpAgrees } from './core-engines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const trim = (r) => ({ out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim(), status: r.status });
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 240000, env: { ...process.env, NO_COLOR: '1', ...env } });

const compiled = (src) => {
  const r = compileCore(src, { file: 'main.thunder' });
  assert.deepEqual(r.diagnostics, [], JSON.stringify(r.diagnostics));
  return [{ ...r, module: 'main' }];
};

/** The targets that keep stored lists: each run takes a compiled program and the folder it runs in. */
const STORE_TARGETS = {
  engine: (r, cwd) => trim(runWithEngine({ entry: r[0], cwd })),
  ...(PY.error ? {} : { python: (r, cwd) => trim(runPython(r, { cwd })) }),
  ...(TS.error ? {} : { typescript: (r, cwd) => runCompiledTypeScript(r, { cwd }) }),
  ...(GO.error ? {} : { go: (r, cwd) => runCompiledGo(r, { cwd }) }),
  ...(RS.error ? {} : { rust: (r, cwd) => runCompiledRust(r, { cwd }) }),
};

/** A program with stored lists, run in a new folder on every target: what it printed, and data/ after it. All the same. */
function stored(src, files = {}) {
  const results = compiled(src);
  let first = null;
  for (const [name, run] of Object.entries(STORE_TARGETS)) {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
    try {
      mkdirSync(join(dir, 'data'));
      for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, 'data', f), text);
      const got = run(results, dir);
      got.data = Object.fromEntries(readdirSync(join(dir, 'data')).sort().map((f) => [f, readFileSync(join(dir, 'data', f), 'utf8')]));
      if (first) assert.deepEqual(got, first.got, `${name} and ${first.name} differ`);
      else first = { name, got };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return first.got;
}
const json = (x) => `${JSON.stringify(x, null, 2)}\n`;

const problems = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics.map((d) => `${d.code} ${d.line}`);
const problem = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0];
const PAYMENT = 'A Payment is one of:\n  Paid with amount as money\n  Open\n';

// ── 02 and 03: which alternative a value of no known kind is ─────────────────────────────────────────────────────

test('CORE2-02: "Depending on" a value of no known kind is refused, and says how to fix it', () => {
  const src = `${PAYMENT}To f:\n  Receive p\n  Depending on p:\n    Paid:\n      say "paid"\n    Open:\n      say "open"\nf with a paid Payment with amount $4\n`;
  const d = problem(src);
  assert.deepEqual([d.code, d.line, d.message, d.hint], ['TC305', 6, '"Depending on p" chooses by the alternative p is, but the kind of p is not known here.', 'Give p a kind: Receive p as Payment.']);
  assert.equal(runBoth(src.replace('Receive p', 'Receive p as Payment')).out, 'paid');
  const entry = problem(`${PAYMENT}Set m to an empty map\nSet m at "k" to an open Payment\nSet w to m at "k"\nDepending on w:\n  Paid:\n    say "paid"\n  Open:\n    say "open"\n`);
  assert.deepEqual([entry.code, entry.line, entry.hint], ['TC305', 7, 'Give it to a function that receives it with a kind: Receive w as Payment.']);
  // A field of an input of no kind, and two data types with the same alternatives: the kind is not guessed.
  assert.equal(problem(`${PAYMENT}To f:\n  Receive o\n  Depending on o's payment:\n    Paid:\n      say "paid"\n    Otherwise:\n      say "open"\n`).hint, 'Give o a kind: Receive o as <its kind>.');
  assert.equal(problem(`${PAYMENT}A Bill is one of:\n  Paid\n  Open\nTo f:\n  Receive p\n  Depending on p:\n    Paid:\n      say "paid"\n    Open:\n      say "open"\n`).hint, 'Give p a kind: Receive p as <the data type>.');
});

test('CORE2-03: "If x is <alternative>" on a value of no known kind is refused', () => {
  const src = `${PAYMENT}To f:\n  Receive p\n  If p is paid:\n    say "paid"\n  say "end"\nf with a paid Payment with amount $4\n`;
  const d = problem(src);
  assert.deepEqual([d.code, d.line, d.message, d.hint], ['TC305', 6, '"is paid" asks which alternative p is, but the kind of p is not known here.', 'Give p a kind: Receive p as Payment.']);
  assert.equal(runBoth(src.replace('Receive p', 'Receive p as Payment')).out, 'paid\nend');
  assert.deepEqual(problems(src.replace('p is paid', 'p is not paid')), ['TC305 6']);
  assert.deepEqual(problems(`${PAYMENT}To f:\n  Receive xs as list\n  Give xs where it is paid\n`), ['TC305 6']);
  assert.deepEqual(problems(`${PAYMENT}To f:\n  Receive p\n  Give p\nTest "t":\n  Expect f with 1 to be paid\n`).length, 1);
});

test('CORE2-03: a comparison with a value, and a value whose kind is known, are not touched', () => {
  // "paid" and "open" are values here: ordinary comparisons, with a value of no known kind.
  const r = runBoth(`${PAYMENT}To same:\n  Receive p and paid\n  If p is paid:\n    Give "same"\n  Give "other"\nSet open to 3\nsay same with 1, 1\nsay same with 1, 2\nsay same with open, 3\nTo g:\n  Receive q\n  Set open to 4\n  When q is open:\n    Give "four"\n  Give "not four"\nsay g with 4\n`);
  assert.equal(r.out, 'same\nother\nsame\nfour');
  // Known from a field, an item of a list, and what a function gives.
  assert.equal(runBoth(`${PAYMENT}An Order has:\n  Pay is Payment\nTo made:\n  Give a paid Payment with amount $1\nSet o to an Order with pay (an open Payment)\nWhen o's pay is open:\n  say "field"\nFor each p in [made, an open Payment]:\n  If p is paid:\n    say p's amount\nsay the count of ([made] where it is paid)\n`).out, 'field\n$1.00\n1');
});

test('CORE2-02, 03: a value that is a hole, or already reported, is not reported again', () => {
  const r = compileCore(`${PAYMENT}Set p to ?\nDepending on p:\n  Paid:\n    say "paid"\n  Open:\n    say "open"\nIf p is paid:\n  say "paid"\n`, { file: 'm.thunder' });
  assert.equal(r.draft, true, JSON.stringify(r.diagnostics));
  assert.deepEqual(problems(`${PAYMENT}Depending on nobody:\n  Paid:\n    say "paid"\n  Open:\n    say "open"\n`), ['TC201 4']);
});

// ── Answering requests (05, 09) ──────────────────────────────────────────────────────────────────────────────────

const WAYS = [['--engine', 'thunder'], ['--core', '--target', 'typescript'], ...(PY.error ? [] : [['--core']])];
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** A program answering requests in a folder of its own, stopped and removed afterwards whatever happens. */
async function serving(src, way, fn, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  writeFileSync(join(dir, 'main.thunder'), src);
  mkdirSync(join(dir, 'data'));
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, 'data', f), text);
  const port = await freePort();
  // A process group of its own, so the server a command started is always stopped with it.
  const child = spawn(process.execPath, [CLI, 'run', 'main.thunder', ...way, '--port', String(port)], { cwd: dir, env: { ...process.env, NO_COLOR: '1' }, detached: true });
  const end = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* it has ended */ } };
  process.on('exit', end);
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 600 && !log.includes('Thunder is answering') && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(log, /Thunder is answering/, `${way.join(' ')} did not start:\n${log}`);
    return await fn({ port, dir, log: () => log, child });
  } finally { await stopChild(child); end(); process.off('exit', end); child.stdout.destroy(); child.stderr.destroy(); rmSync(dir, { recursive: true, force: true }); }
}

/** One request written by hand, so any bytes can be sent: 'status body'. Fails when there is no answer in 20 seconds. */
const asking = (port, method, path, body = null, headers = null) => new Promise((ok, no) => {
  const s = connect(port, '127.0.0.1');
  const bytes = body === null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
  let got = Buffer.alloc(0);
  const late = setTimeout(() => { s.destroy(); no(new Error(`${method} ${path}: no answer`)); }, 20000);
  s.on('data', (d) => { got = Buffer.concat([got, d]); });
  s.on('error', (e) => { clearTimeout(late); no(e); });
  s.on('close', () => { clearTimeout(late); const text = got.toString('utf8'); ok(`${text.split(' ')[1]} ${text.slice(text.indexOf('\r\n\r\n') + 4)}`); });
  s.write(`${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${headers ?? (body === null ? '' : `Content-Length: ${bytes.length}\r\n`)}\r\n`);
  s.write(bytes);
});

/** The same requests on every way to serve: the answers, and data/habits.json, which must be the same. */
async function answers(src, requests, files = {}) {
  let first = null;
  for (const way of WAYS) {
    const got = await serving(src, way, async ({ port, dir }) => {
      const out = [];
      for (const q of requests) out.push(await asking(port, ...q));
      const file = join(dir, 'data', 'habits.json');
      return { out, saved: existsSync(file) ? readFileSync(file, 'utf8') : null };
    }, files);
    if (first) assert.deepEqual(got, first.got, `${way.join(' ')} and ${first.way.join(' ')} differ`);
    else first = { way, got };
  }
  return first.got;
}

/** A program's tests on every target that runs them: what they print, the same everywhere. */
const tested = (src) => {
  const results = compiled(src).map((r) => ({ ...r, kind: 'src' }));
  const ways = { engine: trim(testWithEngine({ results })), ...(TS.error ? {} : { typescript: runCompiledTypeScript(results, { tests: true }) }), ...(PY.error ? {} : { python: trim(runPython(results, { tests: true })) }) };
  for (const [name, got] of Object.entries(ways)) assert.deepEqual(got, ways.engine, name);
  return ways.engine;
};

test('CORE2-05: when two endpoints fit a request, literal parts win, then the first one written, in tests and servers', { timeout: 180000, skip: TS.error ?? false }, async () => {
  const one = (path, says) => `When someone calls GET ${path}:\n${[...path.matchAll(/\{(\w+)\}/g)].map((m) => `  Receive ${m[1]} as text\n`).join('')}  Give "${says}"\n`;
  const ENDPOINTS = [one('/a/new', 'new'), one('/a/{x}', 'item {x}'), one('/{k}/new', '{k} new'), one('/b/{x}/c', 'b {x} c'), one('/b/c/{y}', 'b c {y}'), 'When someone calls POST /a/{x}:\n  Receive x as text\n  Give "post {x}"\n'];
  const want = [['/a/new', 'new'], ['/a/1', 'item 1'], ['/z/new', 'z new'], ['/b/c/c', 'b c c'], ['/b/d/c', 'b d c']];
  for (const order of [ENDPOINTS, [...ENDPOINTS].reverse()]) {
    const src = order.join('');
    const r = await answers(src, [...want.map(([p]) => ['GET', p]), ['POST', '/a/new']]);
    assert.deepEqual(r.out, [...want.map(([, says]) => `200 "${says}"`), '200 "post new"']);
    const t = tested(`${src}Test "the same":\n${want.map(([p, says]) => `  Expect calling GET ${p} to be "${says}"\n`).join('')}`);
    assert.equal(t.status, 0, t.out);
  }
});

// ── 15: an either/or value that is set ───────────────────────────────────────────────────────────────────────────

test('CORE2-15: Set forgets which alternative a value is, so its fields are checked again', () => {
  const f = (body) => `${PAYMENT}To f:\n  Receive p as Payment and xs as list of Payment and n as number\n${body}`;
  const paid = (lines) => f(`  Depending on p:\n    Paid:\n${lines.map((l) => `      ${l}\n`).join('')}    Open:\n      Give "open"\n  Give "end"\n`);
  const AGAIN = 'Set p to an open Payment';
  const refused = { 'after Set': [AGAIN, 'Give p\'s amount'],
    'after Set in a branch that goes on': ['When n is 1:', `  ${AGAIN}`, 'Give p\'s amount'],
    'in the next round of a loop': ['For each x in xs:', '  say p\'s amount', `  ${AGAIN}`],
    'in the condition of a loop': ['Repeat while p\'s amount is more than $1:', `  ${AGAIN}`],
    'the name a loop goes through with': ['For each p in xs:', '  say p\'s amount'],
    'after a loop with that name': ['For each p in xs:', '  say n', 'Give p\'s amount'],
    'in If this fails, after a block that set it': ['When n is 1:', `  ${AGAIN}`, '  say 1 / 0', 'If this fails:', '  say p\'s amount'] };
  for (const [what, lines] of Object.entries(refused)) {
    const got = compileCore(paid(lines), { file: 'm.thunder' }).diagnostics;
    assert.deepEqual(got.map((d) => d.code), ['TC216'], `${what}: ${JSON.stringify(got)}`);
    assert.match(got[0].message, /Only a paid Payment has an amount, and here it could be any of them\./);
    assert.match(got[0].hint, /Check which it is first/);
  }
  assert.deepEqual(problems(f(`  If p is paid:\n    ${AGAIN}\n    Give p's amount\n  Give 1\n`)), ['TC216 8']);
  // Still known: before the Set, in the other branch, where the branch that set it gave or stopped, in a round that
  // gave, when the Set failed, and once it is checked again.
  for (const lines of [['say p\'s amount', AGAIN], ['When n is 1:', `  ${AGAIN}`, 'Otherwise:', '  say p\'s amount'],
    ['When n is 1:', `  ${AGAIN}`, '  Give "{p}"', 'Give p\'s amount'], ['When n is 1:', `  ${AGAIN}`, '  Stop with "no"', 'Give p\'s amount'],
    ['For each x in xs:', '  say p\'s amount', '  When n is 1:', `    ${AGAIN}`, '    Give "{p}"', 'Give p\'s amount'],
    ['Set p to xs at 1', 'If this fails:', '  Give p\'s amount'], [AGAIN, 'If p is paid:', '  Give p\'s amount'],
    ['Set p to a paid Payment with amount (p\'s amount + $1)'], ['Set p\'s amount to $9', 'Give p\'s amount'],
    ['Depending on p:', '  Paid:', `    ${AGAIN}`, '    Give "x"', '  Open:', '    Give "y"'], ['For each x in xs:', '  say x', 'Give p\'s amount']]) {
    assert.deepEqual(problems(paid(lines)), [], lines.join(' / '));
  }
  assert.equal(runBoth(`${paid([AGAIN, 'If p is paid:', '  Give p\'s amount', 'Give "now open"'])}say f with a paid Payment with amount $1, [a paid Payment with amount $2], 1\n`).out, 'now open');
});

// ── 29: dates written in a program ───────────────────────────────────────────────────────────────────────────────

test('CORE2-29: a date in a program that is not a date is refused before it runs', () => {
  for (const bad of ['2024-02-30', '2023-02-29', '2024-13-01', '2024-00-10', '2024-W01-1', ' 2024-01-02 ', '2024-1-2', '0000-01-01', 'soon', '', '2024-01-02T00:00']) {
    const d = problem(`When 1 is 2:\n  say date "${bad}"\n`);
    assert.deepEqual([d?.code, d?.line, d?.message], ['TC305', 2, `"${bad}" is not a date.`], bad);
  }
  assert.match(problem('Set day to 1\nsay date "2024-01-{day}"\n').hint, /put the text in parentheses: \("2026-01-\{day\}" as date\)/);
  assert.deepEqual(problems('When someone calls GET /on/{d}:\n  Receive d as date\n  Give d\nTest "t":\n  Expect calling GET /on/2024-02-30 to be date "2024-02-29"\n'), ['TC305 5']);
  assert.equal(runBoth('say date "2024-02-29"\nsay date "20240229"\nsay date "2024-0229"\nsay "2024-02-30" as date\nIf this fails:\n  say error\n').out, '2024-02-29\n2024-02-29\n2024-02-29\nthe text "2024-02-30" is not a date (write it as YYYY-MM-DD).');
});

// ── 39: a record named like a kind ───────────────────────────────────────────────────────────────────────────────

test('CORE2-39: a record or data type named like a kind of value is refused where it is defined', () => {
  for (const name of ['Date', 'Text', 'Texts', 'Number', 'Numbers', 'Whole Number', 'Integer', 'Money', 'List', 'Map', 'Optional', 'date']) {
    const d = problem(`A ${name} has:\n  Y is number\nsay 1\n`);
    assert.deepEqual([d?.code, d?.line, d?.message], ['TC203', 1, `"${name}" is already the name of a kind of value, so a record or data type can't be called that.`], name);
    assert.deepEqual(problems(`A ${name} is one of:\n  Y\n  Z\n`), ['TC203 1'], name);
  }
  for (const name of ['Dates', 'Lists', 'Record', 'Value', 'Holiday Date']) assert.equal(runBoth(`A ${name} has:\n  Y is number\nTo f:\n  Receive d as ${name}\n  Give d's y\nsay f with (a ${name} with y 1)\n`).out, '1', name);
});

// ── The smaller ones: GET with a value, a path that repeats a name ───────────────────────────────────────────────

test('GET with a value is refused before it runs', () => {
  const d = problem('Set r to the answer from GET "http://127.0.0.1:1/x" with 5\n');
  assert.deepEqual([d?.code, d?.line, d?.message], ['TC112', 1, 'A call with GET sends no value, so it can\'t have "with".']);
  assert.deepEqual(problems('A R has:\n  N is number\nsay the answer from GET "http://127.0.0.1:1/x" with [1] as R\n'), ['TC112 3']);
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.deepEqual(problems(`say the answer from ${m} "http://127.0.0.1:1/x" with 5\n`), [], m);
});

test('a path that has the same {name} twice is refused, and one with ? or # is not', () => {
  const at = (path) => `When someone calls GET ${path}:\n  Receive x\n  Give x\n`;
  const d = problem(at('/d/{x}/{x}'));
  assert.deepEqual([d?.code, d?.line, d?.message], ['TC203', 1, 'The path has {x} twice, so it would have two values.']);
  assert.deepEqual(problems(at('/d/{x}/{X}')), ['TC203 1']);
  for (const path of ['/d/{x}/x', '/q/{x}?y=1']) assert.deepEqual(problems(at(path)), [], path);
});

// ── 33: a Never rule on the name a For each counts with ──────────────────────────────────────────────────────────

test('CORE2-33: a Never rule on the name a For each counts with is checked on each step, on every target', () => {
  const r = runBoth(`Never allow total to be more than 10
To tries:
  Receive xs as list
  For each total in xs:
    say "try {total}"
  Give "tried"
Set total to 5
For each total from 8 to 12:
  say total
If this fails:
  say "! {error}"
say total
For each total in [3, 20]:
  say total
If this fails:
  say "! {error}"
say total
Set m to an empty map
Set m at 4 to "a"
Set m at 40 to "b"
Set n to an empty map
Set n at "x" to 2
Set n at "y" to 30
For each total and v in m:
  say "{total} {v}"
If this fails:
  say "! {error}"
Set total to 1
For each k and total in (n sorted by key):
  say "{k} {total}"
If this fails:
  say "! {error}"
say tries with [1, 2]
say tries with [7, 11, 1]
`);
  const why = (n) => `! Never allow total to be more than 10 (the rule on line 1), but the value is ${n}.`;
  assert.deepEqual(r.out.split('\n'), ['8', '9', '10', why(11), '10', '3', why(20), '3', '4 a', why(40), 'x 2', why(30), 'try 1', 'try 2', 'tried', 'try 7']);
  assert.match(r.err, /^main\.thunder, line 4 \(reached from line \d+\): Never allow total to be more than 10 \(the rule on line 1\), but the value is 11\.  \[TC504\]$/);
});

test('CORE2-33: a name the program calls "new total" is not changed by the check of total', () => {
  assert.equal(runBoth('Never allow total to be more than 10\nSet new total to 1\nSet total to 5\nFor each total from 2 to 3:\n  say total\nsay new total\n').out, '2\n3\n1');
});

// ── 19: stored lists between Test blocks ─────────────────────────────────────────────────────────────────────────

/** Results' tests on every target that keeps stored lists: what they print, the same everywhere. */
const storeTests = (results) => {
  const ways = { engine: trim(testWithEngine({ results })), ...(PY.error ? {} : { python: trim(runPython(results, { tests: true })) }), ...(TS.error ? {} : { typescript: runCompiledTypeScript(results, { tests: true }) }), ...(GO.error ? {} : { go: runCompiledGo(results, { tests: true }) }), ...(RS.error ? {} : { rust: runCompiledRust(results, { tests: true }) }) };
  for (const [name, got] of Object.entries(ways)) assert.deepEqual(got, ways.engine, name);
  return ways.engine;
};

test('CORE2-19: stored lists are empty at the start of each Test, on every target that has them', () => {
  const src = 'A Habit has:\n  Name is text\nStore habits as a list of Habit\nTo start:\n  Receive name\n  Add a Habit with name name to habits\n  Give the count of habits\n';
  const two = 'Test "one":\n  Expect start with "a" to be 1\n  Expect start with "b" to be 2\nTest "stops":\n  Expect start with "a" to be 1\n  Expect 1 to be 2\nTest "two":\n  Expect habits to be empty\n  Expect start with "a" to be 1\n';
  const r = storeTests(compiled(src + two).map((x) => ({ ...x, kind: 'src' })));
  assert.match(r.out, /^PASS  one[^]*FAIL  stops[^]*PASS  two[^]*3 tests: 2 passed, 1 failed$/);
  // In a project, a test file sees the stored lists of src/.
  const main = { ...compileCore(`${src}Test "in src":\n  Expect start with "a" to be 1\n`, { file: 'src/main.thunder' }), module: 'main', kind: 'src' };
  const tests = { ...compileCore(two.replace('Test "stops":\n  Expect start with "a" to be 1\n  Expect 1 to be 2\n', '').replace('  Expect habits to be empty\n', ''), { file: 'tests/t.thunder', imported: [main], srcModules: ['main'] }), module: 't', kind: 'test' };
  assert.deepEqual(tests.diagnostics, []);
  assert.match(storeTests([main, tests]).out, /3 tests: 3 passed, 0 failed$/);
});

const ROLLBACK = `A Habit has:
  Name is text
  Streak is whole number
  Never allow streak to be more than 100
A Mark has:
  N is whole number
Store habits as a list of Habit
Store marks as a list of Mark
When someone calls GET /habits:
  Give habits
When someone calls GET /marks:
  Give marks
When someone calls POST /good:
  Receive name as text
  Add a Habit with name name and streak 0 to habits
  Give the count of habits with status 201
When someone calls POST /half:
  Receive how as text
  Set h to habits at 1
  Set h's streak to h's streak + 1
  Set h's name to "changed"
  Remove (habits at 2) from habits
  Add a Habit with name "half" and streak 5 to habits
  Sort habits by streak descending
  Add a Mark with n 1 to marks
  When how is "stop":
    Stop with "halfway" and status 409
  When how is "rule":
    Set h's streak to 101
  When how is "fail":
    Give 1 / (the count of marks - 1)
  When how is "deep":
    Add (nothing) to habits
  When how is "answer":
    Set m to an empty map
    Set m at 5 to 1
    Give m
  Give "done"
`;

test('CORE2-09: a request that does not finish well puts stored lists and their records back, and saves nothing', { timeout: 180000, skip: TS.error ?? false }, async () => {
  const start = [{ name: 'a', streak: 1 }, { name: 'b', streak: 2 }];
  const all = '200 [{"name":"a","streak":1},{"name":"b","streak":2}]';
  const bad = [['stop', /^409 .*halfway/], ['rule', /^422 .*Never allow streak/], ['fail', /^500 .*divided by zero/], ['answer', /^500 .*keys are text/], ['deep', /^500 .*habits\.json, item \d/]];
  const requests = bad.flatMap(([how]) => [['POST', '/half', JSON.stringify({ how })], ['GET', '/habits'], ['GET', '/marks']]);
  for (const r of [await answers(ROLLBACK, requests, { 'habits.json': json(start) })]) {
    bad.forEach(([how, want], i) => {
      assert.match(r.out[i * 3], want, how);
      assert.deepEqual(r.out.slice(i * 3 + 1, i * 3 + 3), [all, '200 []'], how);
    });
    assert.deepEqual(JSON.parse(r.saved), start);
  }
  // One that finishes well keeps its changes, also after one that did not.
  const ok = await answers(ROLLBACK, [['POST', '/half', '{"how":"stop"}'], ['POST', '/half', '{"how":"well"}'], ['POST', '/good', '{"name":"c"}'], ['POST', '/good', '{"n":1}'], ['POST', '/half', '{"how":"rule"}'], ['GET', '/marks']], { 'habits.json': json(start) });
  assert.deepEqual(ok.out.map((x) => x.slice(0, 3)), ['409', '200', '201', '400', '422', '200']);
  assert.equal(ok.out[5], '200 [{"n":1}]');
  assert.deepEqual(JSON.parse(ok.saved), [{ name: 'half', streak: 5 }, { name: 'changed', streak: 2 }, { name: 'c', streak: 0 }]);
});

test('CORE2-09: calling an endpoint in a test puts stored lists back the same way', () => {
  const r = tested(`${ROLLBACK}Test "put back":
  Expect calling POST /good with name "a" to be 1
  Expect calling POST /good with name "b" to be 2
  Expect calling POST /half with how "stop" to fail with "halfway"
  Expect the count of habits to be 2
  Expect marks to be empty
  Set first to habits at 1
  Expect first's name to be "a"
  Expect calling POST /half with how "well" to be "done"
  Expect the count of marks to be 1
`);
  assert.equal(r.status, 0, r.out);
});

// ── 35: fields in a stored file that the record does not have ────────────────────────────────────────────────────

test('CORE2-35: fields in a stored file that the record does not have are kept in the file, the same on every target', () => {
  const HABIT = 'A Habit has:\n  Name is text\n  Streak is whole number\n  Note is optional text\nStore habits as a list of Habit\n';
  const text = '[{"extra":"kept \\u00e9\\ud83d\\ude00 \\"q\\" \\u0001/\\n","name":"a","2":[1, 2.50, 1e5, 12345678901234567890, true, null, {}, [], {"b":[{"1":-0.0}], "a":"x"}],"streak":1,"__proto__":{"z":1}},{"name":"b","streak":2},{"streak":3,"name":"c","old name":null}]';
  const changed = `${HABIT}Set one to habits at 1\nSet one's streak to one's streak + 1\nAdd a Habit with name "new" and streak 0 to habits\nRemove habits at 2 from habits\nSort habits by streak descending\nsay one\nsay one is (a Habit with name "a" and streak 2)\n`;
  const r = stored(changed, { 'habits.json': text });
  assert.deepEqual([r.out, r.err], ['Habit(name: a, streak: 2, note: nothing)\nyes', '']);
  const row = (name, streak, rest = '') => `  {\n    "name": "${name}",\n    "streak": ${streak},\n    "note": null${rest}\n  }`;
  const extra = ',\n    "extra": "kept \u00e9\u{1f600} \\"q\\" \\u0001/\\n",\n    "2": [\n      1,\n      2.50,\n      1E+5,\n      12345678901234567890,\n      true,\n      null,\n      {},\n      [],\n      {\n        "b": [\n          {\n            "1": -0.0\n          }\n        ],\n        "a": "x"\n      }\n    ],\n    "__proto__": {\n      "z": 1\n    }';
  assert.equal(r.data['habits.json'], `[\n${row('c', 3, ',\n    "old name": null')},\n${row('a', 2, extra)},\n${row('new', 0)}\n]\n`);
  // Saved again unchanged, the file is the same, byte for byte.
  assert.deepEqual(stored(`${HABIT}say 1\n`, r.data).data, r.data);
  // A field the record gets later is the record's again, and a replaced record is a new one.
  assert.match(stored(HABIT.replace('  Note is', '  Extra is optional text\n  Note is') + 'Set one to habits at 2\nsay one\'s extra\n', r.data).out, /^kept /);
  assert.deepEqual(JSON.parse(stored(`${HABIT}Set habits at 1 to a Habit with name "z" and streak 1\n`, r.data).data['habits.json'])[0], { name: 'z', streak: 1, note: null });
});

test('CORE2-35: a record with such fields, moved to another stored list, keeps them, and either/or records do too', () => {
  const src = 'A Note is one of:\n  Plain with body as text\n  Empty\nStore notes as a list of Note\nStore archive as a list of Note\nAdd the first of notes to archive\nRemove the first of notes from notes\nsay notes\n';
  const r = stored(src, { 'notes.json': '[{"which":"plain","body":"a","tag":"t"},{"which":"empty","body":null,"tag":"u"}]' });
  assert.deepEqual([JSON.parse(r.data['archive.json']), JSON.parse(r.data['notes.json'])], [[{ which: 'plain', body: 'a', tag: 't' }], [{ which: 'empty', body: null, tag: 'u' }]], r.err);
});

test('CORE2-35: a server keeps such fields and does not send them', { timeout: 180000, skip: TS.error ?? false }, async () => {
  const src = 'A Habit has:\n  Name is text\nStore habits as a list of Habit\nWhen someone calls GET /habits:\n  Give habits\nWhen someone calls POST /habits:\n  Receive name as text\n  Set h to habits at 1\n  Set h\'s name to name\n  When name is "no":\n    Stop with "no"\n  Give h\n';
  const r = await answers(src, [['POST', '/habits', '{"name":"b","x":1}'], ['POST', '/habits', '{"name":"no"}'], ['GET', '/habits']], { 'habits.json': '[{"name":"a","old":{"k":[1]}}]' });
  assert.deepEqual(r.out, ['200 {"name":"b"}', '400 {"problem":"no"}', '200 [{"name":"b"}]']);
  assert.deepEqual(JSON.parse(r.saved), [{ name: 'b', old: { k: [1] } }]);
});

csharpAgrees(test);
