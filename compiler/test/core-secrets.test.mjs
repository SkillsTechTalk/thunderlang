// Secrets in Thunder Core: the secret "NAME" reads an environment variable, "using key" sends it with a call (as
// Authorization: Bearer, or in a header named), and nothing else can carry it: the checker refuses saying it, putting
// it in text, converting it, saving it, sending it as data, or giving it back from an endpoint (TC307). Python,
// compiled TypeScript, and the Thunder engine must behave the same; other targets refuse (TC411).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TS } from './core-engines.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { findPython } from '../src/core/project.mjs';
import { stopChild } from './servers.mjs';
import { Secret, secretFrom, secretEquals, show, eq } from '../src/core/engine-values.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const PY = findPython();
const WAYS = [['--engine', 'thunder'], ['--core', '--target', 'typescript'], ...(PY.error ? [] : [['--core']])];
const VALUE = 'tl-test-s3cr3t-9f2c';
const run = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', ...env } });
const diags = (src) => compileCore(src, { file: 'm.thunder' }).diagnostics;
const codes = (src) => diags(src).map((d) => d.code);

function project(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-secret-'));
  try { for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text); return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Every file under dir, as text: nothing a run leaves behind may hold the secret. */
function everything(dir) {
  return readdirSync(dir).map((n) => join(dir, n)).flatMap((p) => (statSync(p).isDirectory() ? [everything(p)] : [readFileSync(p, 'latin1')])).join('\n');
}

// A service in its own process (the runs below block this one): it says who signed in, echoes the token on /echo
// (a service that quotes what it was sent), and redirects on /redirect.
const SERVICE = `
const { createServer } = require('node:http');
const s = createServer((req, res) => {
  const auth = req.headers['authorization'] ?? '', key = req.headers['x-api-key'] ?? '';
  if (req.url === '/redirect') { res.writeHead(302, { location: '/who' }); return res.end(); }
  if (req.url === '/echo') { res.writeHead(401); return res.end('bad token: ' + auth); }
  const ok = auth === 'Bearer ${VALUE}' || key === '${VALUE}';
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ name: ok ? 'signed in' : 'anonymous', how: key ? 'header' : auth ? 'bearer' : 'none' }));
});
s.listen(0, '127.0.0.1', () => process.stdout.write(String(s.address().port) + '\\n'));
`;
async function withService(fn) {
  const child = spawn(process.execPath, ['-e', SERVICE], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise((ok, no) => { child.stdout.once('data', (d) => ok(Number(String(d).trim()))); child.once('exit', () => no(new Error('the test service stopped'))); });
    return await fn(`http://127.0.0.1:${port}`);
  } finally { await stopChild(child); }
}

test('the secret and using: parsed, checked, and listed in info.secrets', () => {
  const r = compileCore(`Set key to the secret "PAY_KEY"
Set page to the answer from GET "https://pay.example/a" using key
Set other to the answer from POST "https://pay.example/b" with 5 using key in header "X-Api-Key"
Say key is "x"
`, { file: 'm.thunder' });
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.info.secrets, ['PAY_KEY']);
  assert.ok(codes('Set key to the secret "pay key"\n').includes('TC105'), 'a name with a space is not an environment variable');
  assert.ok(codes('Set n to "K"\nSet key to the secret "{n}"\n').includes('TC105'), 'the name is written out, so every secret can be listed');
  assert.ok(codes('Set key to the secret "K"\nSet p to the answer from GET "https://x.example" using key in header "Bad Header"\n').includes('TC305'));
  assert.ok(codes('Set p to the answer from GET "https://x.example" using "plain text"\n').includes('TC305'), 'using sends a secret, not text');
});

test('TC307: every way a secret could show or leave is refused, once, in words', () => {
  const lines = {
    'Say key': 'can\'t be said',
    'Say "token: {key}"': 'can\'t be put into text',
    'Set t to key plus "x"': 'added to or joined',
    'Set t to key as text': 'turned into other values',
    'Set t to the length of key': 'with "length"',
    'Set t to the JSON text of key': 'with "JSON text"',
    'Set t to key at 1': 'can\'t be used',
    'Set t to the answer from POST "https://x.example" with key': 'as the data of a call',
    'Stop with key': 'reason a program stops',
    'Say key is greater than "a"': 'only compared with "is"',
    'Set many to [key]\nSay many': 'can\'t be said',
  };
  for (const [line, words] of Object.entries(lines)) {
    const ds = diags(`Set key to the secret "K"\n${line}\n`);
    const mine = ds.filter((d) => d.code === 'TC307');
    assert.equal(mine.length, 1, `${line}: ${JSON.stringify(ds.map((d) => d.message))}`);
    assert.match(mine[0].message, new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), line);
    assert.ok(!ds.some((d) => /this is a secret\b/.test(d.message)), `${line}: said once`);
  }
  assert.ok(codes('Set key to the secret "K"\nSay key is 5\n').includes('TC302'));
  assert.ok(codes('When someone calls GET /leak:\n  Set key to the secret "K"\n  Give key\n').includes('TC307'), 'an endpoint gives nothing secret back');
  assert.deepEqual(codes('To get key:\n  Give the secret "K"\n\nSet key to get key\nSay key is "x"\n'), [], 'a plain function may hand one over');
  assert.ok(codes('Test "t":\n  Set key to the secret "K"\n  Expect key to be "x"\n').includes('TC307'), 'a failing Expect would show it');
  assert.deepEqual(codes('Test "t":\n  Set key to the secret "K"\n  Expect key is "x"\n'), []);
});

test('the value is kept out of reach: shown, printed, or written as JSON it reads [secret NAME]', () => {
  const s = secretFrom('PAY_KEY', () => VALUE);
  assert.equal(show(s), '[secret PAY_KEY]');
  assert.equal(String(s), '[secret PAY_KEY]');
  assert.equal(JSON.stringify({ s }), '{"s":"[secret PAY_KEY]"}');
  assert.ok(!Object.keys(s).some((k) => s[k] === VALUE), 'not an own property');
  assert.throws(() => { s.name = 'x'; });
  assert.ok(eq(s, VALUE) && !eq(s, `${VALUE}x`) && !eq(s, '') && eq(s, new Secret('OTHER', VALUE)));
  assert.equal(secretEquals(s, 5), false);
  for (const missing of [undefined, '']) assert.throws(() => secretFrom('PAY_KEY', () => missing), (e) => e.code === 'TC511' && /PAY_KEY/.test(e.message));
});

test('Python, TypeScript, and the engine send it the same way, mask it in messages, and never follow a redirect with it', { skip: TS.error ?? false }, async () => {
  await withService(async (base) => {
    const main = `A Who has:
  Name is text
  How is text

Set key to the secret "TL_TEST_KEY"
Set first to the answer from GET "${base}/who" using key as Who
Say "{first's name} ({first's how})"
Set second to the answer from GET "${base}/who" using key in header "X-Api-Key" as Who
Say "{second's name} ({second's how})"
Set third to the answer from GET "${base}/who" as Who
Say "{third's name} ({third's how})"
Set same to the secret "TL_TEST_KEY_COPY"
Say key is same
Say key is not same
Set echoed to the answer from GET "${base}/echo" using key
`;
    const redirect = `Set key to the secret "TL_TEST_KEY"\nSet page to the answer from GET "${base}/redirect" using key\n`;
    const plainRedirect = `Set page to the answer from GET "${base}/redirect"\nSay page\n`;
    const outs = [];
    for (const way of WAYS) {
      project({ 'main.thunder': main, 'redirect.thunder': redirect, 'plain.thunder': plainRedirect }, (dir) => {
        const r = run(['run', 'main.thunder', ...way], dir, { TL_TEST_KEY: VALUE, TL_TEST_KEY_COPY: VALUE });
        assert.equal(r.status, 1, `${way}: ${r.stderr}`);
        assert.equal(r.stdout, 'signed in (bearer)\nsigned in (header)\nanonymous (none)\nyes\nno\n', way.join(' '));
        assert.match(r.stderr, /answered 401: bad token: Bearer \[secret TL_TEST_KEY\]/, way.join(' '));
        const rd = run(['run', 'redirect.thunder', ...way], dir, { TL_TEST_KEY: VALUE });
        assert.match(rd.stderr, /answered 302, a redirect\. A call that sends a secret is not redirected/, way.join(' '));
        assert.match(run(['run', 'plain.thunder', ...way], dir).stdout, /anonymous/, 'a call without a secret still follows redirects');
        const unset = run(['run', 'main.thunder', ...way], dir, { TL_TEST_KEY: '', TL_TEST_KEY_COPY: VALUE });
        assert.match(unset.stderr, /The secret "TL_TEST_KEY" is not set\. Set the environment variable TL_TEST_KEY.*\[TC511\]/, way.join(' '));
        for (const text of [r.stdout, r.stderr, rd.stdout, rd.stderr, everything(dir)]) assert.ok(!text.includes(VALUE), `${way}: the value leaked`);
        outs.push(r.stdout + r.stderr.replace(/\S+\.(py|mjs|thunder)/g, 'F'));
      });
    }
    assert.equal(new Set(outs).size, 1, 'the same on every runtime');
  });
});

test('other targets refuse secrets (TC411), like HTTP', () => {
  project({ 'main.thunder': 'Set key to the secret "TL_TEST_KEY"\nSay key is "x"\n' }, (dir) => {
    for (const target of ['go', 'java']) {
      const r = run(['run', 'main.thunder', '--target', target], dir, { TL_TEST_KEY: VALUE });
      assert.match(r.stdout + r.stderr, /reads a secret \(the secret "TL_TEST_KEY"\), and secrets work only on Python, TypeScript, and the Thunder engine.*TC411/s, target);
    }
  });
});
