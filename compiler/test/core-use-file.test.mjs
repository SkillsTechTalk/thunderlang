// Files that use each other (Use "rules.thunder"): the same output in every language here, and a plain sentence when
// a file is missing, broken, or needed both ways round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { compileFiles, besides, filesUsed } from '../src/core/files.mjs';
import { compileCore } from '../src/core/index.mjs';
import { PY, CS, RS, GO, TS } from './core-engines.mjs';
import { JDK } from './java-conformance.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const thunder = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
function folder(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-files-'));
  try { for (const [n, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), t); } return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const KINDS = 'Keep limit at 3\nA Pet has:\n  Name is text\n  Age is whole number\n  Never allow a negative age\nSay "never printed"\n';
const RULES = 'Use "shared/kinds.thunder"\nTo grown with pet as Pet:\n  Give pet\'s age is at least limit\nTest "grown":\n  Expect grown with a Pet with name "x" and age 3 to be yes\n';
const MAIN = 'Use "rules.thunder"\nUse "shared/kinds.thunder"\nSet rex to a Pet with name "Rex" and age 4\nWhen grown with rex:\n  Say "{rex\'s name} is grown, limit {limit}"\nSet rex\'s age to 0 - 1\n';
const ALL = { 'main.thunder': MAIN, 'rules.thunder': RULES, 'shared/kinds.thunder': KINDS };
const ways = [['--engine', 'thunder'], ...(PY.error ? [] : [[]]), ...(TS.error ? [] : [['--target', 'typescript']]), ...(CS.error ? [] : [['--target', 'csharp']]), ...(RS.error ? [] : [['--target', 'rust']]), ...(GO.error ? [] : [['--target', 'go']]), ...(JDK.error ? [] : [['--target', 'java']])];

for (const way of ways) {
  test(`a program in three files runs the same with ${way.join(' ') || 'Python'}`, () => folder(ALL, (dir) => {
    const r = thunder(['run', 'main.thunder', ...way], dir);
    assert.equal(r.stdout.trim().split('\n').at(-1), 'Rex is grown, limit 3', r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /never printed/);
    assert.match(r.stderr, /Never allow a negative age .*\[TC504\]/);
    assert.equal(r.status, 1);
  }));
}

const said = (files, path) => compileFiles(Object.entries(files).map(([p, source]) => ({ path: p, source, module: p.replace(/\W/g, '_') }))).find((r) => r.path === path).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

test('what is wrong between files is said once, at the Use line', () => {
  assert.deepEqual(said({ 'a.thunder': 'Use "b.thunder"\nSay twice with 2\n' }, 'a.thunder'), ['1 TC414 I can\'t find "b.thunder" from here.']);
  assert.deepEqual(said({ 'a.thunder': 'Use "a.thunder"\n' }, 'a.thunder'), ['1 TC414 A file can\'t use itself.']);
  assert.deepEqual(said({ 'a.thunder': 'Use "b.thunder"\n', 'b.thunder': '\nUse "a.thunder"\n' }, 'b.thunder'), ['2 TC414 "a.thunder" uses this file already, so each would need the other one first.']);
  assert.deepEqual(said({ 'a.thunder': 'Use "b.thunder"\nSay twice with 2\n', 'b.thunder': 'Say nope\n' }, 'a.thunder'), ['1 TC414 "b.thunder" has problems, so what it gives can\'t be used yet.']);
  const twice = 'To twice with n as whole number:\n  Give n * 2\n';
  assert.match(said({ 'a.thunder': 'Use "b.thunder"\nUse "c.thunder"\n', 'b.thunder': twice, 'c.thunder': twice }, 'a.thunder')[0], /^1 TC414 "twice" is in two of the files this one uses \(b\.thunder and c\.thunder\)/);
  assert.equal(compileCore('Use "b.thunder"\n').diagnostics[0].code, 'TC414');
});

test('paths are from the file that says them, and stay inside the folder given', () => {
  assert.equal(besides('src/app/main.thunder', '../rules.thunder'), 'src/rules.thunder');
  assert.equal(besides('/x/a.thunder', './b/c.thunder'), '/x/b/c.thunder');
  assert.equal(besides('a.thunder', '../b.thunder'), null);
  assert.equal(besides('/a.thunder', '../b.thunder'), null);
  assert.equal(besides('a.thunder', '/etc/b.thunder'), null);
  assert.deepEqual(filesUsed('# Use "no.thunder"\nuse "Yes.thunder"  # why\n'), [{ name: 'Yes.thunder', line: 2 }]);
});

test('two files can use the same library, and one project can hold two programs', { skip: PY.error ? 'no Python here' : false }, () => folder({
  'thunder.toml': '[project]\nname = "two"\n', 'src/rules.thunder': 'To twice with n as whole number:\n  Give n * 2\n',
  'src/base.thunder': 'Use math from Python\nTo root with n as whole number:\n  Give math.isqrt(n) as whole number\n',
  'src/server.thunder': 'Use math from Python\nUse "base.thunder"\nUse "rules.thunder"\nSay twice with (root with 49)\nSay math.isqrt(9) as whole number\n',
  'src/screens.thunder': 'Use "rules.thunder"\nScreen Home:\n  Show "{twice with 4}"\n',
}, (dir) => {
  const r = thunder(['run', 'src/server.thunder'], dir);
  assert.equal(r.stdout, '14\n3\n', r.stderr);
  const b = thunder(['build', 'src/screens.thunder', '--target', 'react'], dir);
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.ok(existsSync(join(dir, 'generated/react/rules.tsx')));
  assert.ok(!readdirSync(join(dir, 'generated/react')).includes('server.tsx'));
}));

test('thunder format reads a line with the names another file gives it', () => folder({ 'rules.thunder': 'A Pet has:\n  Name is text\n', 'main.thunder': 'Use "rules.thunder"\nSay   (a Pet with name ("Rex"))\'s name\n' }, (dir) => {
  const r = thunder(['format', 'main.thunder', '--check'], dir);
  assert.doesNotMatch(r.stderr, /TC/);
  assert.equal(thunder(['format', 'main.thunder', '--write'], dir).status, 0);
  assert.equal(thunder(['run', 'main.thunder', '--engine', 'thunder'], dir).stdout, 'Rex\n');
}));
