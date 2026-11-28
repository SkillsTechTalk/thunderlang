// Templates from data (roadmap D.4): templateOf(source, type) writes the shape of a function from a data definition
// (atomic, compound, either/or, recursive), checked as a draft whose only problems are holes. Filled in, a template
// runs the same on every engine and target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { templateOf, TEMPLATE_SCHEMA } from '../src/program.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runBoth, csharpAgrees } from './core-engines.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');

const TREE = 'A Tree is one of:\n  Leaf\n  Branch with left as Tree and value as number and right as Tree\n';
const PAYMENT = 'A Payment is one of:\n  Successful with amount as money\n  Declined with reason as text\n  Pending\n';
const FOLDER = 'A Folder is one of:\n  Empty\n  Full with name as text and children as list of Folder\n';
const CUSTOMER = 'A Customer has:\n  Full name is text\n  Balance is money\n  Home is Address\n\nA Address has:\n  Street is text\n';

test('either/or and recursive: a case per alternative, each field by name, the call to itself, holes for answers', () => {
  const r = templateOf(TREE, 'Tree', { name: 'total', gives: 'number' });
  assert.equal(r.schema, TEMPLATE_SCHEMA);
  assert.deepEqual(r.type, { name: 'tree', text: 'Tree', form: 'alternatives', recursive: true });
  assert.equal(r.text, [
    'To total:',
    '  Receive tree as Tree',
    '  Depending on tree:',
    '    Leaf:',
    '      Give ?number',
    '    Branch:',
    "      Set left to tree's left",
    "      Set value to tree's value",
    "      Set right to tree's right",
    '      Set left result to total with left',
    '      Set right result to total with right',
    '      Give ?number',
    '',
  ].join('\n'));
  assert.deepEqual(r.check, { draft: true, holes: 2, problems: [] });
  assert.deepEqual(r.cases.map((c) => c.alternative), ['Leaf', 'Branch']);
  assert.deepEqual(r.cases[1].fields.map((f) => [f.local, f.kind, f.recursion]), [['left', 'Tree', 'self'], ['value', 'number', null], ['right', 'Tree', 'self']]);
});

test('a filled-in template runs the same on every engine and target', () => {
  const t = templateOf(TREE, 'a tree', { name: 'total', gives: 'number' }).text
    .replace('Give ?number', 'Give 0')
    .replace('Give ?number', 'Give left result + value + right result');
  const r = runBoth(`${TREE}\n${t}\nSet small to a Branch Tree with left a Leaf Tree and value 2 and right a Leaf Tree\nsay total with a Branch Tree with left small and value 5 and right small\n`);
  assert.equal(r.out, '9');
});

test('alternatives without recursion: Depending on covers every alternative (no TC215), holes have the kind asked for', () => {
  const r = templateOf(PAYMENT, 'payment', { gives: 'text' });
  assert.equal(r.function.name, 'handle payment');
  assert.equal(r.text, [
    'To handle payment:', '  Receive payment as Payment', '  Depending on payment:',
    '    Successful:', "      Set amount to payment's amount", '      Give ?text',
    '    Declined:', "      Set reason to payment's reason", '      Give ?text',
    '    Pending:', '      Give ?text', '',
  ].join('\n'));
  assert.equal(r.type.recursive, false);
  assert.equal(r.check.holes, 3);
  const c = compileCore(`${PAYMENT}\n${r.text}`, { file: 'm.thunder' });
  assert.equal(c.draft, true);
  assert.ok(c.holes.every((h) => h.hole.needs === 'text'));
});

test('a list of the same data type: For each item, calling the function itself', () => {
  const r = templateOf(FOLDER, 'Folder', { name: 'count' });
  assert.match(r.text, /      For each child in children:\n        Set child result to count with child\n      Give \?\n$/);
  assert.equal(r.cases[1].fields[1].recursion, 'list of self');
  assert.equal(r.check.draft, true);
  const filled = r.text.replace('Give ?', 'Give 0').replace('    Full:\n', '    Full:\n      Set sum to 1\n')
    .replace('Set child result to count with child', 'Set sum to sum + (count with child)').replace('Give ?', 'Give sum');
  const out = runBoth(`${FOLDER}\n${filled}\nsay count with a Full Folder with name "a" and children [a Full Folder with name "b" and children [an Empty Folder], an Empty Folder]\n`);
  assert.equal(out.out, '2');
});

test('compound: one Set line per field (rules left out), and other data types it uses are named', () => {
  const r = templateOf(CUSTOMER, 'Customer');
  assert.equal(r.text, [
    'To handle customer:', '  Receive customer as Customer',
    "  Set full name to customer's full name", "  Set balance to customer's balance", "  Set home to customer's home",
    '  Give ?', '',
  ].join('\n'));
  assert.equal(r.type.form, 'compound');
  assert.deepEqual(r.related, ['Address']);
  assert.deepEqual(r.check, { draft: true, holes: 1, problems: [] });
});

test('a field named like the input is taken out under the input\'s name', () => {
  const r = templateOf('A Box has:\n  Box is number\n  Label is text\n', 'Box');
  assert.match(r.text, /Set box box to box's box\n  Set box label to box's label\n/);
  assert.equal(r.check.draft, true);
});

test('atomic kinds: the input and a hole', () => {
  const r = templateOf('', 'money', { name: 'with tax', gives: 'money' });
  assert.equal(r.text, 'To with tax:\n  Receive amount as money\n  Give ?money\n');
  assert.equal(r.type.form, 'atomic');
  for (const k of ['number', 'whole number', 'text', 'yes/no', 'date']) assert.equal(templateOf('', k).check.draft, true, k);
});

test('deterministic: the same definition and options give the same template', () => {
  for (const [src, type] of [[TREE, 'Tree'], [PAYMENT, 'Payment'], [FOLDER, 'Folder'], [CUSTOMER, 'Customer']]) {
    assert.deepEqual(templateOf(src, type), templateOf(src, type));
  }
});

test('an unknown type says which there are; a mission is refused; a taken name is a problem, not a silent change', () => {
  const missing = templateOf(PAYMENT, 'Refund');
  assert.equal(missing.ok, false);
  assert.match(missing.problem, /no data type "Refund".*Payment.*atomic kinds are number/);
  assert.ok(missing.known.includes('Payment'));
  assert.match(templateOf('', 'Refund').problem, /Define one first/);
  assert.match(templateOf('mission Checkout\n', 'Payment').problem, /mission/);
  const taken = templateOf(`${PAYMENT}\nTo handle payment:\n  Receive payment as Payment\n  Give 1\n`, 'Payment');
  assert.equal(taken.check.draft, false);
  assert.match(taken.check.problems[0].message, /already defined/);
});

test('thunder template prints, explains, writes, and refuses a name that is taken', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-template-'));
  try {
    const file = join(dir, 'main.thunder');
    writeFileSync(file, TREE);
    const run = (...a) => spawnSync(process.execPath, [CLI, 'template', ...a], { cwd: dir, encoding: 'utf8' });
    const shown = run('main.thunder', 'Tree', '--name', 'total');
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /^To total:\n/);
    assert.match(shown.stderr, /one of 2 alternatives, so there is a case for each; it holds a Tree again/);
    assert.match(shown.stderr, /draft with 2 holes and nothing else to fix/);
    assert.equal(JSON.parse(run('main.thunder', 'Tree', '--json').stdout).schema, TEMPLATE_SCHEMA);
    const wrote = run('main.thunder', 'Tree', '--write');
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.match(readFileSync(file, 'utf8'), /\n\nTo handle tree:\n/);
    const again = run('main.thunder', 'Tree', '--write');
    assert.equal(again.status, 2);
    assert.match(again.stderr, /nothing written.*already defined.*--name/);
    const none = run('main.thunder', 'Refund');
    assert.equal(none.status, 2);
    assert.match(none.stderr, /no data type "Refund"/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

csharpAgrees(test);
