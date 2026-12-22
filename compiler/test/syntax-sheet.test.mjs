// The syntax sheet in @skillstech/thunderlang/learn: every example runs on the Thunder engine and prints what the sheet
// says; its Python prints what the sheet says Python prints; every link names a real tutorial chapter or course module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { thunderSyntax, SYNTAX_SCHEMA } from '../src/learn.mjs';
import { SYNTAX_FORMS } from '../src/syntax-sheet.mjs';
import { COMPILER_VERSION } from '../src/emit.mjs';

const docs = new URL('../../docs/', import.meta.url);
// The in-depth algorithms course's module addresses (app.skillstechtalk.com/learn/algorithms/module/<slug>).
const DSA_MODULES = new Set(['python-for-coding-interviews', 'python-foundations-and-complexity', 'arrays-dynamic-arrays-recursion',
  'linked-lists', 'stacks-queues-and-deques', 'binary-trees-and-binary-search-trees', 'bst-operations-and-skip-lists',
  'priority-queues-and-heaps', 'hash-tables', 'avl-trees', 'two-four-trees-and-b-trees', 'iterative-sorting',
  'divide-and-conquer-sorting-and-selection', 'pattern-matching', 'graphs-and-shortest-paths',
  'greedy-algorithms-and-minimum-spanning-trees', 'dynamic-programming', 'advanced-uninformed-search', 'informed-search',
  'adversarial-search', 'constraint-satisfaction', 'advanced-graph-algorithms', 'sequential-decision-making',
  'advanced-structures', 'problem-solving-patterns', 'optimization', 'computational-complexity']);

test('the sheet names its schema and the language version, and every form is in a section', () => {
  const s = thunderSyntax();
  assert.equal(s.schema, SYNTAX_SCHEMA);
  assert.equal(s.languageVersion, COMPILER_VERSION);
  const ids = s.sections.flatMap((x) => x.forms.map((f) => f.id));
  assert.equal(ids.length, SYNTAX_FORMS.length);
  assert.equal(new Set(ids).size, ids.length, 'form ids are unique');
  for (const sec of s.sections) assert.ok(sec.forms.length >= 1 && sec.title && sec.idea, sec.id);
});

test('a form whose example does not print what the sheet says cannot be built', () => {
  const f = SYNTAX_FORMS.find((x) => x.id === 'becomes');
  const saved = f.prints;
  f.prints = '16';
  try { assert.throws(() => thunderSyntax(), /"becomes": the sheet says it prints "16", but it prints "15"/); }
  finally { f.prints = saved; }
});

test('every link names a real tutorial chapter or algorithms module', () => {
  const chapters = new Set(readdirSync(docs).filter((n) => /^learn-\d\d-.*\.md$/.test(n)).map((n) => n.slice(0, -3)));
  for (const f of SYNTAX_FORMS) {
    assert.ok(f.learn || f.dsa, `${f.id} links somewhere to learn it`);
    if (f.learn) assert.ok(chapters.has(f.learn), `${f.id}: ${f.learn} is a tutorial chapter`);
    if (f.dsa) assert.ok(DSA_MODULES.has(f.dsa), `${f.id}: ${f.dsa} is an algorithms module`);
  }
});

test('the 2.7.0 forms are on the sheet: Set and becomes, Swap, below, separate lists, queues, heaps, counting', () => {
  const all = SYNTAX_FORMS.map((f) => f.thunder).join('\n');
  for (const form of [/ becomes /, /^Swap /m, / below 4/, /3 separate lists/, /a queue of /, /to the front of /, /in heap order/, /count of each item in/, /count below .* in sorted/, /Skip to the next one when/, /Leave the loop when/])
    assert.match(all, form);
});

const python = (() => { try { execFileSync('python3', ['--version']); return true; } catch { return false; } })();
test('each Python example prints what the sheet says Python prints', { skip: !python && 'python3 not found' }, () => {
  for (const f of SYNTAX_FORMS.filter((x) => !x.test)) {
    const out = execFileSync('python3', ['-I', '-c', f.python], { encoding: 'utf8' }).replace(/\n$/, '');
    assert.equal(out, f.pythonPrints ?? f.prints, f.id);
  }
});

test('the learn export types describe the sheet', () => {
  const d = readFileSync(new URL('../src/learn.d.mts', import.meta.url), 'utf8');
  assert.match(d, /export function thunderSyntax\(\): ThunderSyntax;/);
  assert.ok(existsSync(new URL('../src/syntax-sheet.mjs', import.meta.url)));
});
