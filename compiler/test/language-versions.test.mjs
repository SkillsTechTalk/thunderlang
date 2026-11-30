// Versions of languages (docs/language-versions.md): what a file's version is, and what that changes in its reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readCode } from '../src/read.mjs';
import { readRepo } from '../src/read-repo.mjs';
import { collectReadableFiles } from '../src/read-repo-fs.mjs';
import { versionOf, compareVersions, requirement, projectVersions, versionsNear, blankTexts, versionSays } from '../src/language-versions.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const EXCEPT = 'def f(a):\n    try:\n        g(a)\n    except ValueError, TypeError:\n        return 1\n    return 2\n';
const handler = (r) => r.items.find((i) => i.name === 'f').steps[0].handlers[0];

test('except A, B: is read by version, and says both meanings when the version is not known', () => {
  const open = handler(readCode(EXCEPT, { language: 'python', allSteps: true }));
  assert.match(open.says, /^If ValueError goes wrong \(Python 3\.14 and newer: or TypeError; Python 2: the error is then called TypeError\)$/);
  assert.deepEqual(open.depends.map((d) => d.versions), ['Python 2', 'Python 3.14 and newer']);
  assert.equal(readCode(EXCEPT, { language: 'python', allSteps: true }).items.find((i) => i.name === 'f').completeness.level, 'partly explained');
  assert.equal(handler(readCode(EXCEPT, { language: 'python', allSteps: true, languageVersion: '2.7' })).says, 'If ValueError goes wrong');
  assert.equal(handler(readCode(EXCEPT, { language: 'python', allSteps: true, languageVersion: '3.15' })).says, 'If ValueError or TypeError goes wrong');
  // Syntax elsewhere in the file settles it.
  assert.equal(handler(readCode(`${EXCEPT}\ndef g(a):\n    print "x"\n`, { language: 'python', allSteps: true })).says, 'If ValueError goes wrong');
  assert.equal(handler(readCode(`${EXCEPT}\ndef g[T](a: T) -> T:\n    return a\n`, { language: 'python', allSteps: true })).says, 'If ValueError or TypeError goes wrong');
  // except E, e: with a name is Python 2 in practice, but an undecided file still claims neither.
  const python = { atLeast: '3.14', before: null, from: 'pyproject.toml' };
  assert.equal(handler(readCode(EXCEPT, { language: 'python', allSteps: true, versions: { python } })).says, 'If ValueError or TypeError goes wrong');
});

test('a Go loop variable captured by a function: by the go line in go.mod', () => {
  const src = 'package p\n\nfunc f(xs []int) {\n\tfor _, x := range xs {\n\t\tgo func() {\n\t\t\tprint(x)\n\t\t}()\n\t}\n}\n';
  const step = (o) => readCode(src, { language: 'go', allSteps: true, ...o }).items.find((i) => i.name === 'f').steps[0];
  assert.deepEqual(step({ versions: projectVersions([{ path: 'go.mod', source: 'module m\n\ngo 1.21\n' }]) }).depends.map((d) => d.versions), ['Go before 1.22']);
  assert.equal(step({ versions: projectVersions([{ path: 'go.mod', source: 'module m\n\ngo 1.27\n' }]) }).depends, undefined);
  assert.deepEqual(step({}).depends.map((d) => d.versions), ['Go before 1.22', 'Go 1.22 and newer']);
  const passed = src.replace('go func() {', 'go func(x int) {').replace('}()', '}(x)');
  assert.equal(readCode(passed, { language: 'go', allSteps: true }).items.find((i) => i.name === 'f').steps[0].depends, undefined);
});

test('marks: each version, and code that only looks like one', () => {
  const py = (s) => { const v = versionOf(s, 'python'); return v && [v.atLeast, v.before]; };
  for (const s of ['print "x"', 'print x', 'print >>out, x', 'raise E, "x"', 'except (A, B), e:', 'if a <> b:', 'exec "x"', 'x = 0777', 'x = 10L', 'def f((a, b)):', 'def f(c, (a, b)):']) assert.deepEqual(py(s), [null, '3'], s);
  for (const [s, v] of [['nonlocal x'.replace(/^/, '  '), '3'], ['async def f():', '3.5'], ['if (n := 3):', '3.8'], ['match x:', '3.10'], ['except* E:', '3.11'], ['def f[T](x):', '3.12'], ['type X = int', '3.12'], ['x = t"a"', '3.14']]) assert.deepEqual(py(s), [v, null], s);
  for (const s of ['print("x")', 'print (x)', 'print = 3', 'x = print', '"print x"', "'''\nprint x\n'''", '# print x', 'x = 0', 'x = 00', 'x = 1.0777', 'x = 0.5', 'match = 3', 'match.group(1)', 'type(x)', 'type = 3', 'exec(code)', 'x = "a <> b"', 'part"', 'raise E("a, b")', 'print in xs']) assert.equal(py(s), null, s);
  assert.deepEqual(versionOf('print "x"\nasync def f():\n', 'python').conflict, true);
  const php = (s) => { const v = versionOf(`<?php\n${s}`, 'php'); return v && [v.atLeast, v.before]; };
  assert.deepEqual(php('$a = $b ?? 1;'), ['7', null]);
  assert.deepEqual(php('$s |> trim(...);'), ['8.5', null]);
  assert.deepEqual(php('while (list($k) = each($a)) {}'), [null, '8']);
  assert.equal(php('$c->each($fn);'), null);
  assert.equal(php('$a = "x ?? y |> z";'), null);
});

test('requirements and project files', () => {
  assert.ok(compareVersions('3.9', '3.14') < 0 && compareVersions('3.14', '3.14.0') === 0);
  const t = (s) => { const r = requirement(s); return r && [r.atLeast, r.before]; };
  assert.deepEqual(t('>=3.9,<4'), ['3.9', '4']);
  assert.deepEqual(t('^8.1'), ['8.1', '9']);
  assert.deepEqual(t('~=3.9.2'), ['3.9.2', '3.10']);
  assert.deepEqual(t('3.12'), ['3.12', '3.13']);
  assert.deepEqual(t('==2.7.*'), ['2.7', '2.8']);
  assert.deepEqual(t('^7.4 || ^8.0'), ['7.4', null]);
  assert.equal(t('<4 || >=5'), null);
  assert.equal(t('*'), null);
  const files = [
    { path: 'pyproject.toml', source: '[project]\nrequires-python = ">=3.14"\n' },
    { path: 'old/setup.py', source: 'setup(python_requires="<3")\n' },
    { path: 'composer.json', source: '{"require":{"php":"^7.4"}}' },
  ];
  assert.deepEqual(versionsNear('src/a.py', files).python, { atLeast: '3.14', before: null, from: 'pyproject.toml' });
  assert.deepEqual(versionsNear('old/x/a.py', files).python, { atLeast: null, before: '3', from: 'setup.py' });
  assert.equal(versionsNear('older/a.py', files).python.atLeast, '3.14');
  const php = readCode('<?php\nfunction f($a) {\n  return $a == 0;\n}\n', { language: 'php', versions: versionsNear('a.php', files) });
  assert.ok(php.limitations.some((l) => /PHP before 8/.test(l)));
  // The file's own syntax wins over the project when they disagree.
  const v = versionOf('print "x"', 'python', { project: { atLeast: '3.14', before: null, from: 'pyproject.toml' } });
  assert.deepEqual([v.atLeast, v.before], [null, '3']);
  assert.match(versionSays(v, 'python'), /before 3 \(a print statement, line 1; pyproject\.toml says otherwise/);
  assert.equal(readCode('def f(a):\n    return a\n', { language: 'python' }).version, undefined, 'no evidence, no claim');
});

test('blanking keeps lines and columns', () => {
  for (const [l, s] of [['python', 'x = "a#b" # c\ny = """p\nq"""\nz'], ['go', 'a := `x\n"y` // z\nb'], ['php', "<?php # x\n#[A]\n$a = 'b\nc';"]]) {
    const b = blankTexts(s, l);
    assert.equal(b.length, s.length);
    assert.deepEqual(b.split('\n').map((x) => x.length), s.split('\n').map((x) => x.length));
  }
  assert.match(blankTexts('<?php\n#[A]', 'php'), /#\[A\]/);
});

test('thunder read uses the project\'s files, and --language-version says otherwise', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-versions-'));
  try {
    mkdirSync(join(dir, '.git')); mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'pyproject.toml'), '[project]\nrequires-python = ">=3.14"\n');
    writeFileSync(join(dir, 'src', 'a.py'), EXCEPT);
    const run = (...a) => spawnSync(process.execPath, [CLI, 'read', join(dir, 'src', 'a.py'), '--json', ...a], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    assert.equal(JSON.parse(run().stdout).version.atLeast, '3.14');
    assert.equal(JSON.parse(run('--language-version', '2.7').stdout).version.exact, '2.7');
    const text = spawnSync(process.execPath, [CLI, 'read', join(dir, 'src', 'a.py')], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
    assert.match(text, /Read as python 3\.14 or newer \(pyproject\.toml\)\./);
    const repo = readRepo(collectReadableFiles(dir));
    assert.equal(repo.files.find((f) => f.path === 'src/a.py').version.atLeast, '3.14');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('TypeScript 7: types are checked with its tsc, and running on an older Node says what to install', async () => {
  const { typescriptRunner, typecheckTypeScript } = await import('../src/core/typescript-run.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'thunder-ts7-'));
  try {
    const pkg = join(dir, 'node_modules', 'typescript');
    mkdirSync(join(pkg, 'bin'), { recursive: true });
    // As TypeScript 7 is published: no API at ".", and bin/tsc is not in exports.
    writeFileSync(join(pkg, 'package.json'), '{"name":"typescript","version":"7.0.2","exports":{"./package.json":"./package.json",".":"./version.cjs"}}');
    writeFileSync(join(pkg, 'version.cjs'), 'exports.version = "7.0.2";');
    writeFileSync(join(pkg, 'bin', 'tsc'), 'console.log("main.ts(1,7): error TS2322"); process.exit(1);');
    const r = typescriptRunner({ nodeVersion: '20.1.0', searchFrom: [dir], searchDefaults: false });
    assert.match(r.error, /7\.0\.2, which can check types but not run TypeScript/);
    assert.equal(r.ts, undefined);
    assert.deepEqual(typecheckTypeScript(dir), { ok: false, output: 'main.ts(1,7): error TS2322' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('compiled Python names every kind a data type or an optional field uses, so it loads before Python 3.14 too', async () => {
  const { compileCore } = await import('../src/core/index.mjs');
  const py = (src) => { const r = compileCore(src, { file: 'main.thunder' }); assert.deepEqual(r.diagnostics, []); return r.python; };
  const shape = py('A Shape is one of:\n  Circle with radius as number\n  Dot\n');
  assert.match(shape, /^from decimal import Decimal$/m);
  assert.match(shape, /radius: Decimal \| None = None/);
  const note = py('A Note has:\n  Date is optional date\n  Due is optional date\n  Price is optional money\n');
  assert.match(note, /^from datetime import date$/m);
  assert.match(note, /^from thunder_runtime import .*\bMoney\b/m);
  assert.match(note, /due: date \| None = None/);
});
