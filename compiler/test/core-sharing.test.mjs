// thunder check --sharing: who changes the lists they are given, and where two names are one list. Advice, never a refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { sharing, renderSharing } from '../src/core/sharing.mjs';
import { toIr } from '../src/core/ir.mjs';
import { runIr, value } from '../src/core/ir-run.mjs';

const of = (src) => { const r = compileCore(src, { file: 'main.thunder' }); assert.equal(r.ok, true, JSON.stringify(r.diagnostics)); return r; };
const uses = (src) => Object.fromEntries(sharing(of(src)).functions.map((f) => [f.name, f.inputs.map((i) => i.use)])), looks = (src) => sharing(of(src)).look.map((x) => [x.kind, x.line, x.since ?? null, x.read ?? null]);
const PUT = 'To put with xs as list of whole number and n as whole number:\n  Add n to xs\n\n';

test('what a function does with a list: read, changed, changed through a call, through two that call each other, and inside', () => {
  assert.deepEqual(uses(`${PUT}To total with xs as list of whole number:\n  Give the sum of xs\n\nTo twice with xs as list of whole number:\n  put with xs and 1\n\nTo copied with xs as list of whole number:\n  Set ys to x for each x in xs\n  Add 1 to ys\n  Give ys\n`),
    { put: ['changes'], total: ['reads'], twice: ['changes'], copied: ['reads'] });
  assert.deepEqual(uses('To down with xs as list of whole number and n as whole number:\n  If n is more than 0:\n    up with xs and n - 1\n\nTo up with xs as list of whole number and n as whole number:\n  Add n to xs\n  down with xs and n\n'), { down: ['changes'], up: ['changes'] });
  assert.deepEqual(uses('To f with rows as list of list of whole number:\n  Set row to rows at 1\n  Add 1 to row\n'), { f: ['changes what is inside'] });
  assert.deepEqual(uses('To f with xs as list of whole number and pick as yes/no:\n  Set ys to an empty list\n  If pick:\n    Set ys to xs\n  Add 1 to ys\n'), { f: ['changes'] }, 'changed on one way through is changed');
});

test('two names for one list: named only when a change is read through the other name', () => {
  const start = `${PUT}Set a1 to [1, 2]\nSet b1 to a1\n`;
  assert.deepEqual(looks(`${start}Add 3 to a1\nsay b1\n`), [['two names', 6, 5, 7]]);
  assert.deepEqual(looks(`${start}put with a1 and 3\nsay b1\n`), [['two names', 6, 5, 7]], 'through a function');
  assert.deepEqual(looks(`${start}Set c1 to b1\nAdd 3 to a1\nsay c1\n`), [['two names', 7, 6, 8]], 'through a third name');
  assert.deepEqual(looks(`${start}Repeat 2 times:\n  say b1\n  Add 3 to a1\n`), [['two names', 8, 5, 7]], 'the next round reads it');
  for (const fine of ['Add 3 to a1\nsay a1\n', 'say b1\nAdd 3 to a1\n', 'Set b1 to [9]\nAdd 3 to a1\nsay b1\n', 'say b1\nsay a1\n']) assert.deepEqual(looks(start + fine), [], fine);
  assert.deepEqual(looks(`${PUT}Set a1 to [1, 2]\nSet b1 to x for each x in a1\nAdd 3 to a1\nsay b1\n`), [], 'a copy is its own list');
});

test('one list given twice to a function that changes it', () => {
  const src = 'To move all with into as list of whole number and others as list of whole number:\n  For each x in others:\n    Add x to into\n\nSet xs to [1, 2]\n';
  const [x] = sharing(of(`${src}move all with xs and xs\nsay xs\n`)).look; assert.equal(x.kind, 'given twice'); assert.match(x.says, /xs is given to "move all" twice, as into and as others/); assert.match(x.fix, /give it a copy: a copy of xs\./);
  assert.deepEqual(looks(`${src}Set ys to [3]\nmove all with xs and ys\nsay xs\n`), []);
});

test('an input said to be only read is not changed when the function runs', () => {
  const r = of('To f with xs as list of whole number and ys as list of whole number:\n  Set zs to xs sorted\n  Add 1 to zs\n  For each x in xs:\n    Add x to ys\n  Give zs\n'), ir = toIr(r, { as: 'written' });
  assert.deepEqual(sharing(r).functions[0].inputs.map((i) => i.use), ['reads', 'changes']);
  assert.deepEqual(runIr(ir, 'f', [value({ list: [2n, 1n] }, ir), value({ list: [] }, ir)]).inputs, ['[2, 1]', '[2, 1]']);
});

test('what could not be followed is said, and what it was given may be changed', () => {
  const s = sharing(of('To note with xs as list of whole number:\n  Set d1 to today\n  Add 1 to xs\n\nTo g with xs as list of whole number:\n  note with xs\n\nTo h with xs as list of whole number:\n  g with xs\n'));
  assert.deepEqual(s.left.map((l) => l.name), ['note']); assert.deepEqual(s.functions.map((f) => [f.name, f.inputs[0].use]), [['g', 'not known'], ['h', 'not known']]);
});

test('thunder check --sharing: advice in words, the same in --json, and exit 0', () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-sharing-')), cli = (...a) => spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), '../src/cli.mjs'), ...a], { cwd: d, encoding: 'utf8' });
  try {
    writeFileSync(join(d, 'Shop.thunder'), `${PUT}Set prices to [1, 2]\nSet backup to prices\nput with prices and 3\nsay backup\n`);
    const r = cli('check', 'Shop.thunder', '--sharing'); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /put: changes xs[^]*line 6: prices and backup are the same list \(since line 5\)[^]*no problems/);
    assert.equal(JSON.parse(cli('check', 'Shop.thunder', '--sharing', '--json').stdout).files[0].sharing.schema, 'thunder-sharing-v1');
    assert.doesNotMatch(cli('check', 'Shop.thunder').stdout, /same list/); assert.equal(cli('run', 'Shop.thunder', '--sharing').status, 2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('copies are followed: a copy shares what is inside, a full copy shares nothing; the advice names the copy to write', () => {
  const src = 'To zero shallow with grid as list of list of whole number:\n  Set rows to a copy of grid\n  Set rows at 1 at 1 to 0\n  Give rows\n\nTo zero full with grid as list of list of whole number:\n  Set rows to a full copy of grid\n  Set rows at 1 at 1 to 0\n  Give rows\n\nTo add row with grid as list of list of whole number:\n  Set rows to a copy of grid\n  Add [0] to rows\n  Give rows\n\nTo same with grid as list of list of whole number:\n  Set rows to grid\n  Add [0] to rows\n  Give rows is the same list as grid\n\nTo count with seen as set of whole number:\n  Set more to a copy of seen\n  Add 1 to more\n  Give the count of more\n';
  const s = sharing(of(src));
  const use = Object.fromEntries(s.functions.map((f) => [f.name, f.inputs.map((p) => p.use).join(',')]));
  assert.deepEqual([use['zero shallow'], use['zero full'], use['add row'], use.same], ['changes what is inside', 'reads', 'reads', 'changes']);
  assert.match(s.look[0].fix, /copy it on line 17: Set rows to a copy of grid/);
  // (A set is not followed yet: said, with its line, never taken as "only reads".)
  assert.match(renderSharing(s), /Not followed\n {2}count: "seen", an input of this kind, has no step in thunder-ir-v1\. \(line 21\)/);
});
