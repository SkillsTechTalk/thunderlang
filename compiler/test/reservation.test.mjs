// The reservation example (examples/reservation): its tests, its promises, the expected rows worked out without the
// compiler (examples/demos/reservation-model.mjs), the restart demo in its quick form, and, when the owner's reference
// is given, that those rows are exactly the reference's.
//
//   THUNDER_RESERVATION_ORACLE=/path/to/reservation_oracle.py node --test test/reservation.test.mjs
//
// runs the reference with python3 and compares its two histories with the model's, row for row. Without the variable
// that one test is skipped; nothing from the reference is kept in this repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ONE_ITEM, TWO_ITEMS, replay, rowText } from '../../examples/demos/reservation-model.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), EXAMPLE = join(ROOT, 'examples/reservation');
const CLI = join(ROOT, 'compiler/src/cli.mjs');
const thunder = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env } });
const hasZ3 = !spawnSync('z3', ['--version']).error;

/** The Expect lines of each Test in the program, as [request, expected row text]. */
function testedRows(folder) {
  const text = readFileSync(join(EXAMPLE, folder, 'reservation.thunder'), 'utf8'), tests = {};
  let name = null;
  for (const line of text.split('\n')) {
    const t = /^Test "(.+)":$/.exec(line);
    if (t) { name = t[1]; tests[name] = []; continue; }
    const r = /^ {2}Expect try reserve with "(\w+)"(?:,| and) (-?\d+)(?:, and (-?\d+))? to be "(.+)"$/.exec(line);
    const c = /^ {2}Expect try cancel with "(\w+)" to be "(.+)"$/.exec(line);
    if (r) tests[name].push([['reserve', r[1], ...[r[2], r[3]].filter((x) => x !== undefined).map(Number)], r[4]]);
    else if (c) tests[name].push([['cancel', c[1]], c[2]]);
  }
  return tests;
}

test('the Thunder tests replay both orders row for row, as the model works them out', () => {
  const one = testedRows('one-item'), two = testedRows('two-items');
  const cases = [[one['C comes before D'], ONE_ITEM, 'C'], [one['D comes before C'], ONE_ITEM, 'D'], [two['Y comes before Z'], TWO_ITEMS, 'Y'], [two['Z comes before Y'], TWO_ITEMS, 'Z']];
  for (const [rows, program, first] of cases) {
    const want = replay(program.opening, program.requests(first));
    assert.equal(rows.length, want.length, `${program.folder}, ${first} first: one Expect line for each request`);
    assert.deepEqual(rows.map(([request]) => request), want.map(([request]) => request));
    assert.deepEqual(rows.map(([, text]) => text), want.map((row) => rowText(row)));
  }
});

test('the model keeps its invariant and the phase-21 sequence: exactly one of C and D wins, both ways', () => {
  for (const first of ['C', 'D']) {
    const rows = replay([10], ONE_ITEM.requests(first));
    assert.deepEqual(rows.map((r) => r[1]), ['accepted', 'accepted', 'conflict', 'declined', 'accepted', 'declined', 'accepted', 'invalid', 'invalid']);
    assert.deepEqual(rows.map((r) => r[2][0]), [6, 6, 6, 6, 2, 2, 0, 0, 0]);
    assert.equal(rows[4][0][1], first, `${first} asked first and won`);
    assert.deepEqual(rows.at(-1)[3], ['A', first, 'E'].sort());
  }
  // A request that is neither reserve nor cancel is refused, as the program refuses it.
  assert.throws(() => replay([1, 1], [['reserve', 'X', 1, 1], ['unknown', 'X']]), /not unknown/);
});

test('the reference histories are exactly the model\'s', { skip: process.env.THUNDER_RESERVATION_ORACLE ? false : 'set THUNDER_RESERVATION_ORACLE to the reference script to compare' }, () => {
  const r = spawnSync('python3', [process.env.THUNDER_RESERVATION_ORACLE], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const oracle = JSON.parse(r.stdout), mine = TWO_ITEMS.orders.map((first) => replay(TWO_ITEMS.opening, TWO_ITEMS.requests(first)));
  assert.equal(JSON.stringify(mine), JSON.stringify(oracle));
});

test('thunder test passes both programs on the Thunder engine, checking the promises on every call', { timeout: 120000 }, () => {
  for (const [folder, count] of [['one-item', 3], ['two-items', 5]]) {
    const r = thunder(['test', '.', '--engine', 'thunder'], join(EXAMPLE, folder));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`${count} tests: ${count} passed, 0 failed`));
    assert.match(r.stdout, /None was broken on these calls\./);
  }
});

test('every promise of the rule is proved, and the promises leave no answer open', { skip: hasZ3 ? false : 'Z3 is not installed', timeout: 120000 }, () => {
  for (const [folder, promises] of [['one-item', 7], ['two-items', 9]]) {
    const dir = join(EXAMPLE, folder), p = thunder(['prove', 'reservation.thunder', '--solver', 'z3'], dir);
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.equal((p.stdout.match(/✔ Proven {6}/g) ?? []).length, promises, p.stdout);
    assert.doesNotMatch(p.stdout, /Violated|Unverified/);
    const c = thunder(['prove', 'reservation.thunder', '--complete', '--solver', 'z3'], dir);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.equal((c.stdout.match(/✔ One answer for every valid input/g) ?? []).length, 2, c.stdout);
    assert.doesNotMatch(c.stdout, /More than one allowed answer|No allowed answer|Not checked/);
  }
});

test('the restart demo, quick: one request per run, a stopped run saves nothing, and the changed rule is caught', { timeout: 180000 }, () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'examples/demos/reservation.mjs'), '--quick'], { encoding: 'utf8', env: { ...process.env, THUNDER_CLI: CLI } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /2\. TypeScript {9}reserve A 4 {6}→ accepted; left 6 {2}✔/);
  assert.match(r.stdout, /every saved file is byte for byte what it was/);
  assert.match(r.stdout, /when requested is 2 and available is 2, can reserve gives no\./);
  assert.match(r.stdout, /✔ Every step gave the expected result\./);
  assert.doesNotMatch(r.stdout, /✘ \d+ result/);
});
