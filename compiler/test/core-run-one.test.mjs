// Running one file in a project builds that program: the file and the files it uses. A file beside it that it does
// not use, and that needs something only one language has (a Python module, an npm package), does not stop it.
// What the program really uses is still refused, and checking or building the whole project still checks every file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { PY, TS, GO, RS } from './core-engines.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const thunder = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
function folder(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-one-'));
  try { for (const [n, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), t); } return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const TOML = '[project]\nname = "two-programs"\nversion = "0.1.0"\n\n[build]\ntarget = "python"\nsource = "."\ntests = "tests"\noutput = "generated/python"\nentry = "hello.thunder"\n';
const HELLO = 'Set name to "Ada"\nsay "Hello, {name}."\n';
const TABLE = 'Use csv as csv\nsay "a table"\n';
const PROJECT = { 'thunder.toml': TOML, 'hello.thunder': HELLO, 'table.thunder': TABLE };

const compiled = [...(TS.error ? [] : ['typescript']), ...(GO.error ? [] : ['go']), ...(RS.error ? [] : ['rust'])];

test('one file runs on the Thunder engine and every compiled target even when a file beside it uses a Python module', () => folder(PROJECT, (dir) => {
  const engine = thunder(['run', 'hello.thunder', '--engine', 'thunder'], dir);
  assert.equal(engine.status, 0, engine.stderr);
  assert.equal(engine.stdout, 'Hello, Ada.\n');
  for (const target of compiled) {
    const r = thunder(['run', 'hello.thunder', '--target', target], dir);
    assert.equal(r.status, 0, `${target}: ${r.stderr}`);
    assert.equal(r.stdout.trim().split('\n').at(-1), 'Hello, Ada.', target);
    assert.doesNotMatch(r.stderr, /TC405/, target);
    // The file beside it is not built for this target: nothing of it is written.
    const out = join(dir, 'generated', target);
    assert.equal(readdirSync(out, { recursive: true }).some((f) => String(f).toLowerCase().includes('table')), false, `${target}: ${readdirSync(out, { recursive: true })}`);
  }
}));

test('building one file for TypeScript is not stopped by a file beside it, and is stopped by its own Python module', () => folder(PROJECT, (dir) => {
  const one = thunder(['build', 'hello.thunder', '--target', 'typescript'], dir);
  assert.equal(one.status, 0, one.stderr);
  const own = thunder(['build', 'table.thunder', '--target', 'typescript'], dir);
  assert.equal(own.status, 1);
  assert.match(own.stderr, /table\.thunder, line 1: "csv" is a Python module, and this program is compiled to TypeScript, which cannot use it\.[\s\S]*\[TC405\]/);
}));

test('the whole project is still checked: building or checking it for TypeScript names the file that cannot be built', () => folder(PROJECT, (dir) => {
  const all = thunder(['build', '--target', 'typescript'], dir);
  assert.equal(all.status, 1);
  assert.match(all.stderr, /table\.thunder, line 1: "csv" is a Python module[\s\S]*\[TC405\]\nthunder build: 1 problem; nothing was built\./);
  assert.equal(existsSync(join(dir, 'generated', 'typescript')), false);
  const check = thunder(['check', '--target', 'typescript'], dir);
  assert.equal(check.status, 1);
  assert.match(check.stderr, /table\.thunder, line 1:[\s\S]*\[TC405\]\nthunder check: 1 problem in 1 of 2 files\./);
}));

test('a Python module the program really uses, through a file it uses, still stops it (TC405)', () => folder({ ...PROJECT, 'hello.thunder': `Use "table.thunder"\n${HELLO}` }, (dir) => {
  const r = thunder(['run', 'hello.thunder', '--target', 'typescript'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /table\.thunder, line 1: "csv" is a Python module[\s\S]*\[TC405\]/);
}));

test('a mistake in the language in a file beside it still stops the run, as before', () => folder({ ...PROJECT, 'table.thunder': 'say nme\n' }, (dir) => {
  const r = thunder(['run', 'hello.thunder', '--engine', 'thunder'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /table\.thunder, line 1/);
}));

test('an npm package beside it does not stop a Python run of one file (TC408 is for that file)', { skip: PY.error ? 'no Python here' : false }, () => folder({ ...PROJECT, 'table.thunder': 'Use "left-pad" from npm as pad\nsay "a table"\n' }, (dir) => {
  const r = thunder(['run', 'hello.thunder'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Hello, Ada.\n');
  const own = thunder(['run', 'table.thunder'], dir);
  assert.equal(own.status, 1);
  assert.match(own.stderr, /\[TC408\]/);
}));

test('examples/core: hello.thunder runs for TypeScript next to csv-summary.thunder, which uses Python\'s csv module', { skip: TS.error ? 'no TypeScript here' : false }, () => {
  const examples = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'examples', 'core');
  const dir = mkdtempSync(join(tmpdir(), 'thunder-one-'));
  try {
    for (const f of ['thunder.toml', 'hello.thunder', 'csv-summary.thunder']) writeFileSync(join(dir, f), readFileSync(join(examples, f), 'utf8'));
    const r = thunder(['run', 'hello.thunder', '--target', 'typescript'], dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'Hello, world!\nNice to meet you, Ada.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
