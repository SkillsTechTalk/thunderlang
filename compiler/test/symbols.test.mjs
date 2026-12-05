// Go to definition, find references, and rename (roadmap 2.4), in Thunder Core programs and missions: src/symbols.mjs,
// and the language server that VS Code uses (src/lsp.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { symbolAt, definitionsAt, referencesAt, renameAt, applyRename, symbolIndex } from '../src/symbols.mjs';
import { startLspServer } from '../src/lsp.mjs';

const SRC = [
  'A Payment is one of:',           // 1
  '  Successful with amount as money',
  '  Declined with reason as text',
  '  Pending',
  '',
  'Keep review limit at $100',      // 6
  '',
  'To describe   payment:',         // 8
  '  Receive payment as Payment',
  '  Depending on payment:',        // 10
  '    Successful:',
  '      Give "paid {payment\'s amount}, limit {review limit}"',
  '    Declined:',
  '      Give "declined"',
  '    Pending:',
  '      Give "waiting"',
  '',
  'To pay:',                        // 18
  '  Receive amount as money',
  '  When amount is at least review limit:',
  '    Give a pending Payment',
  '  Give a successful Payment with amount amount',
  '',
  'To refund:',                     // 24
  '  Receive amount as money and earlier as list of Payments',
  '  Set left to amount',
  '  Give left',
  '',
  'Set first to pay with $5',       // 29
  'If first is successful:',
  '  say Describe payment with first',
  '',
].join('\n');
const TESTS = 'Test "paying":\n  Expect describe payment with a pending Payment to be "waiting"\n  Expect pay with $500 to be a pending Payment\n';
const FILES = [{ path: 'src/main.thunder', source: SRC }, { path: 'tests/main-tests.thunder', source: TESTS }];
const at = (o) => `${o.path}:${o.line}:${o.col}`;

test('a function: defined at its To line, used in src/ and in tests/, whatever the spacing or capital letter', () => {
  const s = symbolAt(FILES, 'src/main.thunder', { line: 31, col: 8 });
  assert.equal(s.kind, 'function');
  assert.equal(s.name, 'describe payment');
  assert.deepEqual(definitionsAt(FILES, 'src/main.thunder', { line: 31, col: 8 }), [{ path: 'src/main.thunder', line: 8, col: 4, length: 18 }]);
  assert.deepEqual(referencesAt(FILES, 'src/main.thunder', { line: 8, col: 10 }).map(at), ['src/main.thunder:8:4', 'src/main.thunder:31:7', 'tests/main-tests.thunder:2:10']);
  assert.deepEqual(referencesAt(FILES, 'src/main.thunder', { line: 8, col: 10 }, { declaration: false }).length, 2);
});

test('renaming a function changes every use, in src/ and tests/, and the program still compiles', () => {
  const r = renameAt(FILES, 'src/main.thunder', { line: 31, col: 8 }, 'explain payment');
  assert.equal(r.ok, true, r.problem);
  const after = applyRename(FILES, r.edits);
  assert.match(after[0].source, /^To explain payment:$/m);
  assert.match(after[0].source, /say Explain payment with first/); // the capital letter it was written with is kept
  assert.match(after[1].source, /Expect explain payment with a pending Payment/);
  for (const res of symbolIndex(after).results) assert.deepEqual(res.diagnostics, [], res.path);
});

test('a data type and its alternatives: building, Depending on, "is", plural kinds, and tests', () => {
  const t = renameAt(FILES, 'src/main.thunder', { line: 9, col: 22 }, 'Charge');
  assert.equal(t.ok, true, t.problem);
  const after = applyRename(FILES, t.edits);
  assert.match(after[0].source, /^A Charge is one of:$/m);
  assert.match(after[0].source, /earlier as list of Charges$/m);
  assert.match(after[0].source, /Give a successful Charge with amount amount/);
  assert.match(after[1].source, /to be a pending Charge/);
  const a = renameAt(FILES, 'src/main.thunder', { line: 4, col: 3 }, 'waiting');
  assert.equal(a.ok, true, a.problem);
  assert.deepEqual(a.edits.map((e) => `${e.path}:${e.line} ${e.newText}`), [
    'src/main.thunder:4 Waiting', 'src/main.thunder:15 Waiting', 'src/main.thunder:21 waiting',
    'tests/main-tests.thunder:2 waiting', 'tests/main-tests.thunder:3 waiting',
  ]);
  assert.deepEqual(referencesAt(FILES, 'src/main.thunder', { line: 30, col: 13 }).map(at), ['src/main.thunder:2:3', 'src/main.thunder:11:5', 'src/main.thunder:22:10', 'src/main.thunder:30:13']);
  for (const res of symbolIndex(applyRename(FILES, a.edits)).results) assert.deepEqual(res.diagnostics, [], res.path);
});

test('inputs belong to their function: the same name elsewhere, and a field of the same name, are left alone', () => {
  const refs = referencesAt(FILES, 'src/main.thunder', { line: 19, col: 11 });
  // pay's amount: its Receive, its When, and the value in "with amount amount" (not the field name before it).
  assert.deepEqual(refs.map(at), ['src/main.thunder:19:11', 'src/main.thunder:20:8', 'src/main.thunder:22:41']);
  const r = renameAt(FILES, 'src/main.thunder', { line: 19, col: 11 }, 'cost');
  const after = applyRename(FILES, r.edits)[0].source;
  assert.match(after, /Give a successful Payment with amount cost$/m);
  assert.match(after, /To refund:\n  Receive amount as money and earlier/); // refund's own amount is untouched
});

test('kept and top-level values, also inside {…} in text', () => {
  assert.deepEqual(referencesAt(FILES, 'src/main.thunder', { line: 6, col: 8 }).map(at), ['src/main.thunder:6:6', 'src/main.thunder:12:45', 'src/main.thunder:20:27']);
  assert.deepEqual(definitionsAt(FILES, 'src/main.thunder', { line: 31, col: 30 }).map(at), ['src/main.thunder:29:5']);
});

test('a rename Thunder refuses says why, and changes nothing', () => {
  const why = (pos, name) => renameAt(FILES, 'src/main.thunder', pos, name).problem;
  assert.match(why({ line: 8, col: 5 }, 'pay'), /already the name of a function \(src\/main\.thunder, line 18\)/);
  assert.match(why({ line: 8, col: 5 }, 'describe or pay'), /can't contain the word "or"/);
  assert.match(why({ line: 8, col: 5 }, 'pay-now'), /words of letters and digits/);
  assert.match(why({ line: 8, col: 5 }, 'the payment'), /skips "a", "an", and "the"/);
  assert.match(why({ line: 8, col: 5 }, 'Describe Payment'), /already called/);
  assert.match(why({ line: 5, col: 1 }, 'x'), /no name here/);
  // A name that is free here but would change what another line means is refused by recompiling.
  assert.match(why({ line: 25, col: 11 }, 'left'), /already the name of a value \(src\/main\.thunder, line 26\)/);
  assert.match(why({ line: 25, col: 11 }, 'review limit'), /already the name of a value \(src\/main\.thunder, line 6\)/);
  const ep = [{ path: 'src/api.thunder', source: 'When someone calls POST /orders:\n  Receive code as text\n  Give code\n' }];
  assert.match(renameAt(ep, 'src/api.thunder', { line: 3, col: 8 }, 'sku').problem, /what callers send to POST \/orders/);
  assert.deepEqual(referencesAt(ep, 'src/api.thunder', { line: 3, col: 8 }).map(at), ['src/api.thunder:2:11', 'src/api.thunder:3:8']);
});

const MISSION = [
  'mission Flags',                  // 1
  '',
  'input',
  '  flagEnabled: Boolean',         // 4
  '  userAllowlisted: Boolean',
  '',
  'guarantee a disabled flag is off',
  '  because flagEnabled must win',  // 8: prose
  '  verify test FlagDecision',      // 9
  '',
  'decision FlagDecision',          // 11
  '  inputs',
  '    flagEnabled',
  '    userAllowlisted',
  '  rule allowlist',               // 15
  '    when userAllowlisted == true',
  '    return On',
  '  default',
  '    return Off',
  '',
  'test FlagDecision',              // 21
  '  case allowlist beats nothing',  // 22: a case title is prose
  '    given flagEnabled true, userAllowlisted true',
  '    expect On  # flagEnabled in a comment',
  '',
].join('\n');

test('missions: decisions, rules, and input fields; prose, case titles, comments, and text are left alone', () => {
  const M = [{ path: 'flags.thunder', source: MISSION }];
  assert.deepEqual(referencesAt(M, 'flags.thunder', { line: 21, col: 8 }).map((o) => o.line), [9, 11, 21]);
  assert.deepEqual(definitionsAt(M, 'flags.thunder', { line: 9, col: 18 }).map((o) => o.line), [11]);
  assert.deepEqual(referencesAt(M, 'flags.thunder', { line: 13, col: 6 }).map((o) => o.line), [4, 13, 23]);
  assert.equal(symbolAt(M, 'flags.thunder', { line: 15, col: 9 }).what, 'rule');
  assert.deepEqual(referencesAt(M, 'flags.thunder', { line: 15, col: 9 }).map((o) => o.line), [15]);
  const r = renameAt(M, 'flags.thunder', { line: 11, col: 12 }, 'FlagGate');
  assert.equal(r.ok, true);
  assert.equal(applyRename(M, r.edits)[0].source.match(/FlagGate/g).length, 3);
  assert.match(renameAt(M, 'flags.thunder', { line: 4, col: 5 }, 'userAllowlisted').problem, /already the name of an input field/);
  assert.match(renameAt(M, 'flags.thunder', { line: 4, col: 5 }, 'flag enabled').problem, /one word/);
});

// ------------------------------------------------------------------ the language server

function session() {
  const readable = new PassThrough();
  const writable = new PassThrough();
  const chunks = [];
  writable.on('data', (c) => chunks.push(c));
  startLspServer({ readable, writable });
  const frame = (obj) => { const p = Buffer.from(JSON.stringify(obj), 'utf8'); readable.write(`Content-Length: ${p.length}\r\n\r\n`); readable.write(p); };
  const messages = () => Buffer.concat(chunks).toString('utf8').split(/Content-Length:\s*\d+\r\n\r\n/).slice(1).map((s) => JSON.parse(s));
  return { frame, messages };
}
const tick = () => new Promise((r) => setTimeout(r, 150));

test('the language server: Core diagnostics, definition, references across the project, rename, and a refusal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-lsp-'));
  try {
    mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'tests'));
    writeFileSync(join(dir, 'thunder.toml'), '[project]\nname = "p"\n');
    writeFileSync(join(dir, 'src', 'main.thunder'), SRC);
    writeFileSync(join(dir, 'tests', 'main-tests.thunder'), TESTS);
    const uri = pathToFileURL(join(dir, 'src', 'main.thunder')).href;
    const testUri = pathToFileURL(join(dir, 'tests', 'main-tests.thunder')).href;
    const s = session();
    s.frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    s.frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, text: SRC } } });
    s.frame({ jsonrpc: '2.0', id: 2, method: 'textDocument/definition', params: { textDocument: { uri }, position: { line: 30, character: 8 } } });
    s.frame({ jsonrpc: '2.0', id: 3, method: 'textDocument/references', params: { textDocument: { uri }, position: { line: 7, character: 5 }, context: { includeDeclaration: true } } });
    s.frame({ jsonrpc: '2.0', id: 4, method: 'textDocument/prepareRename', params: { textDocument: { uri }, position: { line: 7, character: 5 } } });
    s.frame({ jsonrpc: '2.0', id: 5, method: 'textDocument/rename', params: { textDocument: { uri }, position: { line: 7, character: 5 }, newName: 'explain payment' } });
    s.frame({ jsonrpc: '2.0', id: 6, method: 'textDocument/rename', params: { textDocument: { uri }, position: { line: 7, character: 5 }, newName: 'pay' } });
    s.frame({ jsonrpc: '2.0', id: 7, method: 'textDocument/prepareRename', params: { textDocument: { uri }, position: { line: 4, character: 0 } } });
    await tick();
    const m = s.messages();
    const by = (id) => m.find((x) => x.id === id);
    const caps = by(1).result.capabilities;
    assert.equal(caps.definitionProvider, true);
    assert.equal(caps.referencesProvider, true);
    assert.deepEqual(caps.renameProvider, { prepareProvider: true });
    // A Core program gets Core diagnostics (none here), never the mission checks' "Unrecognized top-level block".
    assert.deepEqual(m.find((x) => x.method === 'textDocument/publishDiagnostics').params.diagnostics, []);
    assert.deepEqual(by(2).result, [{ uri, range: { start: { line: 7, character: 3 }, end: { line: 7, character: 21 } } }]);
    assert.deepEqual(by(3).result.map((l) => `${l.uri === testUri ? 'tests' : 'src'}:${l.range.start.line}`), ['src:7', 'src:30', 'tests:1']);
    assert.deepEqual(by(4).result, { range: { start: { line: 7, character: 3 }, end: { line: 7, character: 21 } }, placeholder: 'describe   payment' });
    assert.deepEqual(Object.keys(by(5).result.changes).sort(), [uri, testUri].sort());
    assert.equal(by(5).result.changes[testUri][0].newText, 'explain payment');
    assert.match(by(6).error.message, /already the name of a function/);
    assert.match(by(7).error.message, /no name here/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the language server: a Core problem is shown at its own line with its hint; unsaved text is used', async () => {
  const s = session();
  const uri = 'file:///nowhere/broken.thunder';
  s.frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, text: 'Set total to 5\nsay totl\n' } } });
  await tick();
  const d = s.messages().find((x) => x.method === 'textDocument/publishDiagnostics').params.diagnostics;
  assert.equal(d.length, 1);
  assert.equal(d[0].range.start.line, 1);
  assert.equal(d[0].source, 'thunder');
  assert.match(d[0].message, /totl/);
});
