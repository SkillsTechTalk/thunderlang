// Thunder Core: programs from the language break test (December 2026), each of which once hung, crashed, or gave a
// different answer on one engine or target. Every program here runs on the Thunder engine, compiled Python, and every
// other target whose toolchain is installed, and all must agree (core-engines.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { runBoth, bothEngines, PY, csharpAgrees } from './core-engines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const skip = PY.error ? `Python 3.10+ not found: ${PY.error}` : false;
const tmp = mkdtempSync(join(tmpdir(), 'thunder-break-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const says = (source, expected) => { const r = runBoth(source); assert.equal(r.err, ''); assert.equal(r.status, 0); assert.equal(r.out, expected); };
/** Run the thunder command line in a fresh folder holding `files`; give back { out, err, status }. */
function cli(args, files = {}) {
  const dir = join(tmp, `c${n++}`);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { out: r.stdout, err: r.stderr, status: r.status, dir };
}

test('For each walks the list as it was when the loop started: adding inside the loop ends', { skip }, () => {
  says('Set xs to [1, 2, 3]\nFor each x in xs:\n  Add x to xs\nsay the count of xs\nsay xs', '6\n[1, 2, 3, 1, 2, 3]');
});
test('For each over a list that loses items inside the loop still visits each item once', { skip }, () => {
  says('Set ys to [1, 2, 3, 4]\nFor each y in ys:\n  Remove y from ys\nsay ys', '[]');
});
test('For each over a map that gains keys inside the loop visits the keys it started with', { skip }, () => {
  says('Set m to an empty map\nSet m at "a" to 1\nFor each k and v in m:\n  Set m at "b{k}" to v\nsay the count of m', '2');
});

test('a Python module that is not installed is a Thunder message naming the line, not a traceback', { skip }, () => {
  const r = cli(['run', 'main.thunder'], { 'main.thunder': 'Use notamodule12345 as m\nsay m.x\n' });
  assert.equal(r.status, 1);
  assert.match(r.err, /main\.thunder, line 1: The Python module "notamodule12345" is not installed/);
  assert.match(r.err, /\[TC508\]/);
  assert.doesNotMatch(r.err, /Traceback|ModuleNotFoundError/);
  const ok = cli(['run', 'main.thunder'], { 'main.thunder': 'Use json\nsay json.dumps([1])\n' });
  assert.equal(ok.status, 0, ok.err);
  assert.equal(ok.out.trim(), '[1]');
});

test('read file given a folder says so in words, the same on every engine and target', { skip }, () => {
  const dir = join(tmp, `f${n++}`);
  mkdirSync(join(dir, 'adir'), { recursive: true });
  const c = compileCore('Set t to read file "adir"\nsay t', { file: 'main.thunder' });
  assert.deepEqual(c.diagnostics, []);
  const r = bothEngines([{ ...c, module: 'main' }], { cwd: dir, label: 'read file "adir"' });
  assert.equal(r.status, 1);
  assert.match(r.err, /line 1: "adir" is a folder, not a file\. Read a file inside it, like "adir\/name\.txt"\.\s+\[TC503\]/);
});

test('the command line says a folder, an unreadable path, or a path through a file in words, never a stack trace', () => {
  const dir = join(tmp, `d${n++}`);
  mkdirSync(join(dir, 'd.thunder'), { recursive: true });
  writeFileSync(join(dir, 'ok.thunder'), 'say 1\n');
  const at = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  for (const args of [['run', 'd.thunder'], ['run', 'd.thunder', '--engine', 'thunder']]) {
    const r = at(args);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /"d\.thunder" is a folder, not a file/);
    assert.doesNotMatch(r.stderr, /EISDIR|at readFileSync/);
  }
  const through = at(['run', 'ok.thunder/x.thunder']);
  assert.match(through.stderr, /goes through a file as if it were a folder/);
  const read = at(['read', 'nope.py']);
  assert.match(read.stderr, /there is no file or folder called "nope\.py" here/);
  assert.doesNotMatch(read.stderr, /ENOENT/);
});

test('a very long program compiles and runs (no stack overflow), and an over-deep line is named', { skip }, () => {
  const lines = ['Set total to 0'];
  for (let i = 0; i < 150000; i++) lines.push(`Increase total by ${i % 7}`);
  lines.push('say total');
  const r = compileCore(lines.join('\n'), { file: 'main.thunder' });
  assert.deepEqual(r.diagnostics, []);
  assert.ok(r.python.includes('def main():'));
  const deep = compileCore(`say 1\nsay "${'x'.repeat(30000)}"\nsay ${'('.repeat(20000)}1${')'.repeat(20000)}\nsay 2`, { file: 'main.thunder' });
  assert.equal(deep.diagnostics[0]?.code, 'TC105');
  assert.equal(deep.diagnostics[0]?.line, 3, 'the line with the most brackets inside each other, not the longest line');
});

test('a long program splits its Java main into methods under javac\'s 64 KB limit, and gives the same result', { skip }, () => {
  const lines = ['Set total to 0', 'Set seen to []'];
  for (let i = 0; i < 1500; i++) lines.push(i % 500 === 0 ? `Add ${i} to seen` : `Increase total by ${i % 7}`);
  lines.push('say total', 'say seen');
  says(lines.join('\n'), '4486\n[0, 500, 1000]');
});

test('text longer than a Java string constant (65,535 bytes) is kept whole', { skip }, () => {
  const long = `${'x'.repeat(70000)}${'é😀'.repeat(12000)}`;
  says(`Set t to "${long}"\nsay the count of t`, String(70000 + 24000));
});

test('invisible and direction-changing characters in text are kept, and compiled Rust builds', { skip }, () => {
  says('Set x to "‮abc​|⁦q z"\nsay the count of x', '10');
});

test('a name that is only "_" works on every target (a keyword in Java, a pattern in Rust)', { skip }, () => {
  says('Set _ to 1\nsay _\nFor each _ in [5, 6]:\n  say _\nSet __ to 2\nsay __ + _', '1\n5\n6\n8');
});

test('round to negative places rounds whole numbers too, half away from zero', { skip }, () => {
  says('say round 1250 to -2 places\nsay round -1250 to -2 places\nsay round 1249 to -2 places\nsay round 7 to -3 places\nsay round 1234.5 to -2 places\nsay round $1234.5 to -2 places',
    '1300\n-1300\n1200\n0\n1200\n$1,200.00');
});

test('zero is never shown with a minus sign', { skip }, () => {
  says('say round -0.04 to 1 places\nsay 0.0 / -3\nsay -0.0 * 5\nsay [round -0.04 to 1 places]\nsay "{0.0 / -3}"', '0\n0\n0\n[0]\n0');
});

test('a file with no steps (empty, blank, or only notes) is an empty program: it checks clean and runs', () => {
  for (const text of ['', '\n\n  \n', '# just a note\n\n# another\n']) {
    for (const args of [['check', 'main.thunder'], ['run', 'main.thunder', '--engine', 'thunder']]) {
      const r = cli(args, { 'main.thunder': text });
      assert.equal(r.status, 0, `${JSON.stringify(text)} ${args[0]}: ${r.err}`);
      assert.doesNotMatch(r.err + r.out, /mission|decision/);
    }
  }
});

test('a byte order mark at the start of a file is not text', { skip }, () => {
  says('\uFEFFsay "hi"\nsay 2', 'hi\n2');
});

test('a function that never stops calling itself is named plainly, with the repeated callers said once', { skip }, () => {
  const r = runBoth('To f:\n  Receive n\n  Give f with n + 1\n\nTo g:\n  Receive n\n  Give f with n\n\nsay g with 1');
  assert.equal(r.status, 1);
  assert.match(r.err, /^main\.thunder, line 3 \(reached from line 3, \d+ times over, then line 7, then line 9\): A function called itself too deeply \(more than 997 calls inside each other\), so it was stopped\. .*\[TC512\]$/);
  assert.doesNotMatch(r.err, /Python code/);
  assert.ok(r.err.length < 400, 'one short line, not thousands of "then line 3"');
});

test('format refuses a binary file and a file with a line it can\'t read, with --check too, and changes neither', () => {
  const bin = String.fromCharCode(0, 1, 2, 250, 251) + 'garbage\u0000';
  for (const args of [['format', '--check', 'main.thunder'], ['format', '--write', 'main.thunder']]) {
    const b = cli(args, { 'main.thunder': bin });
    assert.equal(b.status, 1);
    assert.match(b.err, /main\.thunder is not a text file, so it was not formatted/);
    const broken = cli(args, { 'main.thunder': 'say "no end\n' });
    assert.equal(broken.status, 1);
    assert.match(broken.err, /line 1: This text is missing its closing quote/);
    assert.match(broken.err, /was not formatted: fix the problem above first/);
  }
  assert.equal(cli(['format', '--check', 'main.thunder'], { 'main.thunder': 'say 1\n' }).status, 0);
});

test('misspelt keywords get "did you mean", and a call of an unknown "To" block names it', () => {
  const first = (src) => compileCore(src, { file: 'main.thunder' }).diagnostics[0];
  assert.deepEqual([first('sya "hi"').code, first('sya "hi"').hint], ['TC401', 'Did you mean "say"?']);
  for (const [src, word, near] of [['Set x to 1\nWen x is 1:\n  say x', 'Wen', 'When'], ['Fro each y in [1]:\n  say y', 'Fro', 'For'],
    ['Set x to 1\nIf x is 1:\n  say x\nOtherwse:\n  say 2', 'Otherwse', 'Otherwise'], ['Repaet 3 times:\n  say 1', 'Repaet', 'Repeat']]) {
    const d = first(src);
    assert.equal(d.code, 'TC401', src);
    assert.equal(d.message, `I don't know how to '${word}' yet.`);
    assert.equal(d.hint, `Did you mean "${near}"?`);
  }
  const unknown = first('say frobnicate with 1');
  assert.equal(unknown.code, 'TC201');
  assert.equal(unknown.message, 'I don\'t know a "To" block called "frobnicate".');
  assert.equal(first('To double:\n  Receive n\n  Give n * 2\n\nsay doubel with 2').hint, 'Did you mean "double"?');
});

// Last: every program above, compiled to C# and built together, gives the same result (see core-engines.mjs).
csharpAgrees(test);
