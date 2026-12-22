// thunder_runtime.mjs, the runtime compiled TypeScript uses, and its declarations (thunder_runtime.d.mts).
//
// One meaning of Thunder: the runtime is engine-values.mjs, byte for byte (the same values, rules, and messages the
// Thunder engine uses), followed by a small Node part: call frames for error lines, output, reading files, and
// running the program or its tests. compiler/test/core-engines.mjs runs every Core test program on Python, the
// Thunder engine, and compiled TypeScript, and requires the same output from all three.
import { readFileSync } from 'node:fs';
// A Windows checkout can have CRLF line ends: the lines cut out below are matched with \n.
const lf = (text) => text.replace(/\r\n/g, '\n');
import * as VALUES from './engine-values.mjs';
import { byText } from '../text-order.mjs';

const VALUES_SOURCE = lf(readFileSync(new URL('./engine-values.mjs', import.meta.url), 'utf8'));
// npm packages (Use "<package>" from npm): the boundary between Thunder values and JavaScript values. Its import
// line is dropped: in thunder_runtime.mjs the names it uses are the runtime's own.
const NPM_SOURCE = lf(readFileSync(new URL('./runtime-npm.mjs', import.meta.url), 'utf8')).replace(/^import [^\n]*\n/m, '');
// Stored lists (Store habits as a list of Habit): the file format the Thunder engine and Python use, byte for byte,
// so the three read and write the same data/<name>.json. Its import and re-export lines are dropped (the runtime has
// those names already).
const STORE_SOURCE = lf(readFileSync(new URL('./store-format.mjs', import.meta.url), 'utf8'))
  .replace(/^import [^\n]*\n/m, '').replace(/^export \{ RecordVal \};\n/m, '');

/** The Node part: everything here is about running, not about what a value means. */
const NODE_PART = `
// ── Running compiled TypeScript: frames (for error lines), output, files, and the program or its tests ───────────
import * as nodeFs from 'node:fs';
import { readFileSync as nodeReadFile, realpathSync as nodeRealpath, writeFileSync as nodeWriteFile, mkdirSync as nodeMkdir, renameSync as nodeRename } from 'node:fs';
import { resolve as nodeResolve, dirname as nodeDirname } from 'node:path';
import { fileURLToPath as nodeFileURLToPath } from 'node:url';
import { spawnSync as nodeSpawnSync } from 'node:child_process';
import { createServer as nodeCreateServer } from 'node:http';

const frames = [];
let aborted = false;
const snapshot = () => frames.map((f) => ({ file: f.file, line: f.line }));

/** A frame for a program, a test, or a kept value (as the engine's withFrame). */
export function enterFrame(file, line) {
  if (frames.length >= MAX_FRAMES) throw new PyErr('RecursionError', 'maximum recursion depth exceeded');
  const f = { file, line };
  frames.push(f);
  return f;
}
/** A frame for a call; \`first\` is the Thunder line the function starts on (where Python stops when it is too deep). */
export function enterCall(file, line, first) {
  if (frames.length >= MAX_FRAMES) {
    const err = new PyErr('RecursionError', 'maximum recursion depth exceeded');
    if (first != null) err.where = [...snapshot(), { file, line: first }];
    throw err;
  }
  const f = { file, line };
  frames.push(f);
  return f;
}
export function leave() { frames.pop(); }
/** The innermost frame (a record's Never rule runs in its caller's frame). */
export function topFrame() { return frames[frames.length - 1]; }
/** An error on its way out of a frame: remember where it happened (the innermost frames first seen). */
export function fail(e) { const err = asPyErr(e); if (!err.where) err.where = snapshot(); return err; }
function withFrame(frame, fn) {
  if (frames.length >= MAX_FRAMES) throw new PyErr('RecursionError', 'maximum recursion depth exceeded');
  frames.push(frame);
  try { return fn(); } catch (e) { throw fail(e); } finally { frames.pop(); }
}
/** A key for sorting by a field: it runs in a frame at the sorting line, as the generated Python's lambda does. */
export function keyAt(F, get) { const frame = { file: F.file, line: F.line }; return (item) => withFrame(frame, () => get(item)); }

export function say(text) { process.stdout.write(\`\${text}\\n\`); }
const FILES = nodeFiles(nodeFs, nodeResolve);
export function openFile(path, mode) { return openFileVia(FILES, process.cwd(), path, mode); }
export function readText(path) { return readTextVia((p, c) => nodeReadFile(nodeResolve(c, p), 'utf8'), process.cwd(), path); }

/** Records: their kind (name, fields, and Never rules), making one, and setting a field. */
export function recordKind(py, fields, rules = {}) { return { isRecord: true, py, fields, rules }; }
export function setAttr(obj, name, value) {
  setAttrWith((rec) => { for (const r of Object.hasOwn(rec.cls.rules, name) ? rec.cls.rules[name] : []) never(r.cond(value), r.text, r.line, value); }, obj, name, value);
}
export function setField(obj, key, value) { setFieldWith(setAttr, obj, key, value); }
/** A record an answer is read as: its class, its fields' kinds, and its alternatives. */
export const answerKind = (as) => ({ cls: as.cls, fields: as.fields, alts: as.cls.alts, needs: as.cls.needs });
export function newRecord(cls, pairs) { return newRecordWith(setAttr, cls, new Map(pairs)); }

function report(e) { process.stderr.write(\`\${describeError(asPyErr(e))}\\n\`); process.exitCode = 1; aborted = true; }
/** Work out a file's kept values; an error stops the program with a Thunder message. */
export function init(file, fn) {
  if (aborted) return;
  const F = { file, line: 0 };
  try { withFrame(F, () => fn(F)); } catch (e) { report(e); }
}
/** Is this module the one Node was asked to run? */
export function isEntry(url) {
  const arg = process.argv[1];
  if (!arg) return false;
  const real = (p) => { try { return nodeRealpath(p); } catch { return p; } };
  const strip = (p) => real(p).replace(/\\\\/g, '/').replace(/\\.(ts|mts|js|mjs)$/, '');
  return strip(nodeFileURLToPath(url)) === strip(nodeResolve(arg));
}
/** Stored lists: empty until the program runs (run fills them from data/<name>.json), saved when it finishes well. */
const STORES = [];
export function newStore(file, line, name, cls, fields) { const items = []; STORES.push({ file, line, name, cls, kinds: { fields, get alts() { return cls.alts; }, get needs() { return cls.needs; } }, items }); return items; }
function fillStores() {
  for (const st of STORES) {
    const path = \`data/\${st.name}.json\`;
    let text;
    try { text = nodeReadFile(nodeResolve(process.cwd(), path), 'utf8'); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    withFrame({ file: st.file, line: st.line }, () => { st.items.splice(0, st.items.length, ...storeFromText(text, st.kinds, path, (given) => newRecordWith(setAttr, st.cls, given))); });
  }
}
/** A save writes a new file next to the old one, then renames it, so a file is never left half written. */
function saveStores() {
  // Every list is written as text first, so one that can't be saved stops the save before any file is changed.
  const texts = STORES.map((st) => withFrame({ file: st.file, line: st.line }, () => storeToText(st.items, st.kinds, \`data/\${st.name}.json\`)));
  const paths = STORES.map((st, i) => {
    const path = nodeResolve(process.cwd(), \`data/\${st.name}.json\`);
    nodeMkdir(nodeDirname(path), { recursive: true });
    nodeWriteFile(\`\${path}.saving\`, texts[i]);
    return path;
  });
  for (const path of paths) nodeRename(\`\${path}.saving\`, path);
}
/** calling POST /habits: an endpoint called directly. When it does not finish well, stored lists are put back, as the server does. */
export function calling(f, ...args) {
  const back = storesNow(STORES.map((st) => st.items));
  try { return f(...args); } catch (e) { back(); throw e; }
}
// ── HTTP (When someone calls GET /habits: and the answer from GET "…"): data in the stored-list format ──────────
let answeredStatus = null;
/** Give … with status 201: the status this request answers with (a direct call in a test ignores it). */
export function answerStatus(status) { answeredStatus = status; }
let answeredCookies = [];
/** Set the cookie "session" to token (null: Remove the cookie): sent with this request's answer. */
export function answerCookie(name, text) { answeredCookies.push([name, text]); }
/** Stop with "…" and status 404: a Stop that an endpoint answers with that status. */
export function stopWith(message, status) { const e = Stop(message); e.status = status; return e; }

/** the secret "NAME": read from this process's environment. */
export function secret(name) { return secretFrom(name, (n) => process.env[n]); }

/** the answer from GET "…": the answer's text, or records read from it (as = { cls, fields, many }). */
export function httpCall(method, url, body, as, using = null) {
  const where = \`The answer from \${method} \${url}\`;
  const wrong = addressProblem(url);
  if (wrong) throw CallFailed(\`\${method} \${pyStr(url)} could not be reached (\${wrong}).\`);
  const secret = using ? using.secret : null;
  const headers = secret ? secretHeader(secret, using.header, method, url) : null;
  // The secret's header goes in on stdin, never on the command line.
  const r = nodeSpawnSync(process.execPath, ['-e', FETCH_SCRIPT], { input: JSON.stringify({ method, url, body: body === null || body === undefined ? null : dataJson(body), headers }), encoding: 'utf8', maxBuffer: Infinity });
  let out;
  try { out = JSON.parse(r.stdout); } catch { throw CallFailed(\`\${method} \${url} could not be reached.\`); }
  if (out.error) throw CallFailed(\`\${method} \${url} could not be reached (\${unreachableReason(out)}).\`);
  if (secret && out.status >= 300 && out.status <= 399) throw secretRedirected(method, url, out.status);
  if (out.status < 200 || out.status > 299) throw CallFailed(\`\${method} \${url} answered \${out.status}: \${withoutSecret(out.text.trim(), secret).slice(0, 300)}\`);
  if (!as) return out.text;
  const { value: data, problem } = readJson(out.text, () => ConversionFailed(\`\${where} is not JSON Thunder can read.\`));
  if (problem) throw problem;
  const kind = answerKind(as), make = (given, k = kind) => newRecordWith(setAttr, k.cls, given);
  if (as.many) {
    if (!Array.isArray(data)) throw ConversionFailed(\`\${where} should be a list, written [ … ].\`);
    return data.map((row, i) => recordFrom(row, kind, \`\${where}, item \${i + 1}\`, make, 'it has'));
  }
  return recordFrom(data, kind, where, make, 'it has');
}

/** Answer requests on this machine, one at a time, until stopped (Ctrl+C). Stored lists are saved after each request that finishes well. */
function serve(routes) {
  const host = process.env.THUNDER_HOST || '127.0.0.1';
  const port = Number(process.env.THUNDER_PORT || 8080);
  const table = routes.map((r) => ({ ...r, parts: pathParts(r.path) }));
  const told = (e0) => { try { const e = asPyErr(e0); return { e, text: explain(e), full: describeError(e) }; } catch { return { text: \`The program failed: \${e0?.message ?? e0}\`, full: e0?.stack ?? String(e0) }; } };
  const handle = (req, res, bytes) => {
    const send = (status, data, cookies = []) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), ...(cookies.length ? { 'set-cookie': cookieHeaders(cookies, req.headers.host) } : {}) });
      res.end(data);
      process.stdout.write(\`\${req.method} \${req.url} -> \${status}\n\`);
    };
    const problem = (status, text) => send(status, JSON.stringify({ problem: text }));
    const failed = (e0) => { const t = told(e0); process.stderr.write(\`\${t.full}\n\`); return problem(500, t.text); };
    try {
      const target = requestTarget(req.url);
      const { r, found, status, problem: why } = routeFor(table, req.method, target);
      if (!r) return problem(status, why);
      let given;
      try { given = requestInputs(r, found, target.query, bytes, undefined, req.headers.cookie); } catch (e) { return problem(400, explain(asPyErr(e))); }
      if (given.problem) return problem(400, given.problem);
      answeredStatus = null; answeredCookies = [];
      // A request that does not finish well changes nothing: stored lists are put back, and nothing is saved.
      const back = storesNow(STORES.map((st) => st.items));
      let data;
      try {
        data = dataJson(r.handler(...given.args)); // an answer that can't be written is reported with its line
        saveStores();
      } catch (e0) {
        back();
        const { e } = told(e0);
        if (e?.pyType === 'Stop') return problem(e.status ?? 400, explain(e));
        if (e?.pyType === 'RuleBroken') return problem(422, explain(e));
        return failed(e0);
      }
      return send(answeredStatus ?? 200, data, answeredCookies);
    } catch (e) { return failed(e); }
  };
  const server = nodeCreateServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => handle(req, res, Buffer.concat(chunks)));
  });
  server.on('error', (e) => { process.stderr.write(\`\${listenProblem(e.code ?? e.message, host, port)}\n\`); process.exitCode = 1; });
  server.listen(port, host, () => {
    process.stdout.write(\`Thunder is answering on http://\${host}:\${port}\n\${routes.map((r) => \`  \${r.method} \${r.path}\n\`).join('')}Press Ctrl+C to stop.\n\`);
  });
  process.on('SIGINT', () => { process.stdout.write('Stopped answering.\\n'); server.close(); process.exit(0); });
}

/** Run the program: stored lists are filled first and saved only when it finishes well; with endpoints, then answer requests. */
export function run(main, routes) {
  if (aborted) return;
  try { fillStores(); main(); saveStores(); } catch (e) { report(e); return; }
  if (routes && routes.length) serve(routes);
}
/** Every Test block, the way run_tests.py runs them: one line per test, then the totals. */
export function runTests(modules) {
  if (aborted) return;
  let passed = 0, failed = 0;
  for (const [file, tests] of modules) {
    for (const [title, fn, line] of tests) {
      for (const st of STORES) st.items.length = 0; // each Test starts with empty stored lists
      try { fn(); passed++; say(\`PASS  \${title} (\${file}, line \${line})\`); }
      catch (e) { failed++; say(\`FAIL  \${title} (\${file}, line \${line})\`); say(\`      \${describeError(asPyErr(e))}\`); }
    }
  }
  const total = passed + failed;
  say(\`\${total} test\${total === 1 ? '' : 's'}: \${passed} passed, \${failed} failed\`);
  if (failed) process.exitCode = 1;
}
`;

const NODE_EXPORTS = { functions: ['answerCookie', 'enterFrame', 'enterCall', 'leave', 'topFrame', 'fail', 'keyAt', 'say', 'readText', 'openFile', 'recordKind', 'setAttr', 'setField', 'newRecord', 'answerKind', 'init', 'isEntry', 'run', 'runTests', 'newStore', 'answerStatus', 'stopWith', 'httpCall', 'secret', 'calling', 'toJs', 'fromJs', 'library', 'callLibrary', 'getLibrary', 'openLibrary', 'closeLibrary'] };

const HEADER = `// thunder_runtime.mjs: written by the Thunder compiler next to compiled TypeScript. Standard library only.
// The values and rules here are the Thunder engine's own (engine-values.mjs), so compiled TypeScript, the Thunder
// engine, and compiled Python say the same thing for the same program.
`;

export const TS_RUNTIME = `${HEADER}\n${VALUES_SOURCE.trimEnd()}\n${STORE_SOURCE.trimEnd()}\n${NODE_PART}\n${NPM_SOURCE}`;

const isClass = (v) => typeof v === 'function' && /^class\b/.test(Function.prototype.toString.call(v));

/** Declarations for the runtime, made from its exports: every function takes and gives values of any kind. */
function declarations() {
  const L = ['// thunder_runtime.d.mts: types for thunder_runtime.mjs (written by the Thunder compiler).', '// Thunder values are checked when the program runs; to TypeScript they are of any kind.', ''];
  for (const [name, v] of Object.entries(VALUES).sort(([a], [b]) => byText(a, b))) {
    if (isClass(v)) L.push(`export declare class ${name} { constructor(...args: any[]); [key: string]: any; static [key: string]: any; }`);
    else if (typeof v === 'function') L.push(`export declare function ${name}(...args: any[]): any;`);
    else L.push(`export declare const ${name}: any;`);
  }
  for (const f of NODE_EXPORTS.functions) L.push(`export declare function ${f}(...args: any[]): any;`);
  return `${L.join('\n')}\n`;
}

export const TS_RUNTIME_DTS = declarations();
