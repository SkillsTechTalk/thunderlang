// Findings of the second review of Thunder Core (CORE2-01 to 43): each test names its finding. Programs run on every
// target installed here that can run them, and all must give the same result.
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
import { typescriptDiagnostics } from '../src/core/typescript-run.mjs';
import { goDiagnostics } from '../src/core/go-run.mjs';
import { javaDiagnostics } from '../src/core/java-run.mjs';
import { rustDiagnostics } from '../src/core/rust-run.mjs';
import { csharpDiagnostics } from '../src/core/csharp-run.mjs';
import { stopChild } from './servers.mjs';
import { templateOf } from '../src/template.mjs';
import { PY, GO, TS, CS, runPython, runCompiledTypeScript, runCompiledGo, runBoth, csharpAgrees } from './core-engines.mjs';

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

// ── Stored lists and data (01, 10, 11, 17, 18) ───────────────────────────────────────────────────────────────────

const BILLS = 'A Bill has:\n  Amount is money\nStore bills as a list of Bill\n';

test('CORE2-01: saved money of $1,000 or more is the exact amount, and is read again', () => {
  const r = stored(`${BILLS}Add a Bill with amount $1500 to bills\nAdd a Bill with amount -$1234567.005 to bills\nsay bills\n`);
  assert.equal(r.err, '');
  assert.deepEqual(JSON.parse(r.data['bills.json']), [{ amount: '1500.00' }, { amount: '-1234567.005' }]);
  const again = stored(`${BILLS}say bills\n`, r.data);
  assert.equal(again.out, '[Bill(amount: $1,500.00), Bill(amount: -$1,234,567.005)]');
  assert.deepEqual(again.data, r.data);
});

test('CORE2-01: a file saved by 2.0.0, with commas in its money, loads and is saved without them', () => {
  const r = stored(`${BILLS}say bills\n`, { 'bills.json': json([{ amount: '1,500.00' }, { amount: '-12,345,678.005' }, { amount: '2.50' }]) });
  assert.deepEqual([r.out, r.err], ['[Bill(amount: $1,500.00), Bill(amount: -$12,345,678.005), Bill(amount: $2.50)]', '']);
  assert.deepEqual(JSON.parse(r.data['bills.json']), [{ amount: '1500.00' }, { amount: '-12345678.005' }, { amount: '2.50' }]);
  for (const bad of ['1,5.00', '15,00.00', ',500.00', '1500,000.00', 'NaN', 'Infinity', '1e9999999999']) {
    assert.match(stored(`${BILLS}say bills\n`, { 'bills.json': json([{ amount: bad }]) }).err, /"amount" should be money, but the file has/, bad);
  }
});

const THINGS = 'A Thing has:\n  W is whole number\n  N is number\n  D is optional date\nStore things as a list of Thing\nsay things\n';
const thing = (text) => stored(THINGS, { 'things.json': `[{"w": 1, "n": 1, "d": null, ${text}}]` });

test('CORE2-10: whole numbers of any size are read from a stored file exactly', () => {
  assert.match(thing('"w": 12345678901234567890').out, /w: 12345678901234567890,/);
  const r = thing('"w": 9007199254740993');
  assert.match(r.out, /w: 9007199254740993,/);
  assert.match(r.data['things.json'], /"w": "9007199254740993"/);
});

test('CORE2-11: a JSON number is read exactly where a number is expected', () => {
  assert.match(thing('"n": 0.92').out, /n: 0.92,/);
  assert.match(thing('"n": 0.1000000000000000000000000001').out, /n: 0.1000000000000000000000000001,/);
  assert.match(thing('"n": 1e21, "w": 1.0').out, /w: 1, n: 1000000000000000000000,/);
  assert.match(thing('"w": 1.5').err, /"w" should be a whole number, but the file has 1.5\./);
  assert.match(thing('"n": true').err, /"n" should be a number, but the file has true\./);
});

test('CORE2-06, 08, 25: numbers and dates no target can work with are refused in a file, the same way', () => {
  for (const bad of ['"n": "NaN"', '"n": "Infinity"', '"n": "1e999999999"', '"w": "٣"', '"d": "2026-W01-1"', '"d": "2026-02-30"']) assert.match(thing(bad).err, /should be .*, but the file has/, bad);
  assert.match(thing('"n": NaN').err, /is not a list Thunder can read \(Expecting value \(line 1, column 35\)\)/);
  assert.match(thing(`"x": ${'['.repeat(501)}${']'.repeat(501)}`).err, /is not a list Thunder can read \(it is nested too deeply\)/);
  assert.match(thing('"n": 1e999999999').err, /is not a list Thunder can read \(a number is too large\)/);
});

const NOTES = 'A Note is one of:\n  Plain with body as text and cost as number\n  Extra with tip as optional text\n  Empty\nStore notes as a list of Note\nsay notes\n';
const note = (n) => stored(NOTES, { 'notes.json': json([{ which: 'empty', body: null, cost: null, tip: null }, n]) });

test('CORE2-17: a stored either/or value must be one of its alternatives, with that alternative\'s fields', () => {
  assert.match(note({ which: 'nope', body: 'a', cost: '1' }).err, /data\/notes\.json, item 2, "which" should be plain or extra or empty, but the file has "nope"\.  \[TC509\]/);
  assert.match(note({ which: 'plain', body: null, cost: '1', tip: null }).err, /data\/notes\.json, item 2 is plain, so it needs "body"\.  \[TC509\]/);
  assert.equal(note({ which: 'plain', body: 'a', cost: '1', tip: null }).err, '');
  assert.equal(note({ which: 'extra', body: null, cost: null, tip: null }).err, '');
});

const WRONG = 'A First has:\n  N is whole number\nA Second has:\n  N is whole number\n  T is text\nStore firsts as a list of First\nStore seconds as a list of Second\nTo pass:\n  Receive v\n  Give v\n';

test('CORE2-18: a value that does not fit its stored field stops the save, and no list is saved', () => {
  const before = { 'firsts.json': json([{ n: 7 }]) };
  for (const [n, t, words] of [['1.5', '"a"', /data\/seconds\.json, item 1, "n" should be a whole number, but it is the number 1\.5\.  \[TC509\]/],
    ['"abc"', '"a"', /"n" should be a whole number, but it is the text "abc"\./], ['nothing', '"a"', /"n" should be a whole number, but it is nothing\./], ['1', '5', /"t" should be text, but it is the number 5\./]]) {
    const r = stored(`${WRONG}Add a First with n 1 to firsts\nAdd a Second with n (pass with ${n}) and t (pass with ${t}) to seconds\nsay "done"\n`, before);
    assert.match(r.err, words);
    assert.match(r.err, /^main\.thunder, line 7:/);
    assert.deepEqual([r.out, r.status, r.data], ['done', 1, before]);
  }
  const ok = stored(`${WRONG}Add a Second with n (pass with 6 / 2) and t "a" to seconds\n`);
  assert.deepEqual(JSON.parse(ok.data['seconds.json']), [{ n: 3, t: 'a' }]);
});

// ── Answering requests (06, 07, 08, 10, 11, 21, 23, 24, 25, 36) ──────────────────────────────────────────────────

const WAYS = [['--engine', 'thunder'], ['--core', '--target', 'typescript'], ...(PY.error ? [] : [['--core']])];
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** A program answering requests in a folder of its own, stopped and removed afterwards whatever happens. */
async function serving(src, way, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  writeFileSync(join(dir, 'main.thunder'), src);
  const port = await freePort();
  const child = spawn(process.execPath, [CLI, 'run', 'main.thunder', ...way, '--port', String(port)], { cwd: dir, env: { ...process.env, NO_COLOR: '1' } });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 600 && !log.includes('Thunder is answering') && child.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(log, /Thunder is answering/, `${way.join(' ')} did not start:\n${log}`);
    return await fn({ port, dir, log: () => log, child });
  } finally { await stopChild(child); rmSync(dir, { recursive: true, force: true }); }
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

/** The same requests on every way to serve: the answers, which must be the same. */
async function answers(src, requests) {
  let first = null;
  for (const way of WAYS) {
    const got = await serving(src, way, async ({ port, dir }) => {
      const out = [];
      for (const q of requests) out.push(await asking(port, ...q));
      const file = join(dir, 'data', 'habits.json');
      return { out, saved: existsSync(file) ? readFileSync(file, 'utf8') : null };
    });
    if (first) assert.deepEqual(got, first.got, `${way.join(' ')} and ${first.way.join(' ')} differ`);
    else first = { way, got };
  }
  return first.got;
}

const HABITS = `A Habit has:
  Name is text
  Streak is whole number
  Cost is optional money
  Rate is optional number
Store habits as a list of Habit
To deep:
  Receive n as whole number
  When n is 0:
    Give 0
  Give 1 + (deep with n - 1)
When someone calls GET /habits:
  Give habits
When someone calls GET /habits/{wanted}:
  Receive wanted as text
  Give "one: {wanted}"
When someone calls GET /caf\u00e9:
  Give "coffee"
When someone calls POST /habits:
  Receive name as text and streak as whole number and cost as optional money and rate as optional number
  Add a Habit with name name and streak streak and cost cost and rate rate to habits
  Give the last of habits with status 201
When someone calls GET /echo:
  Receive t as optional text and n as optional number and b as optional yes/no and d as optional date and m as optional money
  Give "{t} {n} {b} {d} {m}"
When someone calls GET /deep:
  Receive n as whole number
  Give deep with n
`;
const post = (body) => ['POST', '/habits', body];

test('CORE2-06, 08, 10, 11, 25: a request\'s values are read the same way everywhere, and a bad one never breaks the server', { timeout: 180000 }, async () => {
  const requests = [
    [post('{"name":"x","streak":1,"cost":"NaN"}'), /^400 .*\\"cost\\" should be money, but the request has \\"NaN\\"/],
    [post('{"name":"x","streak":1,"rate":"Infinity"}'), /^400 /],
    [post('{"name":"x","streak":NaN}'), /^400 .*not JSON/],
    [post('{"name":"x","streak":1,"rate":1e999999999}'), /^400 /],
    [post('{"name":"x","streak":1,"rate":1e99999}'), /^400 /],
    [post('{"name":"\\ud800","streak":1}'), /^400 /],
    [post(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x7d])), /^400 .*not JSON/],
    [post('\ufeff{"name":"x","streak":1}'), /^400 .*not JSON/],
    [post('{"name":"x","streak":"\u00e9"}'), /^400 .*has \\"\u00e9\\"/],
    [post('{"name":"x","streak":"\u0663"}'), /^400 /],
    [post('{"name":"x","streak":true}'), /^400 /],
    [post('{"name":"x","streak":1,"cost":"1,500.00"}'), /^400 /],
    [post('[1]'), /^400 /],
    [post(`{"name":"x","streak":1,"x":${'['.repeat(100000)}${']'.repeat(100000)}}`), /^400 .*not JSON/],
    [post('{"name":"w","streak":1.0,"cost":1500,"rate":1.5}'), /^201 \{"name":"w","streak":1,"cost":"1500\.00","rate":"1\.5"\}$/],
    [post('{"name":"big","streak":12345678901234567890,"rate":0.1000000000000000000000000001}'), /"streak":"12345678901234567890".*"rate":"0\.1000000000000000000000000001"/],
    [post('{"name":"two","streak":9007199254740993,"rate":1e21}'), /"streak":"9007199254740993".*"rate":"1000000000000000000000"/],
    [['GET', '/echo?n=1e999999999'], /^400 /],
    [['GET', '/echo?n=1e9999999999999999999999'], /^400 /],
    [['GET', '/echo?n=Infinity'], /^400 /],
    [['GET', '/echo?n='], /^400 /],
    [['GET', '/echo?d=2026-W01-1'], /^400 /],
    [['GET', '/echo?t=a+b%20c&n=1.50&b=YES&d=2026-01-02&m=12.5'], /^200 "a b c 1\.5 yes 2026-01-02 \$12\.50"$/],
    [['GET', '/echo?t=%ff&t=%e9x'], /^200 /],
    [['GET', '/habits'], /^200 \[\{"name":"w",/],
  ];
  const r = await answers(HABITS, requests.map(([q]) => q));
  requests.forEach(([q, want], i) => assert.match(r.out[i], want, q.join(' ').slice(0, 100)));
  assert.equal(JSON.parse(r.saved).length, 3);
});

test('CORE2-07, 21, 25, 36: any address or method gets an answer, and the program keeps answering', { timeout: 180000 }, async () => {
  const requests = [
    [['GET', '/habits/%E0%A4%A'], /^400 .*can't be read/], [['GET', '/habits/%'], /^400 /], [['GET', '//'], /^404 /], [['GET', '//habits'], /^200 \[\]$/], [['GET', '/x/../habits'], /^404 /],
    [['GET', '/habits/a%2Fb%20%C3%A9'], /^200 "one: a\/b \u00e9"$/], [['GET', '/caf%C3%A9'], /^200 "coffee"$/], [['GET', 'http://x/habits'], /^200 \[\]$/],
    [['HEAD', '/habits'], /^405 $/], [['OPTIONS', '/habits'], /^405 \{"problem":"\/habits answers only GET, POST\."\}$/], [['TRACE', '/habits'], /^405 /], [['PATCH', '/nothing'], /^404 /],
    [['GET', '/deep?n=500'], /^200 500$/], [['GET', '/deep?n=990'], /^200 990$/], [['GET', '/deep?n=5000'], /^500 .*called itself too many times/], [['GET', '/habits'], /^200 \[\]$/],
  ];
  const r = await answers(HABITS, requests.map(([q]) => q));
  requests.forEach(([q, want], i) => assert.match(r.out[i], want, q.join(' ')));
});

test('CORE2-23: an idle connection or a wrong Content-Length does not stop the others, and a chunked body is read', { timeout: 180000 }, async () => {
  for (const way of WAYS) {
    await serving(HABITS, way, async ({ port }) => {
      const idle = [1, 2, 3].map(() => { const s = connect(port, '127.0.0.1'); s.on('error', () => {}); return s; });
      try {
        await new Promise((r) => setTimeout(r, 200));
        assert.equal(await asking(port, 'GET', '/habits'), '200 []', way.join(' '));
        for (const n of ['-1', 'abc']) assert.match(await asking(port, 'POST', '/habits', '', `Content-Length: ${n}\r\n`), /^400 /, `${way.join(' ')} ${n}`);
        assert.match(await asking(port, 'POST', '/habits', 'a\r\n{"name":"a\r\nd\r\n","streak":1}\r\n0\r\n\r\n', 'Transfer-Encoding: chunked\r\n'), /^201 |^400 /);
        const parts = ['{"name":"a"', ',"streak":1}'];
        const chunked = `${parts.map((p) => `${p.length.toString(16)}\r\n${p}\r\n`).join('')}0\r\n\r\n`;
        assert.match(await asking(port, 'POST', '/habits', chunked, 'Transfer-Encoding: chunked\r\n'), /^201 \{"name":"a","streak":1/, way.join(' '));
        assert.match(await asking(port, 'GET', '/habits'), /^200 \[\{"name":"a"/);
      } finally { for (const s of idle) s.destroy(); }
    });
  }
});

test('CORE2-24: a port in use is said in a sentence', { timeout: 180000 }, async () => {
  const taken = createServer();
  await new Promise((ok) => taken.listen(0, '127.0.0.1', ok));
  const { port } = taken.address();
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  try {
    writeFileSync(join(dir, 'main.thunder'), HABITS);
    for (const way of WAYS) {
      const r = spawnSync(process.execPath, [CLI, 'run', 'main.thunder', ...way, '--port', String(port)], { cwd: dir, encoding: 'utf8', timeout: 60000, env: { ...process.env, NO_COLOR: '1' } });
      assert.equal(r.stderr.trim(), `Port ${port} is already in use. Choose another, for example --port ${port + 1}.`, way.join(' '));
      assert.equal(r.status, 1, way.join(' '));
    }
  } finally { taken.close(); rmSync(dir, { recursive: true, force: true }); }
});

// ── Calling other services (04, 11, 12, 13, 26) ──────────────────────────────────────────────────────────────────

// The service runs in a process of its own (a program waits for its answers), prints its port, and ends with this one.
const SERVICE = `
const http = require('node:http'), zlib = require('node:zlib');
const calls = [];
const s = http.createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
  const p = q.url; const j = (x, st = 200, h = {}) => { r.writeHead(st, h); r.end(x); };
  if (p !== '/calls') calls.push(q.method + ' ' + p + ' ' + b);
  if (p === '/calls') return j(JSON.stringify(calls.splice(0)));
  if (p === '/rate') return j('{"rate":0.92,"big":12345678901234567890,"cost":"1,500.10"}');
  if (p === '/big') return j('x'.repeat(2000000));
  if (p === '/file') return j('', 302, { location: 'file:///etc/hosts' });
  if (p === '/loop') return j('', 302, { location: '/loop' });
  if (/^\\/30/.test(p)) return j('', Number(p.slice(1)), { location: '/echo' });
  if (p === '/gz') return j(zlib.gzipSync('hello'), 200, { 'content-encoding': 'gzip' });
  if (p === '/bytes') return j(Buffer.from([0x68, 0xff, 0x69]));
  if (p === '/bom') return j('\\ufeff{"rate":"1","big":1,"cost":null}');
  if (p === '/drop') return q.socket.destroy();
  if (p === '/cut') { r.writeHead(200, { 'content-length': '100' }); r.write('abc'); return setTimeout(() => q.socket.destroy(), 50); }
  if (p === '/nope') return j('no such thing', 404);
  j(q.method + ' ' + p + ' ' + b);
}); });
s.listen(0, '127.0.0.1', () => console.log(s.address().port));
process.stdin.on('end', () => process.exit()).resume();
setTimeout(() => process.exit(), 170000);
`;
async function withService(fn) {
  const child = spawn(process.execPath, ['-e', SERVICE], { stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((ok, no) => { child.stdout.once('data', (d) => ok(Number(d))); child.once('exit', () => no(new Error('the service did not start'))); });
    const calls = async () => JSON.parse(await (await fetch(`http://127.0.0.1:${port}/calls`)).text());
    return await fn(`http://127.0.0.1:${port}`, calls);
  } finally { child.kill('SIGKILL'); }
}
const CALLERS = Object.fromEntries(Object.entries(STORE_TARGETS).filter(([k]) => k !== 'go'));
/** A program that calls a service, on every target that can: the same result, and the same calls received. */
async function calling(src, calls) {
  const results = compiled(src);
  let first = null;
  for (const [name, run] of Object.entries(CALLERS)) {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
    try {
      const got = { ...run(results, dir), calls: await calls() };
      if (first) assert.deepEqual(got, first.got, `${name} and ${first.name} differ`);
      else first = { name, got };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return first.got;
}

test('CORE2-04: a call to a service is made once, however deep the program nests afterwards', { timeout: 120000 }, async () => {
  await withService(async (url, calls) => {
    const src = `To depth:\n  Receive n\n  When n is 0:\n    Give 0\n  Give 1 + (depth with n - 1)\nTo charge:\n  Set r to the answer from POST "${url}/charge" with 5\n  Give r\n`;
    const r = await calling(`${src}Set r to charge\nsay depth with 900\nsay r\nsay the answer from GET "${url}/after"\n`, calls);
    assert.deepEqual([r.out, r.err, r.calls], ['900\nPOST /charge 5\nGET /after', '', ['POST /charge 5', 'GET /after ']]);
    const t = testWithEngine({ results: compiled(`${src}Test "once":\n  Expect charge to be "POST /charge 5"\n  Expect depth with 900 to be 900\n`) });
    assert.deepEqual([t.status, await calls()], [0, ['POST /charge 5']], t.stdout);
  });
});

test('CORE2-11, 12, 13, 26: services are called, followed, and read the same way everywhere', { timeout: 170000 }, async () => {
  await withService(async (url, calls) => {
    const say = (line) => `${line}\nIf this fails:\n  say "! {error}"\n`;
    const get = (path, as = '') => say(`say the answer from GET "${path.startsWith('/') ? url + path : path}"${as}`);
    const src = `A Rate has:\n  Rate is number\n  Big is optional whole number\n  Cost is optional money\nSet who to "\u00e9 &x"\n${[
      get('/rate', ' as Rate'), get('/bom', ' as Rate'), say(`say the length of (the answer from GET "${url}/big")`), get('/gz'), get('/bytes'), get('/bom'),
      get('/x?q={who}'), get('/{who}/y'), get('/cut'), get('/drop'), get('/nope'),
      get('/301'), get('/307'), get('/308'), get('/file'), get('/loop'),
      ...['301', '302', '303', '307', '308'].flatMap((c) => [say(`say the answer from POST "${url}/${c}" with [1]`), say(`say the answer from PUT "${url}/${c}" with [1]`)]),
      say(`say the answer from POST "${url}/none" with nothing`),
      get('file:///etc/hosts'), get('data:text/plain,hi'), get('ftp://127.0.0.1/x'), get('nourl'), get('http://'), get('http://127.0.0.1:99999/'), get('http://a:b@127.0.0.1/'), get(`http://127.0.0.1:${await freePort()}/`),
    ].join('')}`;
    const r = await calling(src, calls);
    const lines = r.out.split('\n');
    assert.equal(r.err, '');
    assert.equal(lines[0], 'Rate(rate: 0.92, big: 12345678901234567890, cost: $1,500.10)');
    assert.equal(lines[1], 'Rate(rate: 1, big: 1, cost: nothing)');
    assert.equal(lines[2], '2000000');
    assert.equal(lines[3], 'hello');
    for (const scheme of ['file:///etc/hosts', 'data:text/plain,hi', 'ftp://127.0.0.1/x', 'nourl']) assert.ok(lines.includes(`! GET ${scheme} could not be reached (the address should start with http:// or https://).`), r.out);
    assert.match(r.out, /\/file could not be reached \(it redirected to an address that is not http or https\)/);
    assert.match(r.out, /\/loop could not be reached \(it redirected too many times\)/);
    assert.match(r.out, /\/cut could not be reached \(the connection closed before the whole answer came\)/);
    assert.match(r.out, /\/nope answered 404: no such thing/);
    assert.ok(!/localhost|broadcasthost/.test(r.out));
  });
});

// ── The rest of the language, on every target ────────────────────────────────────────────────────────────────────

const PAYMENT = 'A Payment is one of:\n  Paid with amount as money\n  Open\n';

test('CORE2-16: which alternative a value is can\'t be changed, even through an input of no kind', () => {
  const r = runBoth(`${PAYMENT}A Box has:\n  Which is text\nTo f:\n  Receive p\n  Set p's which to "open"\n  Give p\nsay f with a Box with which "a"\nsay f with a paid Payment with amount $1\n`);
  assert.equal(r.out, 'Box(which: open)');
  assert.match(r.err, /line 8 .*Which alternative a Payment is can't be changed\.  \[TC506\]/);
});

test('CORE2-20: the Refund Desk refuses a refund of nothing or less', () => {
  const r = thunder(['test', '--engine', 'thunder'], join(HERE, '..', '..', 'examples', 'apps', 'refund-desk'));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(readFileSync(join(HERE, '..', '..', 'examples', 'apps', 'refund-desk', 'tests', 'desk-tests.thunder'), 'utf8'), /amount -\$50 to fail with "Refund more than \$0\."/);
});

test('CORE2-27: round and mod give the exact answer for numbers of any length', () => {
  const r = runBoth(`say round $99999999999999999999999999999
say 99999999999999999999999999999 mod 2.5
say round 1234567890123456789012345.678 to 4 places
say round (12345678901234567890123456789012345 / 1)
say 12345678901234567890123456789012345 mod 99999999999999999999999999999999999
say -12345678901234567890123456789012345 mod 99999999999999999999999999999999999
say 7 mod -3
say -7 mod 3
say -7.5 mod 2
say $100000000000000000000000000000.75 mod $2
`);
  assert.deepEqual(r.out.split('\n'), ['$100,000,000,000,000,000,000,000,000,000.00', '1.5', '1234567890123456789012345.678', '12345678901234567890123456790000000',
    '12345678901234567890123456789012345', '87654321098765432109876543210987654', '-2', '2', '0.5', '$0.75']);
});

test('CORE2-28: round to a negative number of places, or to something that is not a number of places', () => {
  const tried = (p) => `say round 2.5 to ${p} places\nIf this fails:\n  say "! {error}"\n`;
  const r = runBoth(`A R has:\n  N is number\nTo pass:\n  Receive v\n  Give v\nSet n to 2\nsay round 2.5 to -1 places\nsay round 1234.5 to -2 places\nsay "{round 0.4 to -3 places} {round -0.4 to -1 places}"\n${['(pass with (a R with n 1))', '(pass with nothing)', '(pass with "a")', '(pass with 1.5)', '(pass with 1000000000)'].map(tried).join('')}say round 2.55 to (pass with 2.0 / 2) places\n`);
  const why = (what) => `! "round" needs a whole number of places (at most 999999), but it is ${what}.`;
  assert.deepEqual(r.out.split('\n').slice(0, 3), ['0', '1200', '0 -0']);
  assert.deepEqual(r.out.split('\n').slice(3), [why('a value (R)'), why('nothing'), why('the text "a"'), why('the number 1.5'), why('the number 1000000000'), '2.6']);
});

test('CORE2-32, 02: "Depending on" with no case to test builds and runs on every target', () => {
  assert.equal(runBoth(`${PAYMENT}Set p to a paid Payment with amount $1\nDepending on p:\n  Otherwise:\n    say "o"\nTo f:\n  Receive p as Payment\n  Depending on p:\n    Otherwise:\n      Give "given"\nsay f with p\n`).out, 'o\ngiven');
  // Of no known kind: a compiled target refuses it plainly, where it used to fail inside the target's own compiler.
  const src = `${PAYMENT}To f:\n  Receive p\n  Depending on p:\n    Paid:\n      say "paid"\n    Open:\n      say "open"\nf with a paid Payment with amount $4\nsay "end"\n`;
  const r = compileCore(src, { file: 'main.thunder' });
  for (const refused of [typescriptDiagnostics(r), goDiagnostics(r), javaDiagnostics(r), rustDiagnostics(r), csharpDiagnostics(r)]) {
    assert.deepEqual(refused.map((d) => d.code), ['TC305']);
    assert.match(refused[0].message, /"Depending on p" can't be compiled, because the kind of p is not known/);
  }
  assert.deepEqual(typescriptDiagnostics(compileCore(src.replace('Receive p', 'Receive p as Payment'), { file: 'main.thunder' })), []);
});

test('CORE2-03: "is paid" on a value of no known kind is valid Python', { skip: !!PY.error }, () => {
  const r = trim(runPython(compiled(`${PAYMENT}To f:\n  Receive p\n  If p is paid:\n    say "paid"\n  say "end"\nf with a paid Payment with amount $4\n`)));
  assert.match(r.err, /line 6 .*needs a yes\/no value.*\[TC506\]/);
});

test('CORE2-29: a date that is not one is said in Thunder words when the line runs', () => {
  const r = runBoth('say date "2024-02-29"\nsay date "2024-02-30"\nIf this fails:\n  say "! {error}"\nsay date "2023-02-29"\n');
  assert.equal(r.out, '2024-02-29\n! the text "2024-02-30" is not a date (write it as YYYY-MM-DD).');
  assert.match(r.err, /line 5: the text "2023-02-29" is not a date \(write it as YYYY-MM-DD\)\.  \[TC509\]/);
});

test('CORE2-30: text, numbers in text, dates, and JSON are read the same way on every target', () => {
  const tried = (e) => `say ${e}\nIf this fails:\n  say "! {error}"\n`;
  const r = runBoth(`say the uppercase of "\u0149 \u01f0 \ufb01 \u00df \ufb03 \u0390 a"\nsay the length of (the trimmed of " x\ufeff ")\n${['"\u0663" as number', '"2024-W01-1" as date', '"20240105" as date', 'the JSON data in "NaN"', 'the JSON data in "[Infinity]"', 'the JSON data in "1e9999999999"', 'the JSON data in "[1.5, 1e-9999999]"', 'the JSON data in "1e21"'].map(tried).join('')}say the JSON data in "[\\"\\\\ud83d\\", \\"\\\\ud83d\\\\ude00\\", \\"\u00e9\\"]"\n`);
  assert.deepEqual(r.out.split('\n'), ['\u02bcN J\u030c FI SS FFI \u0399\u0308\u0301 A', '2', '! the text "\u0663" is not a number.', '! the text "2024-W01-1" is not a date (write it as YYYY-MM-DD).', '2024-01-05',
    '! This is not JSON: Expecting value (line 1, column 1).', '! This is not JSON: Expecting value (line 1, column 2).', '! This is not JSON: a number is too large.', '! This is not JSON: a number is too large.', '1000000000000000000000', '[\ufffd, \ud83d\ude00, \u00e9]']);
});

test('CORE2-31: nothing can be set, added, and kept in a field or an entry', () => {
  assert.equal(runBoth('An Item has:\n  Note is optional text\nSet it to an Item with note "a"\nSet it\'s note to nothing\nSet m to an empty map\nSet m at "k" to (nothing)\nSet xs to [1]\nSet xs at 1 to nothing\nAdd nothing to xs\nsay "{it} {m} {xs}"\n').out, 'Item(note: nothing) {k: nothing} [nothing, nothing]');
});

test('CORE2-34, 36: what can\'t be watched or answered is said plainly', () => {
  const problems = (src) => compileCore(src, { file: 'm.thunder' }).diagnostics.map((d) => `${d.code} ${d.message}`);
  const [why] = problems(`${BILLS}Never allow the count of bills to be more than 3\n`);
  assert.match(why, /^TC403 .*watches "bills", which is a stored list, and a Never rule can't watch a stored list yet\.$/);
  assert.deepEqual(problems('When someone calls GET /q?x=1:\n  Give 1\n'), [], 'a 2.0 program stays valid');
  assert.deepEqual(problems('When someone calls GET /café/{x}:\n  Receive x\n  Give x\n'), []);
});

test('CORE2-37: a missing npm package and a getter that throws are said at their line', { skip: !!TS.error, timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  try {
    mkdirSync(join(dir, 'node_modules', 'odd-one'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'odd-one', 'package.json'), '{"name":"odd-one","main":"index.js"}');
    writeFileSync(join(dir, 'node_modules', 'odd-one', 'index.js'), 'const bad = { get inside() { throw new Error("no"); } };\nmodule.exports = { bad, give: () => bad, sparse: () => [1, , 3] };\nObject.defineProperty(module.exports, "getter", { enumerable: true, get() { return module.exports.bad.inside; } });\n');
    writeFileSync(join(dir, 'a.thunder'), 'Use "node:path" from npm as path\nUse "@some/not-there/sub" from npm as w\nsay w.x()\n');
    const a = thunder(['run', 'a.thunder', '--core', '--target', 'typescript'], dir);
    assert.deepEqual([a.stderr.trim(), a.status], ['a.thunder, line 2: The npm package "@some/not-there" is not installed. Install it with: npm install @some/not-there  [TC508]', 1]);
    writeFileSync(join(dir, 'b.thunder'), 'Use "odd-one" from npm as w\nsay w.sparse()\nsay w.bad\nIf this fails:\n  say "! {error}"\nsay w.give()\nIf this fails:\n  say "! {error}"\nsay w.bad\n');
    const b = thunder(['run', 'b.thunder', '--core', '--target', 'typescript'], dir);
    assert.equal(b.stdout, '[1, nothing, 3]\n! JavaScript code used by this line failed: Error: no\n! JavaScript code used by this line failed: Error: no\n');
    assert.match(b.stderr, /^b\.thunder, line 9: JavaScript code used by this line failed: Error: no  \[TC508\]/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CORE2-40: a program with hundreds of kept values builds', () => {
  const n = 160;
  const r = runBoth(`${Array.from({ length: n }, (_, i) => `Keep value${'abcdefghij'[i % 10]}${'abcdefghijklmnop'[Math.floor(i / 10)]} at ${i}\n`).join('')}say valueaa + valuejp\n`);
  assert.equal(r.out, String(n - 1));
});

test('CORE2-41: a project of a newer language is not formatted or written to', { timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  try {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'thunder.toml'), '[project]\nname = "x"\nlanguage = "3"\n');
    const text = 'A Tree is one of:\n  Leaf\n  Node with value as number\nsay    1\n';
    writeFileSync(join(dir, 'src', 't.thunder'), text);
    for (const args of [['format', 'src/t.thunder', '--write'], ['template', 'src/t.thunder', 'Tree', '--write']]) {
      const r = thunder(args, dir);
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stderr, /written in Thunder language 3/, args[0]);
      assert.equal(readFileSync(join(dir, 'src', 't.thunder'), 'utf8'), text, args[0]);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CORE2-42: a package the Thunder engine can\'t use is refused in the engine\'s name', { timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  try {
    writeFileSync(join(dir, 'a.thunder'), 'Use "weird" from npm as w\nsay w.x()\n');
    const r = thunder(['run', 'a.thunder', '--engine', 'thunder'], dir);
    assert.match(r.stderr, /"weird" is an npm package, and this program runs on the Thunder engine, which cannot use it\./);
    assert.match(thunder(['run', 'a.thunder', '--core'], dir).stderr, /this program is compiled to Python, which cannot use it\./);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CORE2-43: the template of an optional recursive field calls the function only when there is something', () => {
  const r = templateOf('A Box has:\n  Box is optional Box\n  N is whole number\n', 'Box', { name: 'f' });
  assert.match(r.text, /When box box is not nothing:\n {4}Set box box result to f with box box/);
});

test('CORE2-14: a .NET type in any of .NET\'s own assemblies is found, and one that does not exist is said at its line', { skip: CS.error ? 'no .NET here' : false, timeout: 300000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-core2-'));
  try {
    writeFileSync(join(dir, 'a.thunder'), 'Use "System.Web.HttpUtility" from .NET as z\nUse "System.Net.Dns" from .NET as dns\nUse "System.Xml.XmlConvert" from .NET as xml\nUse "System.Text.Json.JsonSerializer" from .NET as json\nUse "System.No.Such" from .NET as gone\nsay z.UrlEncode("a b")\nsay xml.EncodeName("a b")\nsay gone.Thing(1)\nIf this fails:\n  say "! {error}"\nsay json.NoSuch(1)\nIf this fails:\n  say "! {error}"\nsay gone.Thing(1)\n');
    const r = thunder(['run', 'a.thunder', '--core', '--target', 'csharp'], dir);
    assert.match(r.stdout, /^a\+b\na_x0020_b\n! There is no \.NET type called "System\.No\.Such"\..*\n! .*/);
    assert.doesNotMatch(r.stdout, /no \.NET type called "System\.Text/);
    assert.match(r.stderr, /^a\.thunder, line 14: There is no \.NET type called "System\.No\.Such"\..*\[TC508\]/);
    assert.equal(r.status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

csharpAgrees(test);
