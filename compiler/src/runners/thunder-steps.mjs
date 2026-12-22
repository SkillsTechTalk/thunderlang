// Records every step a TypeScript program made by Thunder takes: node thunder-steps.mjs FOLDER MODULE OUT [FUNCTION]
//
// Runs MODULE's main part once (or only FUNCTION, which takes nothing), with V8's own debugger in this process
// (node:inspector). It stops at the first line made from each Thunder line (`// thunder:N`) and at the end of each call, and reads
// the names that are there, as Thunder shows them. Nothing is run a second time to find a value.
import { Session } from 'node:inspector';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [folderArg, module, out, only] = process.argv.slice(2), folder = realpathSync(folderArg), MOST = 20000, TAG = /\/\/ thunder:(\d+)\s*$/;
const runtime = await import(pathToFileURL(join(folder, 'thunder_runtime.mjs')).href);
const view = (v) => { try { return typeof v === 'string' ? v : runtime.show(v); } catch { return '…'; } };
const steps = [], calls = new WeakMap(); const byId = new Map(); let called = 0, truncated = false, gives = null;
const own = (f) => { let c = calls.get(f); if (!c) { calls.set(f, c = { id: ++called, seen: new Map(), loops: [], last: null }); byId.set(c.id, c); } return c; };
// What the paused code is asked: which call it is, and what its names hold. Only these two functions are called.
globalThis.__thunderCall = (f) => own(f).id;
globalThis.__thunderNames = (f, names) => { const c = own(f); c.now = Object.entries(names).filter(([, v]) => v !== undefined && typeof v !== 'function').map(([k, v]) => [k, view(v)]); return c.id; };
// Thunder's own copy of the code (debug-record.mjs) hands over what each return gives, and each failure on its way out.
globalThis.__thunderGave = (f, v) => { const { last } = own(f); if (last && v != null) last.gives = view(v); return v; };
let pending = '';
globalThis.__thunderEnd = () => {}; // where a call is over: the last look at its names
globalThis.__thunderSaid = (f) => { const { last } = own(f); if (last && pending) last.said = (last.said ?? '') + pending; pending = ''; };
globalThis.__thunderFailed = (f, e) => { const { last } = own(f); if (last) last.failed = true; return e; };

const session = new Session(); session.connect();
const post = (method, params) => { let r, err; session.post(method, params, (e, x) => { err = e; r = x; }); if (err) throw new Error(`${method}: ${err.message}`); return r; };
const files = new Map(); // scriptId → { source, marks: Map(line → thunder line), names: Set(function), ends: Set('line:col') }

session.on('Debugger.scriptParsed', ({ params: { scriptId, url } }) => {
  if (!url.startsWith('file:')) return; let path; try { path = realpathSync(fileURLToPath(url)); } catch { return; }
  if (dirname(path) !== folder || !path.endsWith('.ts') || path.endsWith('run_tests.ts')) return;
  const rows = readFileSync(path, 'utf8').split('\n'), source = JSON.parse(rows.map((r) => /^const FILE = (".*");$/.exec(r)?.[1]).find(Boolean) ?? '""'), marks = new Map(), seen = new Set(), names = new Set(rows.map((r) => /^\s*(?:export )?(?:async )?function (\w+)/.exec(r)?.[1]).filter(Boolean));
  rows.forEach((row, i) => { const m = TAG.exec(row)?.[1] ?? null; if (m && !seen.has(m) && /^\s/.test(row) && !/^(?:\}|export |try \{)/.test(row.trim())) { seen.add(m); marks.set(i, { line: Number(m), col: /^\s*/.exec(row)[0].length, loop: /^\s*(?:for|while)\b/.test(row) }); } });
  const ends = new Set(); rows.forEach((row, i) => { if (!/^const |^import /.test(row)) for (const m of row.matchAll(/__thunderEnd\(/g)) ends.add(`${i}:${m.index}`); }); files.set(scriptId, { source, marks, names, ends });
  for (const [i, { col }] of marks) post('Debugger.setBreakpoint', { location: { scriptId, lineNumber: i, columnNumber: col } });
  for (const e of ends) { const [lineNumber, columnNumber] = e.split(':').map(Number); post('Debugger.setBreakpoint', { location: { scriptId, lineNumber, columnNumber } }); }
});

/** The names a frame can see in its own function, in the order they were made. */
function namesOf(frame) {
  const names = [];
  for (const s of frame.scopeChain) { if (!['block', 'local', 'catch'].includes(s.type)) break; names.unshift(...post('Runtime.getProperties', { objectId: s.object.objectId, ownProperties: true }).result.map((p) => p.name)); if (s.type === 'local') break; }
  return [...new Set(names)].filter((n) => /^[A-Za-z]\w*$/.test(n) && n !== 'F' && n !== 'arguments');
}
const written = (k) => k.replace(/_/g, ' ').trim();
function changed(frame) {
  const names = namesOf(frame), r = post('Debugger.evaluateOnCallFrame', { callFrameId: frame.callFrameId, expression: `typeof F === 'undefined' ? 0 : __thunderNames(F, { ${names.join(', ')} })`, returnByValue: true });
  if (r.exceptionDetails || !r.result.value) return {};
  const c = byId.get(r.result.value), sets = {}; for (const [k, v] of c.now) if (c.seen.get(k) !== v) { sets[written(k)] = v; c.seen.set(k, v); }
  return sets;
}
session.on('Debugger.paused', ({ params: { callFrames } }) => {
  const [frame] = callFrames, file = files.get(frame.location.scriptId); if (!file?.names.has(frame.functionName)) return; // what a type does for itself is not a line anyone wrote
  const mark = file.marks.get(frame.location.lineNumber), asked = post('Debugger.evaluateOnCallFrame', { callFrameId: frame.callFrameId, expression: "typeof F === 'undefined' ? 0 : __thunderCall(F)", returnByValue: true }).result?.value; if (!asked) return;
  const c = byId.get(asked);
  if (file.ends.has(`${frame.location.lineNumber}:${frame.location.columnNumber}`)) { const left = changed(frame); if (c.last && Object.keys(left).length) c.last.after = { ...c.last.after, ...left }; return; }
  if (!mark) return;
  c.loops = c.loops.filter((x) => x.col < mark.col || x === mark); // a loop's own line, between two rounds, is not a step
  if (mark.loop) { if (c.loops.includes(mark)) return; c.loops.push(mark); }
  if (steps.length >= MOST) { truncated = true; return; }
  const sets = changed(frame);
  const depth = callFrames.filter((f) => files.get(f.location.scriptId)?.names.has(f.functionName)).length;
  c.last = { n: steps.length + 1, file: file.source, line: mark.line, depth, fn: frame.functionName === 'main' ? null : written(frame.functionName), call: c.id, ...(Object.keys(sets).length ? { sets } : {}) }; steps.push(c.last);
});
post('Debugger.enable');
const write = process.stdout.write.bind(process.stdout); let started = false;
process.stdout.write = (text, ...rest) => { if (started) pending += text; return write(text, ...rest); };
const program = await import(pathToFileURL(join(folder, `${module}.ts`)).href); started = true;
process.on('exit', () => { post('Debugger.disable'); writeFileSync(out, JSON.stringify({ steps, truncated, gives, version: process.version })); });
runtime.run(only ? () => { gives = view(program[only]()); } : program.main);
