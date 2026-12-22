// Open sqlite.connect("shop.db") as shop: what a library opens is closed once when the block ends: at its end, after Give, after
// leaving a loop, and when a line fails. In every language whose libraries have something to open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { tokenizeLine } from '../src/thunder-tokens.mjs';
import { formatCore } from '../src/core/format.mjs';
import { findPython } from '../src/core/project.mjs';
import { findJava } from '../src/core/java-run.mjs';
import { goToolchain } from '../src/core/go-run.mjs';

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url)), hasDotnet = spawnSync('dotnet', ['--version'], { encoding: 'utf8' }).status === 0;
const run = (target, source, files = {}, shell = null) => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-open-'));
  try {
    for (const [f, t] of Object.entries({ 'main.thunder': source, ...files })) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), t); }
    const args = [CLI, 'run', 'main.thunder', '--target', target], r = shell ? spawnSync('sh', ['-c', `${shell} && exec "$0" "$@"`, process.execPath, ...args], { cwd: d, encoding: 'utf8' }) : spawnSync(process.execPath, args, { cwd: d, encoding: 'utf8' });
    return { out: r.stdout.trim().split(/\r?\n/), err: r.stderr, status: r.status };
  } finally { rmSync(d, { recursive: true, force: true }); }
};
// The same program for Python and TypeScript: a small library that writes down what it opens and closes.
const program = (use) => `${use}

To first letter with name as text:
  Open probe.start(name) as thing:
    Give thing.letter()

Say first letter with "apple"
Open probe.start("outer") as outer:
  Open probe.start("inner") as inner:
    Say outer.join(inner)
    Say inner.nope()
If this fails:
  Say "it failed"
Repeat 2 times:
  Open probe.start("loop") as thing:
    Leave the loop
Open probe.start("bad end") as thing:
  Say thing.letter()
If this fails:
  Say error
Open probe.start("bad end") as thing:
  Stop "the first problem"
If this fails:
  Say error
Open probe.start("same") as thing:
  Say "once"
Open probe.again() as thing:
  Say "again"
Open probe.plain() as thing:
  Say "never"
If this fails:
  Say error
Say probe.log()
`;
const WANT = ['a', 'outer+inner', 'it failed', 'b', /the end is bad/, 'the first problem', 'once', 'again', /nothing that closes it/, 'apple, inner, outer, loop, bad end, bad end, same, same'];
const right = (r) => { assert.equal(r.status, 0, r.err); r.out.forEach((l, i) => (WANT[i] instanceof RegExp ? assert.match(l, WANT[i]) : assert.equal(l, WANT[i]))); assert.equal(r.out.length, WANT.length); };

test('Python: closed once, in the right order, however the block ends', { skip: findPython().error ?? false }, () => right(run('python', program('Use probe as probe'), { 'probe.py': `LOG = []
class Thing:
    def __init__(self, name): self.name = name
    def letter(self): return self.name[0]
    def join(self, other): return self.name + "+" + other.name
    def close(self):
        LOG.append(self.name)
        if self.name == "bad end": raise OSError("the end is bad")
LAST = []
def start(name): LAST[:] = [Thing(name)]; return LAST[0]
def again(): return LAST[0]
def plain(): return object()
def log(): return ", ".join(LOG)
` })));
test('TypeScript: closed once, in the right order, however the block ends', { skip: Number(process.versions.node.split('.')[0]) < 22 && 'needs Node 22' }, () => right(run('typescript', program('Use "probe" from npm as probe'), { 'node_modules/probe/package.json': '{"name":"probe","version":"1.0.0","type":"module","main":"index.js"}', 'node_modules/probe/index.js': `const said = []; let last;
class Thing { constructor(name) { this.name = name; } letter() { return this.name[0]; } join(o) { return this.name + '+' + o.name; } close() { said.push(this.name); if (this.name === 'bad end') throw new Error('the end is bad'); } }
export const start = (name) => (last = new Thing(name)), again = () => last, plain = () => new (class Plain {})(), log = () => said.join(', ');
` })));
test('C#: the stream under a closed reader is closed too, after a failure as well', { skip: hasDotnet ? false : 'no .NET' }, () => {
  const r = run('csharp', `Use "System.IO.File" from .NET as files

files.WriteAllText("n.txt", "one")
Repeat 3 times:
  Open files.Open("n.txt", files.Exists("none")) as page:
    Say 1
  If this fails:
    Say "no such way to open"
Repeat 400 times:
  Open files.OpenText("n.txt") as page:
    Stop page.ReadToEnd()
  If this fails:
    Set last to error
Say last
Open files.ReadAllText("n.txt") as page:
  Say "never"
If this fails:
  Say error
`, {}, process.platform === 'win32' ? null : 'ulimit -n 256'); assert.equal(r.status, 0, r.err); assert.deepEqual(r.out.slice(-2, -1), ['one']); assert.match(r.out.at(-1), /String has nothing that closes it/);
});
test('Java: what is under a closed reader is closed too, after a failure as well', { skip: findJava().error ?? false }, () => {
  const r = run('java', `Use "java.io.StringReader" from Java as texts
Use "java.io.BufferedReader" from Java as readers
Use "java.util.UUID" from Java as ids

Set under to texts.new("hello")
Open readers.new(under) as page:
  Say page.readLine()
  Stop "oops"
If this fails:
  Say error
Say under.read()
If this fails:
  Say error
Open ids.randomUUID() as page:
  Say "never"
If this fails:
  Say error
`); assert.equal(r.status, 0, r.err); assert.deepEqual(r.out.slice(0, 2), ['hello', 'oops']); assert.match(r.out[2], /Stream closed/); assert.match(r.out[3], /UUID has nothing that closes it/);
});
test('Go: 400 files opened one after another, each failing, with room for 256', { skip: goToolchain().error ?? (process.platform === 'win32' && 'no ulimit') }, () => {
  // Built first, with no limit: the limit is for the program.
  const src = 'Use "os" from Go as system\n\nRepeat 400 times:\n  Open system.Open("main.thunder") as page:\n    Set last to page.Name()\n    Stop "oops"\n  If this fails:\n    Set why to error\nSay last\nSay why\nOpen system.Getenv("HOME") as page:\n  Say "never"\nIf this fails:\n  Say error\n';
  const r = run('go', src, {}, 'ulimit -n 256'); assert.equal(r.status, 0, r.err); assert.deepEqual(r.out.slice(0, 2), ['main.thunder', 'oops']); assert.match(r.out[2], /nothing that closes it/);
});
test('it can\'t get away, be closed twice, or be something nothing opened; it is written one way', () => {
  const codes = (body, use = 'Use sqlite3 as sqlite\n') => compileCore(`${use}${body}`, { file: 'm.thunder' }).diagnostics.filter((d) => d.severity !== 'warning').map((d) => `${d.line} ${d.code}`);
  const open = 'To f:\n  Open sqlite.connect(":memory:") as shop:\n';
  assert.deepEqual(codes(`${open}    shop.execute("x")\n  Give 1\n`), []); assert.deepEqual(codes(`${open}    Give shop\n`), ['4 TC221']); assert.deepEqual(codes(`${open}    Set other to [shop]\n  Give 1\n`), ['4 TC221']);
  assert.deepEqual(codes(`${open}    shop.close()\n  Give 1\n`), ['4 TC220']); assert.deepEqual(codes(`${open}    Give 1\n  Give shop\n`).slice(-1), ['5 TC201']);
  assert.deepEqual(codes('Open 5 as five:\n  Say 1\n'), ['2 TC305']); assert.deepEqual(codes('Open floats.sqrt(2.0) as x:\n  Say 1\n', 'Use "f64" from Rust as floats\n'), ['2 TC305']);
  const src = `Use sqlite3 as sqlite\n\n${open}    shop.execute("x")\n  Give 1\n`; assert.equal(formatCore(src).text ?? formatCore(src), src);
  const strict = compileCore('Use sqlite3 as sqlite\nOpen sqlite.connect("a") as shop:\n  Say 1\n', { file: 'm.thunder', strict: true }).looseEnds.map((d) => d.code); assert.ok(strict.includes('TC602'));
});

test('your own Python file next to the program is found, and never stands in for a module Python has', { skip: findPython().error ?? false }, () => {
  const r = run('python', 'Use prices as prices\nUse csv as csv\nSay prices.start\nSay csv.mine\nIf this fails:\n  Say "the real csv"\n', { 'prices.py': 'start = 5\n', 'csv.py': 'mine = 1\n' });
  assert.equal(r.status, 0, r.err); assert.deepEqual(r.out, ['5', 'the real csv']);
});

test('it is colored like every other line of Thunder', () => {
  const key = (line) => tokenizeLine(line).some((t) => t.text === 'Open' && t.cls === 'tok-key');
  assert.ok(key('  Open sqlite.connect("a") as shop:')); assert.ok(key('Open file "a" to read as orders:'));
});
