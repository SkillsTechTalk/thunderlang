// The Z3 solver, as a separate program on this computer (optional: Thunder works without it). Node only: nothing that
// runs in a browser imports this file.
//
// A question goes to Z3 as SMT-LIB 2 text on its standard input. The text is made only from this file's own names
// (v0, v1, n0, …) and whole numbers: no name, text, or comment from a program reaches Z3. No shell is used, the time and
// memory are limited, and Z3's answer is read as data. Anything but a clear answer is "unknown", with the reason.

import { spawn } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, sep } from 'node:path';

const MOST_OUTPUT = 1024 * 1024, MOST_QUERY = 8 * 1024 * 1024;

/**
 * The z3 program to use: `path` (from --z3), else THUNDER_Z3, else the first on PATH. One inside `project` is refused:
 * a repository must not choose the program that judges it. Gives { path } or { missing: text }.
 */
export function findZ3({ path = null, env = process.env, project = null } = {}) {
  const runs = (p) => { try { accessSync(p, constants.X_OK); return statSync(p).isFile(); } catch { return false; } };
  const real = (p) => { try { return realpathSync(p); } catch { return p; } };
  const inside = (p) => project && (real(p) + sep).startsWith(real(project) + sep);
  const asked = path ?? env.THUNDER_Z3 ?? null;
  if (asked) {
    if (!isAbsolute(asked)) return { missing: `Give the full path of z3, not "${asked}".` };
    if (!runs(asked)) return { missing: `There is no z3 to run at ${asked}.` };
    if (inside(asked)) return { missing: 'That z3 is inside this project. A project cannot bring the program that checks it.' };
    return { path: asked };
  }
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const p = join(dir, process.platform === 'win32' ? 'z3.exe' : 'z3');
    if (runs(p) && !inside(p)) return { path: p };
  }
  return { missing: 'Z3 is not installed. Install it (macOS: brew install z3; Debian or Ubuntu: apt install z3; Windows: winget install Microsoft.Z3) and run this again.' };
}

/** Run z3 once on some text. Never throws: { out } or { reason }. */
export function runZ3(path, text, { seconds = 10, megabytes = 1024, signal = null } = {}) {
  return new Promise((done) => {
    if (signal?.aborted) return done({ reason: 'It was stopped.' });
    if (text.length > MOST_QUERY) return done({ reason: 'The question is too large for this check.' });
    let child, out = '', size = 0, over = null, finished = false;
    const end = (r) => { if (finished) return; finished = true; clearTimeout(timer); signal?.removeEventListener('abort', stop); done(r); };
    const kill = (why) => { over = why; try { child.kill('SIGKILL'); } catch { /* already gone */ } };
    const stop = () => kill('It was stopped.');
    const timer = setTimeout(() => kill(`It took longer than ${seconds} seconds.`), seconds * 1000 + 500);
    try { child = spawn(path, ['-in', '-smt2', `-T:${Math.max(1, Math.ceil(seconds))}`, `-memory:${megabytes}`], { shell: false, stdio: ['pipe', 'pipe', 'ignore'], env: {}, windowsHide: true }); }
    catch (e) { end({ reason: `z3 did not start (${e.code ?? 'it cannot be run'}).` }); return undefined; }
    child.on('error', (e) => end({ reason: `z3 did not start (${e.code ?? 'it cannot be run'}).` }));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { size += d.length; if (size > MOST_OUTPUT) kill('z3 answered with too much text.'); else out += d; });
    child.on('close', (code) => end(over ? { reason: over } : /^\s*timeout\s*$/m.test(out) ? { reason: `It took longer than ${seconds} seconds.` } : { out, code }));
    child.stdin.on('error', () => { /* it stopped reading: its exit says why */ });
    child.stdin.end(text);
    signal?.addEventListener('abort', stop, { once: true });
    return undefined;
  });
}

/** z3's own version: { version } or { reason }. */
export async function z3Version(path, opts) {
  const r = await runZ3(path, '(get-info :version)\n', { seconds: 5, ...opts });
  if (r.reason) return r;
  const m = /^\s*\(:version "([\d.]+)[^"]*"\)\s*$/.exec(r.out);
  return m ? { version: m[1] } : { reason: 'The program did not answer as z3 does.' };
}

/** Terms as SMT-LIB 2: parts used more than once get a name, so the text stays small. */
export function toSmt(terms, { minimize = [] } = {}) {
  const uses = new Map(), vars = new Map(), order = [];
  const visit = (root) => { // (a stack, not recursion: a rule can be long)
    const todo = [[root, false]];
    while (todo.length) {
      const [x, after] = todo.pop();
      if (after) { order.push(x); continue; }
      const n = uses.get(x) ?? 0; uses.set(x, n + 1); if (n) continue;
      if (x.op === 'var') { if (!vars.has(x.id)) vars.set(x.id, { name: `v${vars.size}`, sort: x.sort }); continue; }
      if (!x.a) continue;
      todo.push([x, true]); for (const y of x.a) todo.push([y, false]);
    }
  };
  for (const t of [...terms, ...minimize]) visit(t);
  const SORT = { not: 'Bool', and: 'Bool', or: 'Bool', '=': 'Bool', '<': 'Bool', '<=': 'Bool', '+': 'Int', '-': 'Int', '*': 'Int', div: 'Int' };
  const sortOf = (x) => (x.op === 'int' ? 'Int' : x.op === 'bool' ? 'Bool' : x.op === 'var' ? x.sort : x.op === 'ite' ? sortOf(x.a[1]) : SORT[x.op]);
  const named = new Map(), lines = [];
  const write = (x) => {
    if (x.op === 'int') return x.v < 0n ? `(- ${-x.v})` : String(x.v);
    if (x.op === 'bool') return String(x.v);
    if (x.op === 'var') return vars.get(x.id).name;
    return named.get(x) ?? `(${x.op} ${x.a.map(write).join(' ')})`;
  };
  for (const x of order) if (uses.get(x) > 1 || order.length > 200) { const t = write(x), n = `n${named.size}`; lines.push(`(define-fun ${n} () ${sortOf(x)} ${t})`); named.set(x, n); }
  for (const t of terms) lines.push(`(assert ${write(t)})`);
  const size = (x) => { const w = write(x); return sortOf(x) === 'Bool' ? `(ite ${w} 1 0)` : `(ite (< ${w} 0) (- ${w}) ${w})`; };
  for (const t of minimize) lines.push(`(minimize ${size(t)})`);
  const head = [...vars.values()].map((v) => `(declare-const ${v.name} ${v.sort})`);
  return { text: ['(set-option :print-success false)', '(set-option :smt.random_seed 0)', ...head, ...lines, '(check-sat)'].join('\n') + '\n', vars };
}

/** One SMT-LIB answer as nested lists. Throws on anything that is not one. */
function parseAnswer(text) {
  const t = text.match(/[()]|[^\s()]+/g) ?? []; let i = 0;
  const one = () => { const x = t[i++]; if (x === undefined) throw new Error('cut short'); if (x === ')') throw new Error('unexpected )'); if (x !== '(') return x; const l = []; while (t[i] !== ')') l.push(one()); i++; return l; };
  const all = []; while (i < t.length) all.push(one());
  return all;
}

/**
 * Can all of `terms` be true together? { answer: 'no' } when no values make them true, { answer: 'yes', vars: Map } with values,
 * or { answer: 'unknown', reason }. `smallest`: ask for small values, so an example is easy to read.
 */
export async function askZ3(path, terms, { want = [], smallest = false, ...opts } = {}) {
  const q = toSmt(terms, { minimize: smallest ? want : [] });
  for (const v of want) if (!q.vars.has(v.id)) q.vars.set(v.id, null); // not in the question: any value will do
  const asked = [...q.vars].filter(([, v]) => v);
  const values = asked.length ? `(get-value (${asked.map(([, v]) => v.name).join(' ')}))\n` : '';
  const r = await runZ3(path, q.text + values, opts);
  const base = { query: q.text };
  if (r.reason) return { ...base, answer: 'unknown', reason: r.reason };
  let parts; try { parts = parseAnswer(r.out.replace(/\(error "[^"]*"\)/g, '(error)')); } catch { return { ...base, answer: 'unknown', reason: 'z3\'s answer was cut short or could not be read.' }; }
  const [said, got] = parts;
  if (said === 'unsat') { // (the values of "no" are an error, which is expected; anything else is not)
    if (parts.length === 1 || (parts.length === 2 && Array.isArray(got) && got[0] === 'error')) return { ...base, answer: 'no' };
    return { ...base, answer: 'unknown', reason: 'z3\'s answer could not be read.' };
  }
  if (said === 'unknown') return { ...base, answer: 'unknown', reason: 'z3 could not decide it.' };
  if (said !== 'sat') return { ...base, answer: 'unknown', reason: 'z3\'s answer could not be read.' };
  const vars = new Map();
  if (asked.length) {
    if (parts.length !== 2 || !Array.isArray(got) || got.length !== asked.length) return { ...base, answer: 'unknown', reason: 'z3\'s example could not be read.' };
    for (const [i, [id, v]] of asked.entries()) {
      const pair = got[i], x = Array.isArray(pair) && pair.length === 2 && pair[0] === v.name ? pair[1] : null;
      const n = Array.isArray(x) && x.length === 2 && x[0] === '-' && /^\d+$/.test(x[1]) ? -BigInt(x[1]) : typeof x === 'string' && /^\d+$/.test(x) ? BigInt(x) : null;
      const value = v.sort === 'Bool' ? (x === 'true' ? true : x === 'false' ? false : null) : n;
      if (value === null) return { ...base, answer: 'unknown', reason: 'z3\'s example could not be read.' };
      vars.set(id, value);
    }
  }
  return { ...base, answer: 'yes', vars };
}
