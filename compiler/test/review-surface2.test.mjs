// Fixes from the second review of the surfaces (S2-…): file kinds, the CLI, names, examples, templates, types, and colors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fileKind } from '../src/core/kind.mjs';
import { compileCore } from '../src/core/index.mjs';
import { renameAt, applyRename } from '../src/symbols.mjs';
import { formatCore } from '../src/core/format.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'src', 'cli.mjs');
const thunder = (args, cwd, env = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '', ...env } });
const inDir = (files, fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-s2-'));
  try {
    for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
    return fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

const MISSION = `
goal
  Pay once.

decision Example
  inputs
    age
  rule adult
    when age >= 18
    return Allowed
  default
    return Blocked

test Example
  case adult
    given age 20
    expect Allowed
`;

test('S2-01: every mission 1.x read is still a mission, and its tests run', () => {
  const firsts = ['﻿mission X', 'mission X # note', 'mission X:', 'mission Café', 'mission Two Words', '  mission X', 'use product # x\nmission X', 'title Pay once\nmission X', 'for admins and owners\nmission X', 'guarantee payment is charged once\n  verify a test\n\nmission X', 'note reviewer: careful\nmission X'];
  for (const f of firsts) assert.equal(fileKind(`${f}\n${MISSION}`).kind, 'mission', JSON.stringify(f));
  inDir({ 'bom.thunder': `﻿mission X\n${MISSION}`, 'cafe.thunder': `mission Café\n${MISSION}` }, (dir) => {
    for (const f of ['bom.thunder', 'cafe.thunder']) { const r = thunder(['test', f], dir); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /1\/1 passed/); }
  });
});

test('S2-01: every valid program is still a program', () => {
  const programs = [
    'use csv as csv\n\nsay 1\n', 'use csv # the spreadsheet library\n\nsay 1\n', 'Use csv\nsay 1\n', 'for each n in [1, 2]:\n  say n\n', 'test "adds":\n  Expect 1 + 1 to be 2\n',
    'note visit with 3 # log it\n\nTo note visit:\n  Receive n\n  say n\n', 'release it now\nsay 2\n\nTo release it now:\n  say 1\n', 'data entry here\ngoal\n\nTo data entry here:\n  say 1\n\nTo goal:\n  say 2\n',
    'title page with "x"\nrelease\n\nTo title page:\n  Receive t\n  say t\n\nTo release:\n  say 2\n',
  ];
  for (const p of programs) { const c = compileCore(p, { file: 'a.thunder' }); assert.ok(c.ok, p + JSON.stringify(c.diagnostics)); assert.equal(fileKind(p).kind, 'program', p); }
});

test('S2-28: check on a folder checks programs as programs; mission reports leave them out', () => {
  inDir({ 'Refund.thunder': `mission X\n${MISSION}`, 'loose.thunder': 'say "x"\n', 'app/thunder.toml': '[project]\nname = "a"\n', 'app/src/main.thunder': 'To greet:\n  Give "hi"\n\nsay greet\n', 'app/tests/t.thunder': 'Test "hi":\n  Expect greet to be "hi"\n', 'bad/broken.thunder': 'say missing thing\n' }, (dir) => {
    const ok = thunder(['check', 'app', '--json'], dir);
    assert.equal(ok.status, 0);
    const all = JSON.parse(thunder(['check', '.', '--json'], dir).stdout);
    const by = Object.fromEntries(all.files.map((f) => [f.file, f]));
    assert.deepEqual(Object.keys(by).sort(), ['Refund.thunder', 'app/src/main.thunder', 'app/tests/t.thunder', 'bad/broken.thunder', 'loose.thunder']);
    for (const f of ['Refund.thunder', 'app/src/main.thunder', 'app/tests/t.thunder', 'loose.thunder']) assert.equal(by[f].ok, true, f);
    assert.equal(by['bad/broken.thunder'].ok, false);
    assert.equal(by['loose.thunder'].kind, 'program');
    assert.ok(!existsSync(join(dir, 'app', 'generated')), 'check writes nothing');
    const sarif = JSON.parse(thunder(['check', '.', '--format', 'sarif'], dir).stdout);
    assert.deepEqual([...new Set(sarif.runs[0].results.filter((r) => r.level === 'error').map((r) => r.locations[0].physicalLocation.artifactLocation.uri))], ['bad/broken.thunder']);
    assert.match(thunder(['report', '.'], dir).stdout, /1 mission\(s\) in 1 file\(s\)/);
    assert.match(thunder(['atlas', '.'], dir).stdout, /1 mission\(s\)/);
    for (const c of ['prove', 'evidence', 'proof']) { const r = thunder([c, 'loose.thunder'], dir); assert.equal(r.status, 2, c); assert.match(r.stderr, /is a program, not a mission/); assert.equal(r.stdout, ''); }
    const wide = `A Trade has:\n  Symbol is text\n  Quantity is number\n  Price is money\n  Note is text\n\nSet t to a Trade with symbol "AAA" and quantity 10 and price $5 and note "a longer note than most notes are, to pass the width"\nsay t's note\n`;
    writeFileSync(join(dir, 'loose.thunder'), wide);
    assert.equal(thunder(['fmt', '.', '--write'], dir).status, 0);
    assert.notEqual(formatCore(wide), wide);
    assert.equal(readFileSync(join(dir, 'loose.thunder'), 'utf8'), formatCore(wide));
  });
});

test('S2-02: a closed pipe ends the command, also when errors go to the same pipe', { skip: process.platform === 'win32' }, () => {
  inDir({ 'bad.thunder': `${'say missing thing\n'.repeat(4000)}` }, (dir) => {
    const r = spawnSync('/bin/sh', ['-c', `"${process.execPath}" "${CLI}" check bad.thunder 2>&1 | true`], { cwd: dir, timeout: 60000, encoding: 'utf8' });
    assert.equal(r.error, undefined, 'it stopped by itself');
  });
});

test('S2-15, S2-16, S2-20: names every object has, aliases, format on a mission, and --help', () => {
  inDir({ 'M.thunder': `mission X\n${MISSION}` }, (dir) => {
    for (const c of ['constructor', 'toString', '__proto__']) { const r = thunder([c], dir); assert.equal(r.status, 2, c); assert.match(r.stderr, /there is no command/); }
    for (const c of ['plain', 'ai', 'completions', 'hover', 'version', 'help', '12factor']) { const r = thunder(['help', c], dir); assert.equal(r.status, 0, c + r.stderr); }
    assert.equal(thunder(['format', 'M.thunder', '--check'], dir).status, 0);
    const h = thunder(['read', '--help'], dir);
    assert.equal(h.status, 0); assert.match(h.stdout, /read <file\|dir>/);
  });
});

test('S2-13: anchor never says 100% of a file it did not read', () => {
  inDir({ 'a.txt': 'hello\n', 'e.ts': 'const a = 1;\n', 'M.thunder': `mission X\n${MISSION}` }, (dir) => {
    for (const f of ['a.txt', 'M.thunder']) { const r = thunder(['anchor', f], dir); assert.equal(r.status, 2, f); assert.match(r.stderr, /not code Thunder reads/); }
    const r = thunder(['anchor', 'e.ts'], dir);
    assert.match(r.stdout, /no functions/); assert.doesNotMatch(r.stdout, /100%/);
  });
});

test('S2-27: color never changes the words', async () => {
  const { paintReading, paintSentences } = await import('../src/term-reading.mjs');
  const { plain } = await import('../src/term.mjs');
  for (const l of ['  ✓ the minutes when open is over 30  (it is 40)', '  ✗ age otherwise', '  ◆ Is it when open?', 'Inputs: a, Takes b', '  ■ High when x', '  - If a when b']) {
    assert.equal(plain(paintReading(l, true)), l);
    assert.equal(plain(paintSentences(l, true)), l);
  }
  inDir({ 'w.py': 'def fee(minutes_when_open):\n    if minutes_when_open > 30:\n        return "high"\n    return "low"\n' }, (dir) => {
    const a = ['try', 'w.py', '--with', 'minutes_when_open=40'];
    assert.equal(plain(thunder(a, dir, { NO_COLOR: '', FORCE_COLOR: '1' }).stdout), thunder(a, dir).stdout);
  });
});

const at = (source, line, word) => ({ line, col: source.split('\n')[line - 1].indexOf(word) + 1 });
const lineOf = (source, text) => source.split('\n').findIndex((l) => l.includes(text)) + 1;
const rename = (source, where, word, to) => {
  const files = [{ path: 'a.thunder', source }];
  const r = renameAt(files, 'a.thunder', at(source, lineOf(source, where), word), to);
  return { ...r, text: r.ok ? applyRename(files, r.edits)[0].source : null };
};
const PROSE = `mission Refund

input
  amount: Money

guarantee the amount is charged once
  because the amount is real money
  verify a test that checks the amount

never
  charge the amount twice

constraints
  keep amount small
  amount >= 0

requires
  amount is known

outcome
  amount is refunded

invariant
  amount >= 0

decision Example
  inputs
    age
    score
  rule adult
    when age >= 18 and amount >= 5
    return Allowed
  default
    return Blocked

decision Other
  inputs
    age
  rule adult
    when age >= 21
    return Allowed
  default
    return Blocked

test Example
  case adult
    given age 20
    expect Allowed
`;

test('S2-03: a stored list is not renamed, because its items are saved under its name', () => {
  const src = 'A Habit has:\n  Name is text\n\nStore habits as a list of Habit\n\nsay length of habits\n';
  for (const l of [4, 6]) assert.match(renameAt([{ path: 'a.thunder', source: src }], 'a.thunder', at(src, l, 'habits'), 'routines').problem, /stored list: its items are saved/);
  assert.ok(rename('Keep limit at 5\n\nsay limit\n', 'Keep', 'limit', 'cap').ok);
});

test('S2-04, S2-05, S2-06: a mission rename writes the name asked for, leaves prose, and refuses names that are taken or Thunder words', () => {
  const r = rename(PROSE, 'amount: Money', 'amount', 'total');
  assert.ok(r.ok, r.problem);
  assert.deepEqual(r.edits.map((e) => PROSE.split('\n')[e.line - 1].trim()), ['amount: Money', 'amount >= 0', 'amount >= 0', 'when age >= 18 and amount >= 5']);
  assert.match(rename(PROSE, 'decision Example', 'Example', 'Other').problem, /already the name of a decision/);
  const c = rename(PROSE, 'decision Example', 'Example', 'other');
  assert.ok(c.ok); assert.match(c.text, /^decision other$/m); assert.match(c.text, /^test other$/m);
  assert.match(rename(PROSE, 'amount: Money', 'amount', 'Amount').text, /^ {2}Amount: Money$/m);
  for (const w of ['and', 'when', 'expect']) assert.match(rename(PROSE, 'amount: Money', 'amount', w).problem, /belongs to Thunder/);
  for (const w of ['score', 'Allowed']) assert.match(rename(PROSE, 'amount: Money', 'amount', w).problem, /already used/);
  const rule = rename(PROSE, 'rule adult', 'adult', 'grown');
  assert.ok(rule.ok); assert.equal(rule.edits.length, 1); assert.equal(rule.text.match(/rule adult/g).length, 1);
});

test('S2-18: a value may have its data type\'s name, and a range\'s name at the top of a file is found', () => {
  const src = 'An Order has:\n  Total is number\n\nTo cost:\n  Receive this as Order\n  Give this\'s Total\n\nFor each n from 1 to 3:\n  say n\n'.replace(/this/g, 'purchase');
  assert.ok(compileCore(src).ok);
  const r = rename(src, 'Receive', 'purchase', 'order');
  assert.ok(r.ok, r.problem); assert.ok(compileCore(r.text).ok);
  assert.equal(rename(src, 'For each', 'n from', 'count').edits.length, 2);
});

test('S2-17: the language server knows a project\'s files are programs and gives programs no mission words', async () => {
  const { PassThrough } = await import('node:stream');
  const { pathToFileURL } = await import('node:url');
  const { startLspServer } = await import('../src/lsp.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'thunder-s2-lsp-'));
  try {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'thunder.toml'), '[project]\nname = "p"\n');
    writeFileSync(join(dir, 'src', 'empty.thunder'), '');
    const readable = new PassThrough(), writable = new PassThrough(), chunks = [];
    writable.on('data', (c) => chunks.push(c));
    startLspServer({ readable, writable });
    const send = (m) => { const b = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...m })); readable.write(`Content-Length: ${b.length}\r\n\r\n`); readable.write(b); };
    const uri = pathToFileURL(join(dir, 'src', 'empty.thunder')).href;
    send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'thunder', version: 1, text: '' } } });
    send({ id: 1, method: 'textDocument/completion', params: { textDocument: { uri }, position: { line: 0, character: 0 } } });
    send({ id: 2, method: 'textDocument/completion', params: { textDocument: { uri: pathToFileURL(join(dir, '..', 'm.thunder')).href }, position: { line: 0, character: 0 } } });
    await new Promise((r) => setTimeout(r, 200));
    const msgs = Buffer.concat(chunks).toString().split(/Content-Length:\s*\d+\r\n\r\n/).slice(1).map((s) => JSON.parse(s));
    assert.deepEqual(msgs.find((m) => m.method === 'textDocument/publishDiagnostics').params.diagnostics, []);
    assert.deepEqual(msgs.find((m) => m.id === 1).result, []);
    assert.ok(msgs.find((m) => m.id === 2).result.length > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('S2-07, S2-08: an example is cut outside its text, without its comment, and says how it compares', async () => {
  const { examplesOf } = await import('../src/examples.mjs');
  const fns = 'To greet:\n  Receive name as text\n  Give name\n\nTo add:\n  Receive x and y\n  Give x + y\n\n';
  const lines = [
    ['greet with "how to be nice" to be "how to be nice"', ['"how to be nice"'], 'equals', 'is', '"how to be nice"'],
    ['greet with "to fail # x" to be "q"', ['"to fail # x"'], 'equals', 'is', '"q"'],
    ['greet with "a \\" to be b" to be "c"', ['"a \\" to be b"'], 'equals', 'is', '"c"'],
    ['add with 1 and 2 to be 3  # a comment', ['1', '2'], 'equals', 'is', '3'],
    ['add with 1 and 2 to be between 2 and 4', ['1', '2'], 'compares', 'is between', '2 and 4'],
    ['add with 1 and 2 to be above 2', ['1', '2'], 'compares', 'is more than', '2'],
    ['add with 1 and 2 to be not 4', ['1', '2'], 'compares', 'is not', '4'],
    ['greet with "ab" to contain "a"', ['"ab"'], 'compares', 'contains', '"a"'],
    ['add with (add with 1 and 2) and 3 to fail with "to be"', ['(add with 1 and 2)', '3'], 'fails', null, '"to be"'],
  ];
  for (const source of [fns, '']) { // '': read from the text (the functions are in another file)
    const r = examplesOf(`${source}Test "t":\n${lines.map(([l]) => `  Expect ${l}\n`).join('')}`, { kind: 'program' });
    assert.equal(r.examples.length, lines.length);
    r.examples.forEach((e, i) => assert.deepEqual([e.inputs.map((x) => x.text), e.expected.mode, e.expected.comparison, e.expected.text, e.inputsUnread], [...lines[i].slice(1), undefined], lines[i][0]));
  }
});

test('S2-11: the template\'s recursion stops at a part that is nothing', async () => {
  const { templateOf } = await import('../src/template.mjs');
  const { runInProcess } = await import('../src/core/engine-core.mjs');
  for (const [def, value] of [['  Parent is optional Line', 'a Line with name "x" and parent (a Line with name "y")'], ['  Children is optional list of Line', 'a Line with name "x" and children [a Line with name "y"]']]) {
    const src = `A Line has:\n  Name is text\n${def}\n`;
    const t = templateOf(src, 'Line');
    assert.ok(t.check.draft, JSON.stringify(t.check));
    const c = compileCore(`${src}\n${t.text.replace('Give ?', 'Give 1')}\nsay handle line with (${value})\n`, { file: 'a.thunder' });
    assert.ok(c.ok, JSON.stringify(c.diagnostics));
    const r = runInProcess({ entry: c, cwd: '.' });
    assert.equal(r.stdout, '1\n', r.stderr);
  }
});

test('S2-12: a hole is offered only what is set on the way to it', () => {
  const names = (src) => compileCore(src).diagnostics.filter((d) => d.code === 'TC120').map((d) => d.hole.available.map((a) => a.name));
  const shape = 'A Shape is one of:\n  Circle with radius as number\n  Square with side as number\n\nTo area:\n  Receive shape as Shape\n  Set base to 2\n  Depending on shape:\n    Circle:\n      Set radius to shape\'s radius\n      Give ?number\n    Square:\n      Set side to shape\'s side\n      Give ?number\n';
  assert.deepEqual(names(shape), [['base', 'radius'], ['base', 'side']]);
  assert.deepEqual(names('To f:\n  Receive x as number\n  When x is 1:\n    Set y to 2\n  Otherwise:\n    Set y to 3\n  Give ?number\n'), [['x', 'y']]);
  assert.deepEqual(names('To f:\n  Receive x as number\n  When x is 1:\n    Set y to 2\n  Give ?number\n'), [['x']]);
});

test('S2-20: template --write keeps the file\'s line endings', () => {
  inDir({ 'c.thunder': 'A Box has:\r\n  Size is number\r\n' }, (dir) => {
    assert.equal(thunder(['template', 'c.thunder', 'Box', '--write'], dir).status, 0);
    const text = readFileSync(join(dir, 'c.thunder'), 'utf8');
    assert.equal(text.match(/\n/g).length, text.match(/\r\n/g).length);
  });
});

test('S2-14: every declared export exists, every export is declared, and the declarations compile', async (t) => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  let ts;
  try { ts = require('typescript'); } catch { t.skip('typescript is not installed here'); return; }
  const root = join(HERE, '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const OPTIONAL_PEERS = new Set(Object.keys(pkg.peerDependenciesMeta ?? {}).filter((p) => pkg.peerDependenciesMeta[p].optional));
  for (const [key, v] of Object.entries(pkg.exports)) {
    if (!v.types || key === './react') continue; // ./react needs the app's own React
    const types = join(root, v.types);
    const program = ts.createProgram([types], { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, skipLibCheck: false, types: [] });
    assert.deepEqual(ts.getPreEmitDiagnostics(program).map((d) => `${d.file?.fileName.split('/').pop()}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`), [], key);
    const checker = program.getTypeChecker();
    const declared = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(types)))
      .filter((s) => (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s).flags & ts.SymbolFlags.Value).map((s) => s.name).sort();
    let mod;
    try { mod = await import(join(root, v.import)); } catch (e) {
      // An entry for an optional peer (react-native) loads only in an app that has it; its declarations were still checked.
      const peer = /Cannot find package '([^']+)'/.exec(e.message)?.[1];
      if (e.code === 'ERR_MODULE_NOT_FOUND' && peer && OPTIONAL_PEERS.has(peer)) { t.diagnostic(`${key}: ${peer} is not installed here, so its exports were not loaded`); continue; }
      throw e;
    }
    assert.deepEqual(declared, Object.keys(mod).sort(), key);
  }
});

test('S2-21: two callbacks on one line are two members', async () => {
  const { thunderModel } = await import('../src/model.mjs');
  const m = thunderModel([{ path: 'a.ts', source: 'export function A(xs) {\n  return run(() => { a(); return 1; }, () => { b(); return 2; });\n}\n' }]);
  const ids = m.members.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(' '));
  assert.equal(ids[1], 'a.ts##A›callbackatline2#2', 'the first keeps its id');
});

test('S2-22: Flow renders on a server without a warning', async (t) => {
  let h, renderToString, kit;
  try { ({ createElement: h } = await import('react')); ({ renderToString } = await import('react-dom/server')); kit = await import('../src/react/reading.mjs'); } catch { t.skip('react is not installed here'); return; }
  const errors = [];
  const before = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try { renderToString(h(kit.Flow, { flow: { nodes: [{ id: 'a', kind: 'start', text: 'Start', lane: 0, row: 0 }], edges: [] } })); } finally { console.error = before; }
  assert.deepEqual(errors, []);
});

test('S2-24, S2-25: the playground tries functions of programs with alternatives, stores, and commented headers, one value per box', async () => {
  const P = await import('../../src/app/playground/core-playground.mjs');
  const src = 'A Payment is one of:\n  Cash\n  Card with fee as number\n\nA Habit has:\n  Name is text\n\nStore habits as a list of Habit\n\nTo cost:\n  Receive p as Payment\n  Depending on p:\n    Cash:\n      Give 0\n    Card:\n      Give p\'s fee\n\nTo twice: # doubles it\n  Receive n as number\n  Give n * 2\n\nTo same:\n  Receive x as yes/no\n  Give x\n\nTo how many:\n  Give length of habits\n\nsay cost with a cash Payment\n';
  assert.deepEqual(P.problemsOf(src), []);
  const tried = (fn, ...v) => { const r = P.tryCall(src, fn, v); return r.ok ? r.value : r.error; };
  assert.equal(tried('twice', '4'), '8');
  assert.equal(tried('cost', 'a card Payment with fee 3'), '3');
  assert.equal(tried('cost', 'a cash Payment'), '0');
  assert.equal(tried('same', 'yes and no'), 'no');
  assert.equal(tried('how many'), '0');
  for (const v of ['"text"', '[1, 2]', '$5']) assert.equal(P.tryCall('To echo:\n  Receive x\n  Give x\n', 'echo', [v]).ok, true, v);
});
