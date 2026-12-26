// One stored file, taken in turns by every target that keeps stored lists (the Thunder engine, Python, compiled
// TypeScript, Go, and Rust): write on one, read and update on another, reopen on the first. The bytes must be the
// ones the Thunder engine alone would write. Amounts, dates, text in other scripts, optional fields, fields the
// record does not have, and files saved by older versions are all compared. A damaged file, and a run that stops,
// leave the file exactly as it was on every target. C# and Java refuse a stored list (TC410), and HTTP is refused
// where it does not run yet (TC411). Each test starts in a new, empty folder.
//
// The program is the example in examples/expense-journal/, so the example is checked too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { findPython } from '../src/core/project.mjs';
import { TS, GO, RS } from './core-engines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const JOURNAL = readFileSync(join(HERE, '..', '..', 'examples', 'expense-journal', 'journal.thunder'), 'utf8');
const PY = findPython();

/** Every way that keeps stored lists here: the engine always; the others when their toolchain is here. */
const WAYS = {
  engine: ['--engine', 'thunder'],
  ...(PY.error ? {} : { python: ['--core'] }),
  ...(TS.error ? {} : { typescript: ['--core', '--target', 'typescript'] }),
  ...(GO.error ? {} : { go: ['--core', '--target', 'go'] }),
  ...(RS.error ? {} : { rust: ['--core', '--target', 'rust'] }),
};
const NAMES = Object.keys(WAYS);

const thunder = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 240000, env: { ...process.env, NO_COLOR: '1' } });
/** A new folder with the program (and data/ files), removed afterwards. */
function inFolder(src, files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-store-everywhere-'));
  try {
    writeFileSync(join(dir, 'journal.thunder'), src);
    if (files) { mkdirSync(join(dir, 'data')); for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, 'data', f), text); }
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const run = (way, dir) => { const r = thunder(['run', 'journal.thunder', ...WAYS[way]], dir); return { out: r.stdout, err: r.stderr.trim(), status: r.status }; };
/** Every file in data/, byte for byte (base64, so nothing is changed by reading it as text). */
const dataNow = (dir) => (existsSync(join(dir, 'data')) ? Object.fromEntries(readdirSync(join(dir, 'data')).sort().map((f) => [f, readFileSync(join(dir, 'data', f)).toString('base64')])) : {});

/** What the Thunder engine alone gives, run after run: each run's answer and data/ after it. */
function engineAlone(src, files, runs) {
  return inFolder(src, files, (dir) => Array.from({ length: runs }, () => { const r = run('engine', dir); assert.equal(r.status, 0, r.err); return { ...r, data: dataNow(dir) }; }));
}
/** The same runs, taking turns: `order` names the way for each run. Each answer and data/ must be the engine's. */
function inTurns(src, files, order, expected) {
  inFolder(src, files, (dir) => order.forEach((way, i) => {
    const r = run(way, dir);
    assert.deepEqual({ ...r, data: dataNow(dir) }, expected[i], `run ${i + 1} of ${order.join(' -> ')}`);
  }));
}

// Every kind a stored record can have, and an update to each on every run.
const KINDS = `An Entry has:
  Label is text
  Count is whole number
  Rate is number
  Price is money
  Paid is yes or no
  On is date
  Memo is optional text
  Due is optional date
  Tip is optional money

Store entries as a list of Entry

For each entry in entries:
  Increase entry's count by 1
  Set entry's price to entry's price + $0.01
  Set entry's on to 1 day after entry's on
  Set entry's paid to not entry's paid
Add an Entry with label "new ✓ 🎉" and count 9007199254740993 and rate 2.5 and price $0.10 and paid no and on date "2026-12-31" to entries
say "{the count of entries}: {the sum of (price from entries)}"
For each entry in entries:
  say entry
`;

// A file as older versions and other programs leave it: money grouped with commas (2.0.0), numbers written as JSON
// numbers, a whole number as text, optional fields left out, keys in another order, and fields the record does not
// have (kept in the file, after the record's own, as they were).
const LEGACY = `[
  {"label":"Café ☕ \\"q\\" \\\\ \\n\\ttab","count":"12","rate":2.50,"price":"1,500.00","paid":false,"on":"2026-12-01","memo":"kept","receipt":{"id":"R-1","lines":[1,2.50,1e3,12345678901234567890,true,null,{},[]]}},
  {"label":"東京 مرحبا é","count":7,"rate":"0.1","price":0.005,"paid":true,"on":"2026-02-28","due":"2026-03-01","tip":"0.50","old name":null},
  {"count":1.0,"label":"keys in another order","rate":"1e2","price":3,"paid":false,"on":"2024-02-28","tip":null}
]
`;

const JOURNAL_LEGACY = `[{"description":"Café au lait ☕","amount":"3.80","spent_on":"2026-12-01","category":"food","receipt":"R-17"},
 {"description":"Rent — 東京","amount":"1,250.00","spent_on":"2026-12-01","category":"home","note":"bank transfer"},
 {"description":"Coins","amount":0.005,"spent_on":"2026-12-02","category":"food","note":null,"tags":["a",1.50]}]`;

test('the expense journal takes turns on one file across every target, byte for byte', { timeout: 900000 }, () => {
  const expected = engineAlone(JOURNAL, null, 3);
  assert.equal(expected[0].out, '4 expenses, 3 for food\nFood: $78.32\nAll: $119.57\nLatest: Lunch 1 on 2026-12-04\nFirst note: paid in cash\n');
  assert.match(expected[2].out, /^6 expenses, 5 for food\nFood: \$103\.02\nAll: \$144\.27\n/);
  for (const a of NAMES) for (const b of NAMES) if (a !== b) inTurns(JOURNAL, null, [a, b, a], expected);
});

test('a journal saved by an older version is read, updated, and written back the same on every target', { timeout: 900000 }, () => {
  const expected = engineAlone(JOURNAL, { 'expenses.json': JOURNAL_LEGACY }, 3);
  const saved = JSON.parse(Buffer.from(expected[1].data['expenses.json'], 'base64').toString('utf8'));
  // Grouped money is read, and written as the amount; unknown fields stay; an optional field left out is nothing.
  assert.deepEqual(saved.slice(0, 3), [
    { description: 'Café au lait ☕', amount: '3.80', spent_on: '2026-12-01', category: 'food', note: 'paid in cash', receipt: 'R-17' },
    { description: 'Rent — 東京', amount: '1250.00', spent_on: '2026-12-01', category: 'home', note: 'bank transfer' },
    { description: 'Coins', amount: '0.005', spent_on: '2026-12-02', category: 'food', note: null, tags: ['a', 1.5] },
  ]);
  for (const a of NAMES) for (const b of NAMES) if (a !== b) inTurns(JOURNAL, { 'expenses.json': JOURNAL_LEGACY }, [a, b, a], expected);
});

test('every kind of field, from an old file with fields the record does not have, is the same on every target', { timeout: 900000 }, () => {
  const expected = engineAlone(KINDS, { 'entries.json': LEGACY }, 3);
  const text = Buffer.from(expected[0].data['entries.json'], 'base64').toString('utf8');
  assert.match(text, /"count": 13,\n {4}"rate": "2\.50",\n {4}"price": "1500\.01",\n {4}"paid": true,\n {4}"on": "2026-12-02",\n {4}"memo": "kept",\n {4}"due": null,\n {4}"tip": null,\n {4}"receipt": \{\n {6}"id": "R-1",\n {6}"lines": \[\n {8}1,\n {8}2\.50,\n {8}1E\+3,\n {8}12345678901234567890,/);
  assert.match(text, /"price": "0\.015",\n {4}"paid": false,\n {4}"on": "2026-03-01",\n {4}"memo": null,\n {4}"due": "2026-03-01",\n {4}"tip": "0\.50",\n {4}"old name": null/);
  assert.match(text, /"count": 2,\n {4}"rate": "1E\+2",\n {4}"price": "3\.01",\n {4}"paid": true,\n {4}"on": "2024-02-29"/);
  assert.match(text, /"count": "9007199254740993"/); // past what a JSON number holds exactly: text
  for (const way of NAMES) inTurns(KINDS, { 'entries.json': LEGACY }, [way], expected);
  for (const other of NAMES.filter((n) => n !== 'rust' && NAMES.includes('rust'))) {
    inTurns(KINDS, { 'entries.json': LEGACY }, ['rust', other, 'rust'], expected);
    inTurns(KINDS, { 'entries.json': LEGACY }, [other, 'rust', other], expected);
  }
});

const GOOD = '[{"label":"a","count":1,"rate":"1","price":"1.00","paid":true,"on":"2026-01-01"}]\n';
const DAMAGED = {
  'not JSON': 'this is not JSON\n',
  'an empty file': '',
  'a comma too many': '[{"label":"a","count":1,"rate":"1","price":"1.00","paid":true,"on":"2026-01-01",}]',
  'not a list': '{"label":"a"}',
  'an item that is not a record': '[1]',
  'a whole number that is words': GOOD.replace('"count":1', '"count":"many"'),
  'a field left out': GOOD.replace('"rate":"1",', ''),
  'a date that does not exist': GOOD.replace('2026-01-01', '2026-02-30'),
  'money grouped the wrong way': GOOD.replace('"1.00"', '"12,34"'),
  'yes written as text': GOOD.replace('"paid":true', '"paid":"yes"'),
  'a number too large to write out': GOOD.replace('"rate":"1"', '"rate":1e9999999'),
  'lists nested too deeply': GOOD.replace('"on"', `"deep":${'['.repeat(600)}${']'.repeat(600)},"on"`),
};

test('a damaged file says the same thing on every target, runs nothing, and is left byte for byte as it was', { timeout: 900000 }, () => {
  for (const [what, text] of Object.entries(DAMAGED)) {
    let first = null;
    for (const way of NAMES) inFolder(KINDS, { 'entries.json': text }, (dir) => {
      const before = dataNow(dir);
      const r = run(way, dir);
      assert.notEqual(r.status, 0, `${what} on ${way}`);
      assert.equal(r.out, '', `${what} on ${way}: nothing runs`);
      assert.match(r.err, /^journal\.thunder, line 12: data\/entries\.json.*\[TC509\]$/, `${what} on ${way}`);
      assert.deepEqual(dataNow(dir), before, `${what} on ${way}: the file is unchanged, and nothing else is written`);
      if (first) assert.equal(r.err, first.err, `${what}: ${way} and ${first.way} say different things`);
      else first = { way, err: r.err };
    });
  }
  // A record its own rules refuse is a damaged file too.
  const negative = JOURNAL_LEGACY.replace('"amount":"3.80"', '"amount":"-3.80"');
  let first = null;
  for (const way of NAMES) inFolder(JOURNAL, { 'expenses.json': negative }, (dir) => {
    const r = run(way, dir);
    assert.notEqual(r.status, 0, way);
    assert.match(r.err, /^journal\.thunder, line 11: .*Never allow a negative amount/, way);
    assert.equal(readFileSync(join(dir, 'data', 'expenses.json'), 'utf8'), negative, way);
    if (first) assert.equal(r.err, first, `${way} says something else`);
    else first = r.err;
  });
});

test('a run that stops after changing the journal saves nothing, on every target', { timeout: 900000 }, () => {
  const stops = `${JOURNAL}\nStop with "The bank is closed."\n`;
  for (const way of NAMES) inFolder(stops, { 'expenses.json': JOURNAL_LEGACY }, (dir) => {
    const before = dataNow(dir);
    const r = run(way, dir);
    assert.notEqual(r.status, 0, way);
    assert.match(r.err, /The bank is closed\./, way);
    assert.deepEqual(dataNow(dir), before, `${way}: the file is unchanged`);
  });
  // With no file yet, none is made.
  for (const way of NAMES) inFolder(stops, null, (dir) => { assert.notEqual(run(way, dir).status, 0, way); assert.equal(existsSync(join(dir, 'data')), false, way); });
});

test('the journal\'s tests start empty and never touch the file, on every target', { timeout: 900000 }, () => {
  for (const way of NAMES) inFolder(JOURNAL, { 'expenses.json': JOURNAL_LEGACY }, (dir) => {
    const before = dataNow(dir);
    const r = thunder(['test', 'journal.thunder', ...WAYS[way]], dir);
    assert.equal(r.status, 0, `${way}\n${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /2 tests: 2 passed, 0 failed/, way);
    assert.deepEqual(dataNow(dir), before, way);
  });
});

test('C# and Java refuse a stored list, and Go, Rust, C#, and Java refuse HTTP, before anything is built', () => {
  inFolder(JOURNAL, null, (dir) => {
    for (const [target, name] of [['csharp', 'C#'], ['java', 'Java']]) {
      const r = thunder(['build', '--core', 'journal.thunder', '--target', target], dir);
      assert.notEqual(r.status, 0, target);
      assert.equal(r.stderr.split('\n').slice(0, 2).join('\n'), `journal.thunder, line 11: "expenses" is a stored list, and saved data works only on Python, TypeScript, Go, Rust, and the Thunder engine for now, not on ${name}.\n  Run it with Python (the default target), --target typescript, --target go, --target rust, or --engine thunder. Thunder never swaps in a different way of saving.  [TC410]`);
    }
    assert.equal(existsSync(join(dir, 'data')), false);
  });
  inFolder('When someone calls GET /total:\n  Give $1.50\n', null, (dir) => {
    for (const [target, name] of [['go', 'Go'], ['rust', 'Rust'], ['csharp', 'C#'], ['java', 'Java']]) {
      const r = thunder(['build', '--core', 'journal.thunder', '--target', target], dir);
      assert.notEqual(r.status, 0, target);
      assert.match(r.stderr, new RegExp(`"GET /total" is an endpoint, and HTTP works only on Python, TypeScript, and the Thunder engine for now, not on ${name.replace('#', '\\#')}\\.[^]*\\[TC411\\]`), target);
    }
  });
});
