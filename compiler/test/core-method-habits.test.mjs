// A method written as in Python or JavaScript on a Thunder value (xs.count(1), name.upper(), xs.append(4)) used to be
// told to bring in a library with "Use". Now the problem says what Thunder writes instead, marks exactly the call
// (columns from 1, end not included), and carries a fix that replaces just that. Every fix here is applied, compiled,
// run, and formatted twice. The programs were written fresh for this test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { formatCore } from '../src/core/format.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { startLspServer } from '../src/lsp.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const apply = (src, { line, col, end, text }) => { const ls = src.split('\n'); ls[line - 1] = ls[line - 1].slice(0, col - 1) + text + ls[line - 1].slice(end - 1); return ls.join('\n'); };

// [program, what is marked, the fix, what the fixed program says]
const CASES = [
  ['Set guests to ["kim", "lee", "kim"]\nsay guests.count("kim")\n', 'guests.count("kim")', 'the count of "kim" in guests', '2'],
  ['Set word to "banana"\nsay word.count("an")\n', 'word.count("an")', 'the count of "an" in word', '2'],
  ['Set city to "Oslo"\nsay city.upper()\n', 'city.upper()', 'the uppercase of city', 'OSLO'],
  ['Set city to "Oslo"\nsay city.toLowerCase()\n', 'city.toLowerCase()', 'the lowercase of city', 'oslo'],
  ['Set entry to "  milk  "\nsay "[{entry.strip()}]"\n', 'entry.strip()', '(the trimmed of entry)', '[milk]'], // inside braces in a text
  ['Set entry to "  milk  "\nSet clean to entry.strip()\nsay "[{clean}]"\n', 'entry.strip()', 'the trimmed of entry', '[milk]'],
  ['Set file to "notes.txt"\nWhen file.endswith(".txt"):\n  say "text file"\n', 'file.endswith(".txt")', 'file ends with ".txt"', 'text file'],
  // Two on one line: each is marked and fixed on its own.
  ['Set file to "notes.txt"\nsay file.startsWith("no") and file.endsWith(".md")\n', 'file.startsWith("no")', '(file starts with "no")', 'no'],
  ['Set scores to [4, 9, 4]\nWhen scores.count(4) is 2:\n  say "twice"\n', 'scores.count(4)', '(the count of 4 in scores)', 'twice'],
  ['Set scores to [4, 9, 4]\nsay scores.count(2 + 2)\n', 'scores.count(2 + 2)', 'the count of (2 + 2) in scores', '2'],
  ['Set tags to ["new", "sale"]\nsay tags.includes("sale")\n', 'tags.includes("sale")', 'tags contains "sale"', 'yes'],
  ['Set cart to ["tea"]\ncart.append("milk")\nsay cart\n', 'cart.append("milk")', 'Add "milk" to cart', '[tea, milk]'],
  ['Set cart to ["tea"]\ncart.push("milk")\nsay cart\n', 'cart.push("milk")', 'Add "milk" to cart', '[tea, milk]'],
];

for (const [src, marked, fixText, says] of CASES) {
  test(`${marked}: marked exactly, and the fix "${fixText}" compiles, runs, and formats the same twice`, () => {
    const r = compileCore(src), [d] = r.diagnostics;
    assert.ok(r.diagnostics.every((x) => x.code === 'TC402' && x.fix?.replace), JSON.stringify(r.diagnostics));
    assert.equal(d.code, 'TC402');
    assert.match(d.message, /^Thunder values have no methods after a dot, so "\w+" can't be called on "\w+" \(/);
    const line = src.split('\n')[d.line - 1];
    assert.equal(line.slice(d.span.col - 1, d.span.end - 1), marked);
    assert.deepEqual(d.fix.replace, { line: d.line, ...d.span, text: fixText });
    assert.equal(d.hint, `Write: ${fixText}`);
    // Every fix on the line, from the right, so the places of the others stay where they were.
    const fixed = [...r.diagnostics].sort((x, y) => y.span.col - x.span.col).reduce((t, x) => apply(t, x.fix.replace), src), c = compileCore(fixed);
    assert.deepEqual(c.diagnostics, [], fixed);
    if (says) assert.equal(runInProcess({ entry: c }).stdout.trim(), says);
    // The formatter leaves the fixed line as it is written, and a second pass changes nothing.
    const once = formatCore(fixed), twice = formatCore(once);
    assert.equal(twice, once);
    assert.ok(once.includes(fixText), once);
  });
}

test('what has no fix keeps a plain problem: a method Thunder has no words for, the wrong kind of value, a library', () => {
  const only = (src) => { const ds = compileCore(src).diagnostics; assert.equal(ds.length, 1, JSON.stringify(ds)); return ds[0]; };
  // Not a method Thunder says another way, or not with this many values: the message is as before, with no fix.
  for (const src of ['Set x to "a"\nSay x.nope()\n', 'Set xs to [1]\nsay xs.index(1)\n', 'Set s to "ab"\nsay s.startswith("a", 1)\n']) {
    const d = only(src);
    assert.equal(d.code, 'TC402'); assert.match(d.message, /with a dot reaches into a library brought in with "Use"/); assert.equal(d.fix, undefined);
  }
  // upper() of a number is not the uppercase of anything.
  assert.match(only('Set n to 5\nsay n.upper()\n').message, /reaches into a library/);
  // Adding is a step: inside a value it is said, not replaced.
  const add = only('Set cart to ["tea"]\nsay cart.append("milk")\n');
  assert.equal(add.fix, undefined); assert.equal(add.hint, 'Adding is a step of its own line: Add "milk" to cart');
  // Two values where one is wanted: no fix is guessed.
  assert.equal(only('Set xs to [1]\nsay xs.count(1, 2)\n').fix, undefined);
  // A library's own methods are still called with a dot.
  assert.deepEqual(compileCore('Use math as m\nsay m.floor(2.5)\n').diagnostics, []);
});

test('the CLI shows the Thunder words, and --json gives the exact place and the fix', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-habits-'));
  try {
    writeFileSync(join(dir, 'm.thunder'), CASES[0][0]);
    const r = spawnSync(process.execPath, [CLI, 'check', 'm.thunder', '--core'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /m\.thunder, line 2: Thunder values have no methods after a dot, so "count" can't be called on "guests" \(a list of text\)\.\n {2}Write: the count of "kim" in guests {2}\[TC402\]/);
    const [d] = JSON.parse(spawnSync(process.execPath, [CLI, 'check', 'm.thunder', '--core', '--json'], { cwd: dir, encoding: 'utf8' }).stdout).files[0].diagnostics;
    assert.deepEqual(d.span, { col: 5, end: 24 });
    assert.deepEqual(d.fix, { title: 'Write the count of "kim" in guests', replace: { line: 2, col: 5, end: 24, text: 'the count of "kim" in guests' } });
    // Applied and formatted with the CLI, twice: the same file both times.
    writeFileSync(join(dir, 'm.thunder'), apply(CASES[0][0], d.fix.replace));
    for (let i = 0; i < 2; i++) assert.equal(spawnSync(process.execPath, [CLI, 'format', 'm.thunder', '--core', '--write'], { cwd: dir, encoding: 'utf8' }).status, 0);
    assert.equal(readFileSync(join(dir, 'm.thunder'), 'utf8'), 'Set guests to ["kim", "lee", "kim"]\nsay the count of "kim" in guests\n');
    assert.equal(spawnSync(process.execPath, [CLI, 'run', 'm.thunder', '--core', '--engine', 'thunder'], { cwd: dir, encoding: 'utf8' }).stdout, '2\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('in the editor: the problem marks just the call, and the quick fix replaces just that', async () => {
  const readable = new PassThrough(), writable = new PassThrough(), chunks = [];
  writable.on('data', (c) => chunks.push(c));
  startLspServer({ readable, writable });
  const frame = (obj) => { const p = Buffer.from(JSON.stringify(obj), 'utf8'); readable.write(`Content-Length: ${p.length}\r\n\r\n`); readable.write(p); };
  const messages = () => Buffer.concat(chunks).toString('utf8').split(/Content-Length:\s*\d+\r\n\r\n/).slice(1).map((s) => { try { return JSON.parse(s.slice(0, s.lastIndexOf('}') + 1)); } catch { return null; } }).filter(Boolean);
  const text = 'Set scores to [4, 9, 4]\nWhen scores.count(4) is 2:\n  say "twice"\n';
  const dir = mkdtempSync(join(tmpdir(), 'thunder-habits-lsp-')), file = join(dir, 'm.thunder'), uri = pathToFileURL(file).href;
  try {
    writeFileSync(file, text);
    frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, text } } });
    frame({ jsonrpc: '2.0', id: 3, method: 'textDocument/codeAction', params: { textDocument: { uri }, range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } } } });
    await new Promise((r) => setTimeout(r, 80));
    const [d] = messages().find((m) => m.method === 'textDocument/publishDiagnostics').params.diagnostics;
    assert.deepEqual(d.range, { start: { line: 1, character: 5 }, end: { line: 1, character: 20 } });
    assert.equal(text.split('\n')[1].slice(5, 20), 'scores.count(4)');
    const [fix] = messages().find((m) => m.id === 3).result, [edit] = fix.edit.changes[uri];
    assert.equal(fix.title, 'Write (the count of 4 in scores)');
    assert.deepEqual(edit, { range: d.range, newText: '(the count of 4 in scores)' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
