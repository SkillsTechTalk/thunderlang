// Getting a recording to step through: the program, or one rule with the inputs you name, run once.
//
//   Ship.thunder ──┬─ the Thunder engine ─────────────────────────┐
//                  ├─ compiled Python, watched line by line ──────┼─▶ one kind of recording: Thunder lines and values
//                  └─ compiled TypeScript, watched line by line ──┘
//
// Node only. The steps are Thunder's in all three; what is watched is the code that really runs.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { COMPILER_VERSION } from './emit.mjs';
import { compileCore } from './core/index.mjs';
import { recordedCall } from './core/engine-core.mjs';
import { recordWithEngine } from './core/engine.mjs';
import { buildProject, findPython } from './core/project.mjs';

const RUNNERS = join(dirname(fileURLToPath(import.meta.url)), 'runners'), CALL = 'debugged call', OUTSIDE = { __proto__: null, httpCall: 'calls another service', readFile: 'reads a file', secret: 'reads a secret', dot: 'uses a library', openFile: 'opens a file', writeTo: 'writes a file', callEndpoint: 'calls another service' };
export const DEBUG_TARGETS = { python: 'Python', typescript: 'TypeScript' };
const no = (reason, more = {}) => ({ ok: false, reason, ...more });

/** The same TypeScript, line for line, where a return says what it gives and a failure says it passed: for the recorder. */
const handsOver = (code) => code
  .replace(/^(\s*F\.line = \d+; )return (.+);( {2}\/\/ thunder:\d+)$/gm, (_, at, v, mark) => `${at}{ const $gave = __thunderGave(F, ${v}); __thunderEnd(F); return $gave; }${mark}`)
  .replace(/^(\s+)return null;$/gm, '$1__thunderEnd(F); return null;')
  .replace(/^( *)\} catch \(e\) \{ throw T\.fail\(e\); \}/gm, '$1__thunderEnd(F); } catch (e) { throw T.fail(__thunderFailed(F, e)); }')
  .replace(/^(\s*\} catch \((\$failure\d+)\) \{)/gm, '$1 __thunderFailed(F, $2);')
  .replace(/^(\s*F\.line = \d+; T\.say\(.+\);)( {2}\/\/ thunder:\d+)$/gm, '$1 __thunderSaid(F);$2')
  .replace(/^import \* as T .*$/m, '$& declare const __thunderGave: any, __thunderEnd: any, __thunderSaid: any, __thunderFailed: any;');

/** What kind of step each Thunder line is, and the names that loops set: { kinds: Map(line → kind), loops: Set(name) }. */
function linesOf(entry) {
  const kinds = new Map(), loops = new Set(), block = (body) => { for (const s of body ?? []) { if (s.k === 'func') { block(s.body); continue; } if (!s.line) continue; if (!kinds.has(s.line)) kinds.set(s.line, s.k); for (const v of [...(s.vars ?? []), ...(s.v ? [s.v] : [])]) if (v?.text ?? v?.name) loops.add(v.text ?? v.name); for (const b of s.branches ?? []) block(b.body); if (s.stmt) block([s.stmt]); for (const k of ['body', 'otherwise', 'fail', 'handler']) if (Array.isArray(s[k])) block(s[k]); } };
  block(entry.program.body); return { kinds, loops };
}

/** Give each step its kind and what it changed (`changes`: before and after), from what each step of a call found there. */
function withChanges(steps, entry) {
  const { kinds, loops } = linesOf(entry), held = new Map(), last = new Map();
  const settle = (s, sets, seen) => { for (const [name, after] of Object.entries(sets)) { if (s && !loops.has(name) && seen.get(name) !== after) (s.changes ??= []).push({ name, ...(seen.has(name) ? { before: seen.get(name) } : {}), after }); seen.set(name, after); } };
  for (const s of steps) { const seen = held.get(s.call) ?? held.set(s.call, new Map()).get(s.call); settle(last.get(s.call), s.sets ?? {}, seen); last.set(s.call, s); if (kinds.has(s.line)) s.kind = kinds.get(s.line); }
  for (const s of steps) if (s.after) { settle(s, s.after, held.get(s.call)); delete s.after; }
  return steps;
}

/**
 * Only what someone wrote: without the steps of functions Thunder made for itself (their names start with "_") and the
 * names it made. What stopped is the line itself, not the choice or loop around it.
 */
function written(steps, source) {
  const hidden = [], out = [], plain = (t) => t.toLowerCase().replace(/[\s_]+/g, ' '), text = plain(source), known = new Map([['error', true]]), real = (n) => { if (!known.has(n)) known.set(n, text.includes(plain(n))); return known.get(n); };
  for (const s of steps) {
    if (s.next != null) delete s.failed;
    if (s.changes) { s.changes = s.changes.filter((c) => real(c.name)); if (!s.changes.length) delete s.changes; }
    if (s.sets) { s.sets = Object.fromEntries(Object.entries(s.sets).filter(([k]) => real(k))); if (!Object.keys(s.sets).length) delete s.sets; }
    while (hidden.length && hidden.at(-1) >= s.depth) hidden.pop(); if (s.fn?.startsWith('_')) { hidden.push(s.depth); continue; } out.push(hidden.length ? { ...s, depth: s.depth - hidden.length } : s); }
  return out;
}

/** A step written on one line ("Give $0 when total is $0") is one step: what happened inside it is its own. */
function oneLine(steps) {
  const out = [], last = new Map();
  for (const s of steps) {
    const w = last.get(s.call);
    if (w && w.kind === 'if' && w.line === s.line && w.next === s.line && !w.inside) { w.inside = true; for (const k of ['changes', 'gives', 'said', 'failed']) if (s[k] !== undefined) w[k] = s[k]; continue; }
    last.set(s.call, s); out.push(s);
  }
  return out.map(({ inside, ...s }, i) => ({ ...s, n: i + 1 }));
}

/**
 * Record `file` (a Thunder program). `call`: one call in Thunder words ('refund with $50 and 3'): only that is run.
 * `target`: null for the Thunder engine, or 'python' / 'typescript' for the compiled code. Gives { ok: true, trace } or
 * { ok: false, reason }. The whole program really runs (files, requests, saved data), once; a single call reaches nothing.
 */
export function recordProgram(file, { call = null, target = null, source = readFileSync(file, 'utf8'), cwd = process.cwd() } = {}) {
  if (target != null && !DEBUG_TARGETS[target]) return no(`Thunder can step through the Thunder engine, Python, and TypeScript, not ${target}.`);
  const text = call == null ? source : `${source.trimEnd()}\n\nTo ${CALL}:\n  Give ${call}\n`, name = basename(file), entry = compileCore(text, { file: name }), past = call == null ? Infinity : source.trimEnd().split('\n').length;
  const bad = entry.diagnostics.find((d) => d.severity === 'error');
  if (!entry.ok) return bad && bad.line > past ? no(`Thunder could not read the call "${call}": ${bad.message}`) : no(`${name}, line ${bad?.line ?? 1}: ${bad?.message ?? 'it does not compile.'}`);
  const tests = entry.program.body.every((b) => ['test', 'tests', 'func', 'record', 'keep'].includes(b.k));
  if (call == null && tests) return no(`${name} has rules and nothing that runs them. Say which call to step through, for example: --with "${example(entry) ?? 'refund with $50 and 3'}"`);
  if (call != null) { const out = outside(entry); if (out) return no(`One call on its own reaches nothing outside the program, and ${name} ${out.what} (line ${out.line}). Step through the whole program instead: leave out --with.`); }
  let r;
  if (!target) r = call == null ? recordWithEngine({ entry, cwd }) : recordedCall({ entry, fn: CALL.replace(' ', '_') });
  else {
    const dir = mkdtempSync(join(tmpdir(), 'thunder-debug-'));
    try {
      const at = join(dir, name), out = join(dir, 'out'), json = join(dir, 'steps.json'); writeFileSync(at, text);
      const b = buildProject({ root: null, single: at, target, out }); if (!b.ok) return no(b.results.flatMap((x) => x.diagnostics)[0]?.message ?? 'The program does not compile.');
      if (target === 'typescript') for (const f of readdirSync(out).filter((x) => x.endsWith('.ts') && x !== 'run_tests.ts')) { const p = join(out, f); writeFileSync(p, handsOver(readFileSync(p, 'utf8'))); }
      const py = target === 'python' ? findPython() : null; if (py?.error) return no(py.error);
      const [cmd, args] = py ? [py.cmd, ['-I', '-B', join(RUNNERS, 'thunder_steps.py')]] : [process.execPath, [...(process.features.typescript ? [] : ['--experimental-strip-types']), '--no-warnings', join(RUNNERS, 'thunder-steps.mjs')]];
      const run = spawnSync(cmd, [...args, out, b.entryModule ?? entry.module, json, ...(call == null ? [] : [CALL.replace(' ', '_')])], { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
      let got; try { got = JSON.parse(readFileSync(json, 'utf8')); } catch { return no(`The ${DEBUG_TARGETS[target]} could not be recorded: ${(run.error?.message ?? run.stderr ?? '').trim().split('\n').slice(-3).join(' ')}`); }
      r = { status: run.status, stdout: run.stdout, stderr: run.stderr, ...got, steps: withChanges(got.steps, entry) };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (r.refused) return no(r.stderr.trim());
  r.steps = oneLine(written(r.steps, text));
  if (call != null) {
    // The line that makes the call is Thunder's, not yours: it is left out, and everything is one call less deep.
    const top = r.steps.find((s) => s.line > past); r.steps = r.steps.filter((s) => s !== top).map((s, i) => ({ ...s, n: i + 1, depth: s.depth - (top?.depth ?? 0) }));
  }
  return { ok: true, trace: { schema: 'thunder-time-machine-v1', thunder: COMPILER_VERSION, engine: target ?? 'thunder', ...(r.version ? { version: r.version } : {}), program: name, path: resolve(cwd, file), ...(call == null ? {} : { call, gives: r.status ? null : r.gives }), status: r.status, stdout: r.stdout, stderr: r.stderr.replace(` (reached from line ${past + 3})`, ''), truncated: !!r.truncated, files: { [name]: source }, steps: r.steps } };
}

/**
 * The first thing the debugged call could do outside the program: { what, line }, or null. It looks at the functions the
 * call can reach (any function named in one that is reached), the kept values, and saved data.
 */
function outside(entry) {
  if (entry.info.stores?.length) return { what: 'keeps saved data', line: entry.info.stores[0].line };
  const funcs = new Map(entry.program.body.filter((b) => b.k === 'func').flatMap((f) => [[f.name, f], [f.text, f]])), reached = new Set(), todo = entry.program.body.filter((b) => b.k === 'keep' || b.text === CALL);
  let hit = null; const seen = new Set();
  const go = (x, line) => {
    if (typeof x === 'string') { const f = funcs.get(x); if (f && !reached.has(f)) { reached.add(f); todo.push(f); } return; }
    if (hit || !x || typeof x !== 'object' || seen.has(x)) return; seen.add(x);
    const at = x.line ?? line; if (OUTSIDE[x.k]) { hit = { what: OUTSIDE[x.k], line: at }; return; }
    for (const y of Object.values(x)) go(y, at);
  };
  while (todo.length && !hit) go(todo.pop(), null);
  return hit;
}
const SAMPLE = { __proto__: null, money: '$50', whole: '3', number: '2.5', text: '"a"', bool: 'yes' };
/** A call someone could try, for the message: the first rule with a value of each kind it takes. */
function example(entry) { const f = entry.program.body.find((b) => b.k === 'func' && b.text !== CALL), args = f?.params.map((p) => SAMPLE[p.type?.k === 'optional' ? p.type.of.k : p.type?.k]); return f && args.every(Boolean) ? `${f.text}${args.length ? ` with ${args.join(' and ')}` : ''}` : null; }
