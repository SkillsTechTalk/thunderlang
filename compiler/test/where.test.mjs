// A crash in someone's own app, in each language's own words, read back as Thunder lines. The apps are real: built, run, and left to crash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crashes, frameOf, whereIs } from '../src/where.mjs';
import { friendlyProblem } from '../src/friendly-problem.mjs';

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const RULES = `A Seat has:
  row is a whole number
  price is money
  Never allow a negative price

To portion with n as a whole number:
  To half with k as a whole number:
    Give 10 / k
  Set first to half with n + 1
  Set second to half with n
  Give first + second

To reprice with p as money:
  Set spot to a Seat with row 1 and price $1
  Set spot's price to p
  Give spot

To down with n as a whole number:
  If n is 0:
    Give 1 / n
  Give down with n - 1

To shares with xs as a list of whole number:
  Give 6 / x for each x in xs

To closed:
  Stop with "not today: it is closed, line 3"
`;
// What to call, how Thunder says it, and the lines it must name, the innermost first.
const CALLS = [['portion', 'portion with 0', '0'], ['reprice', 'reprice with $0 - $2', 'M'], ['down', 'down with 3', '3'], ['shares', 'shares with [1, 0]', 'L'], ['closed', 'closed', '']];
const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000 }).status === 0;
const jdk = process.env.THUNDER_JAVA_HOME ? (x) => join(process.env.THUNDER_JAVA_HOME, 'bin', x) : (x) => x;
const build = (d, t) => { const r = spawnSync(process.execPath, [CLI, 'build', 'Rules.thunder', '--target', t], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); };
const value = (v, m) => m[v] ?? (v === '' ? '' : m.n(v));
const copy = (from, to) => { mkdirSync(to, { recursive: true }); for (const e of readdirSync(from, { withFileTypes: true })) if (e.isFile()) copyFileSync(join(from, e.name), join(to, e.name)); };
/** Each app: prepare it once, then run it with the name of the function to call. */
const APPS = {
  python: { needs: has('python3'), file: 'app.py', make: (d) => writeFileSync(join(d, 'app.py'), `import sys; sys.path.insert(0, 'generated/python')\nimport rules\nfrom thunder_runtime import Money\n${CALLS.map(([f, , v]) => `def call_${f}(): return rules.${f}(${value(v, { M: 'Money("-2")', L: '[1, 0]', n: String })})\n`).join('')}globals()['call_' + sys.argv[1]]()\n`), run: ['python3', ['app.py']] },
  typescript: { needs: Number(process.versions.node.split('.')[0]) >= 22, file: 'app.ts', make: (d) => writeFileSync(join(d, 'app.ts'), `import * as rules from './generated/typescript/rules.ts';\nimport * as T from './generated/typescript/thunder_runtime.mjs';\nconst calls: any = {\n${CALLS.map(([f, , v]) => `  ${f}() { return rules.${f}(${value(v, { M: 'T.money("-2")', L: '[1n, 0n]', n: (x) => `${x}n` })}); },\n`).join('')}};\ncalls[process.argv[2]]();\n`), run: [process.execPath, ['--experimental-strip-types', 'app.ts']] },
  csharp: { needs: has('dotnet'), file: 'App.cs', make(d) {
    copy(join(d, 'generated/csharp'), join(d, 'cs')); rmSync(join(d, 'cs/Program.cs'));
    writeFileSync(join(d, 'cs/App.cs'), `using Thunder; using ThunderProgram;\nstatic class App {\n${CALLS.map(([f, , v]) => `  static object Call_${f}() => M_rules.${f}(${value(v, { M: 'T.money("-2")', L: 'T.list(new System.Numerics.BigInteger(1), new System.Numerics.BigInteger(0))', n: (x) => `new System.Numerics.BigInteger(${x})` })});\n`).join('')}  static void Main(string[] a) { M_rules.Init(); ${CALLS.map(([f]) => `if (a[0] == "${f}") Call_${f}();`).join(' ')} }\n}\n`);
    const r = spawnSync('dotnet', ['build', '-v', 'q', '-o', 'out'], { cwd: join(d, 'cs'), encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout); }, run: ['dotnet', ['cs/out/ThunderProgram.dll']] },
  java: { needs: has(jdk('javac')), file: 'Main.java', make(d) {
    writeFileSync(join(d, 'Main.java'), `import app.Rules; import thunder.T;\npublic class Main {\n${CALLS.map(([f, , v]) => `  static Object call_${f}() { return Rules.${f}(${value(v, { M: 'T.money("-2")', L: 'T.list(T.i("1"), T.i("0"))', n: (x) => `T.i("${x}")` })}); }\n`).join('')}  public static void main(String[] a) { ${CALLS.map(([f]) => `if (a[0].equals("${f}")) call_${f}();`).join(' ')} }\n}\n`);
    const r = spawnSync(jdk('javac'), ['-d', 'classes', 'generated/java/app/Rules.java', 'generated/java/thunder/ThunderRuntime.java', 'generated/java/thunder/T.java', 'Main.java'], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }, run: [jdk('java'), ['-cp', 'classes', 'Main']] },
  go: { needs: has('go', ['version']), file: 'app.go', make(d) {
    copy(join(d, 'generated/go'), join(d, 'gogo')); copy(join(d, 'generated/go/thunder'), join(d, 'gogo/thunder')); for (const f of ['thunder_main.go', 'run_tests.go']) rmSync(join(d, 'gogo', f));
    writeFileSync(join(d, 'gogo/app.go'), `package main\n\nimport (\n\t"os"\n\tT "thunderprogram/thunder"\n)\n\n${CALLS.map(([f, , v]) => `func call_${f}() T.V { return ${f}(${value(v, { M: 'T.M("-2")', L: 'T.NewList(T.I(1), T.I(0))', n: (x) => `T.I(${x})` })}) }\n`).join('')}func main() {\n\tkeep_rules()\n\tmap[string]func() T.V{${CALLS.map(([f]) => `"${f}": call_${f}`).join(', ')}}[os.Args[1]]()\n}\n`);
    const r = spawnSync('go', ['build', '-o', 'appgo', '.'], { cwd: join(d, 'gogo'), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }, run: ['./gogo/appgo', []] },
  rust: { needs: has('cargo'), file: 'main.rs', make(d) {
    copy(join(d, 'generated/rust'), join(d, 'rs'));
    writeFileSync(join(d, 'rs/main.rs'), `mod m_rules;\nuse thunder_runtime as T;\n${CALLS.map(([f, , v]) => `fn call_${f}() -> T::Value { m_rules::${f}(${value(v, { M: 'T::money("-2")', L: 'T::list(vec![T::int_n(1), T::int_n(0)])', n: (x) => `T::int_n(${x})` })}) }\n`).join('')}fn main() {\n    m_rules::init();\n    match std::env::args().nth(1).unwrap().as_str() { ${CALLS.map(([f]) => `"${f}" => { call_${f}(); }`).join(' ')} _ => {} }\n}\n`);
    const r = spawnSync('cargo', ['build', '--offline', '-q'], { cwd: join(d, 'rs'), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }, run: ['./rs/target/debug/program', [], { RUST_BACKTRACE: '1' }] },
};

const inTemp = (fn) => { const d = mkdtempSync(join(tmpdir(), 'thunder-where-')), was = process.cwd(); try { writeFileSync(join(d, 'Rules.thunder'), RULES); process.chdir(d); return fn(process.cwd()); } finally { process.chdir(was); rmSync(d, { recursive: true, force: true }); } };
/** What Thunder itself says when it runs the same call. */
const wanted = (d, call) => { writeFileSync(join(d, 'Run.thunder'), `${RULES}\nSay ${call}\n`); const r = spawnSync(process.execPath, [CLI, 'run', 'Run.thunder'], { cwd: d, encoding: 'utf8' }); const m = /line (\d+)(?: \(reached from (.*?)\))?: (.*?) {2}\[/.exec(r.stderr); assert.ok(m, r.stderr + r.stdout); return { lines: [m[1], ...(m[2] ?? '').split(', then ').flatMap((x) => { const [, l, n] = /line (\d+)(?:, (\d+) times)?/.exec(x) ?? []; return Array(Number(n ?? 1)).fill(l); })].filter(Boolean).slice(0, -1), message: m[3] }; };

for (const [target, app] of Object.entries(APPS)) {
  test(`a crash in a ${target} app is the Thunder lines Thunder itself would name`, { skip: app.needs ? false : `${target} is not on this computer`, timeout: 600000 }, () => inTemp((d) => {
    build(d, target); app.make(d);
    for (const [f, call] of CALLS) {
      const [cmd, args, env] = app.run, r = spawnSync(cmd, [...args, f], { cwd: d, encoding: 'utf8', env: { ...process.env, ...env } }); assert.notEqual(r.status, 0, `${f} should crash`);
      const want = wanted(d, call), got = whereIs(r.stderr), c = got[0], lines = c.path.flatMap((l) => Array(l.times ?? 1).fill(String(l.line)));
      assert.equal(got.length, 1, `${f}: one crash\n${r.stderr}`); const once = (xs) => (f === 'shares' ? [...new Set(xs)] : xs); // (one sentence, two pieces of code: it may be said once or twice)
      assert.deepEqual(once(lines), once(want.lines), `${f}\n${r.stderr}\n${JSON.stringify(c, null, 1)}`);
      assert.deepEqual(c.notes, [], f); assert.equal(c.sure, true, f); assert.equal(c.message, want.message, f);
      assert.equal(c.yours?.file.split('/').pop(), app.file, `${f}\n${r.stderr}`); assert.match(readFileSync(join(d, c.yours.file.includes('/') || c.yours.file === app.file ? c.yours.file : ''), 'utf8').split('\n')[c.yours.line - 1], new RegExp(f), f);
      for (const l of c.path) assert.equal(l.text, RULES.split('\n')[l.line - 1].trim());
      // rustup's Rust names its standard library /rustc/<commit>/library/… (Homebrew's: …/rustlib/src/rust/library/…).
      if (target === 'rust') { const rustup = r.stderr.replace(/\S*\/rustlib\/src\/rust\/library\//g, '/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/'); assert.equal(whereIs(rustup)[0].yours?.file.split('/').pop(), app.file, `${f} (rustup paths)\n${rustup}`); }
    }
  }));
}

test('no line is guessed: another build, a changed rule, two builds, a server\'s path', { skip: APPS.python.needs ? false : 'python3 is not on this computer' }, () => inTemp((d) => {
  build(d, 'python'); APPS.python.make(d);
  const r = spawnSync('python3', ['app.py', 'portion'], { cwd: d, encoding: 'utf8' }), at = join(d, 'generated/python/rules.py'), good = readFileSync(at, 'utf8');
  const server = r.stderr.replaceAll(d, '/srv/app'); assert.equal(whereIs(server)[0].sure, true); // (the same build, on another computer)
  writeFileSync(at, good.replace('\n\n', '\n# a line\n\n')); let c = whereIs(server)[0]; assert.equal(c.sure, false); assert.match(c.notes.join(), /not the line the crash quotes/); assert.deepEqual(c.path, []);
  writeFileSync(at, good); const short = r.stderr.replaceAll(/, line \d+, in portion_half/g, ', line 9999, in portion_half'); assert.match(whereIs(short)[0].notes.join(), /names line 9999/);
  const other = r.stderr.split('\n').filter((l) => !/^ {4}/.test(l)).join('\n').replace(/, in portion_half/, ', in reprice'); assert.match(whereIs(other)[0].notes.join(), /the crash says reprice/);
  appendFileSync(join(d, 'Rules.thunder'), '\n# later\n'); c = whereIs(r.stderr)[0]; assert.equal(c.sure, false); assert.match(c.notes.join(), /has changed since this code was built/); assert.equal(c.path[0].text, null);
  writeFileSync(join(d, 'Rules.thunder'), RULES); mkdirSync(join(d, 'old')); spawnSync('cp', ['-r', join(d, 'generated'), join(d, 'old/generated')]);
  assert.match(whereIs(server)[0].notes.join(), /could be .* or .*--built/); assert.equal(whereIs(server, { built: 'generated' })[0].sure, true);
}));

test('what is not a crash, and lines from a log', () => {
  assert.deepEqual(crashes('all is well\nshop.py is 19 lines long'), []); assert.equal(frameOf('look at this (it is fine)'), null);
  assert.deepEqual(frameOf('   at Shop.<average>b__0(Object x) in C:\\app\\shop.cs:line 12'), { path: 'C:\\app\\shop.cs', line: 12, name: '<average>b__0' });
  assert.deepEqual(frameOf('\tat app.deep.Shop.lambda$average$0(Shop.java:20)'), { path: 'app/deep/Shop.java', line: 20, name: 'lambda$average$0' });
  const log = whereIs('2026-12-19 10:00:01 ERROR Shop.thunder, line 7 (reached from line 10, 4 times over): You divided by zero.  [TC501]', { built: 'no-such-folder' })[0];
  assert.deepEqual(log.path.map((l) => [l.file, l.line, l.times]), [['Shop.thunder', 7, undefined], ['Shop.thunder', 10, 4]]); assert.equal(log.sure, false);
});

test('a message reached through several lines is still said without its place', () => {
  const p = friendlyProblem('main.thunder, line 7 (reached from line 10, 4 times over, then line 15): You divided by zero.  [TC501]');
  assert.equal(p.message, 'You divided by zero.'); assert.equal(p.line, 7);
});
