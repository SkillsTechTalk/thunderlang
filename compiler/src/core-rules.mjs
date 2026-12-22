// The rules of a Thunder™ Core program and what each one uses: the shared base of core-changes.mjs (behaviour changes,
// affectedBy) and core-services.mjs (Thunder Trace). Only the checker is used here, never the engine, so reading the
// rules runs nothing. Browser-safe.
//
// A rule's name comes from what it is, never from its line: `function:decide refund`, `endpoint:POST /orders`,
// `keep:review limit`, `never:Product: Never allow a negative stock`, `record:Product`, `store:products`,
// `test:the refund rule`, `main:<file>`. What it uses (functions it calls, kept values, data types and their Never
// rules, stored lists, endpoints a test calls, "http" for a call to another service) is read from the checked program.

import { compileFiles } from './core/files.mjs';
import { compileCore } from './core/index.mjs';
import { isCoreProgram } from './core/kind.mjs';

export { isCoreProgram };
const isTestPath = (p) => /(^|\/)tests\//.test(p);
const projectRoot = (p, dir) => { const m = new RegExp(`(^|/)${dir}/`).exec(p); return m ? p.slice(0, m.index + m[1].length) : null; };
const moduleName = (p) => p.replace(/^.*\//, '').replace(/\.thunder$/i, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_') || 'program';

// ── 1. A side: its files compiled, and its rules with what each uses ────────────────────────────────────────────

export function coreSide(files) {
  const core = (files ?? []).filter((f) => f && isCoreProgram(f.path, f.source));
  const results = [];
  const srcs = core.filter((f) => !isTestPath(f.path));
  results.push(...compileFiles(srcs.map((f) => ({ path: f.path, source: f.source, kind: 'src', module: moduleName(f.path) })), (f) => ({ file: f.path })));
  for (const f of core.filter((x) => isTestPath(x.path))) {
    // A test sees the src/ files of its own project (the folder above tests/), as in thunder test.
    const root = projectRoot(f.path, 'tests') ?? '';
    const seen = results.filter((r) => r.kind === 'src' && r.ok && r.path.startsWith(root));
    results.push(Object.assign(compileCore(f.source, { file: f.path, imported: seen, srcModules: seen.map((r) => moduleName(r.path)) }), { path: f.path, source: f.source, kind: 'test' }));
  }
  const units = new Map();
  const records = new Map(); // a data type's name (lowercase) -> its unit id
  const named = new Map(); // "function:compute fee" (the checker's name) -> [{ id, file }], each place that defines it
  for (const r of results) for (const u of unitsOf(r)) {
    let id = u.id;
    if (units.has(id)) id = `${u.id} (${r.path})`; // the same name in two files: told apart by the file
    units.set(id, { ...u, id });
    if (u.kind === 'record' && !records.has(u.node.name)) records.set(u.node.name, id);
    const name = u.kind === 'never' ? `never:${u.record.name}: ${u.node.text}` : u.node?.name ? `${u.kind}:${u.node.name}` : null;
    if (name) (named.get(name) ?? named.set(name, []).get(name)).push({ id, file: r.path });
  }
  for (const u of units.values()) u.uses = usesOf(u, units, named);
  // Who uses each rule, for impact.
  const usedBy = new Map();
  for (const u of units.values()) for (const d of u.uses) { if (!usedBy.has(d)) usedBy.set(d, new Set()); usedBy.get(d).add(u.id); }
  return { files: core, results, units, usedBy, records, named, engine: null };
}

export const KIND_WORD = { __proto__: null, function: 'function', endpoint: 'endpoint', keep: 'kept value', record: 'data type', never: 'rule', store: 'stored list', test: 'test', main: 'main program' };

/** The rules of one compiled file: each top-level block, with its own lines (comments and blank lines left out). */
export function unitsOf(r) {
  const body = r.program?.body ?? [];
  if (!body.length) return [];
  const lines = r.source.split(/\r?\n/);
  const starts = body.map((s) => s.line).filter((n) => n != null);
  const endOf = (s) => { const next = starts.filter((n) => n > s.line); return next.length ? Math.min(...next) - 1 : lines.length; };
  const clean = (from, to, skip = new Set()) => {
    const out = [];
    for (let n = from; n <= to; n++) { if (skip.has(n)) continue; const t = (lines[n - 1] ?? '').replace(/\s+$/, ''); if (t.trim() && !t.trim().startsWith('#')) out.push(t); }
    return out;
  };
  const out = [];
  const main = [];
  for (const s of body) {
    const base = { file: r.path, line: s.line, end: endOf(s), node: s, result: r };
    if (s.k === 'func' && s.endpoint) out.push({ ...base, id: `endpoint:${s.endpoint.method} ${s.endpoint.path}`, kind: 'endpoint', subject: `${s.endpoint.method} ${s.endpoint.path}`, text: clean(s.line, endOf(s)) });
    else if (s.k === 'func') out.push({ ...base, id: `function:${s.text}`, kind: 'function', subject: s.text, text: clean(s.line, endOf(s)) });
    else if (s.k === 'keep') out.push({ ...base, id: `keep:${s.text}`, kind: 'keep', subject: s.text, text: clean(s.line, endOf(s)) });
    else if (s.k === 'store') out.push({ ...base, id: `store:${s.text}`, kind: 'store', subject: `stored list ${s.text}`, text: clean(s.line, endOf(s)) });
    else if (s.k === 'test') out.push({ ...base, id: `test:${s.title}`, kind: 'test', subject: `test "${s.title}"`, text: clean(s.line, endOf(s)) });
    else if (s.k === 'record') {
      const nevers = (s.rules ?? []).filter((x) => x.k === 'never');
      out.push({ ...base, id: `record:${s.text}`, kind: 'record', subject: s.text, text: clean(s.line, endOf(s), new Set(nevers.map((x) => x.line))) });
      for (const n of nevers) out.push({ ...base, line: n.line, end: n.line, node: n, record: s, id: `never:${s.text}: ${n.text}`, kind: 'never', subject: `${s.text}: ${n.text}`, text: [n.text] });
    } else main.push(s);
  }
  if (main.length) {
    const text = main.flatMap((s) => clean(s.line, endOf(s)));
    out.push({ file: r.path, line: main[0].line, node: { k: 'main', body: main }, result: r, id: `main:${r.path}`, kind: 'main', subject: `the main program of ${r.path}`, text });
  }
  return out;
}

export const SKIP_KEYS = new Set(['type', 'ref', 'rulesToCheck', 'records', 'fieldMap', 'record', 'mod', 'f']);

/** What a rule uses, as rule ids: functions it calls, kept values, stored lists, data types and their rules. */
export function usesOf(u, units, named) {
  const uses = new Set();
  // By the checker's name ("compute fee" for Compute Fee or the compute fee); the file's own comes first.
  const add = (kind, name) => {
    const at = named.get(`${kind}:${name}`);
    if (!at) return null;
    const id = (at.find((x) => x.file === u.file) ?? at[0]).id;
    uses.add(id);
    return id;
  };
  const addRecord = (name) => {
    const rec = units.get(add('record', name));
    if (!rec) return;
    for (const n of rec.node.rules ?? []) if (n.k === 'never') {
      const at = named.get(`never:${rec.node.name}: ${n.text}`);
      if (at) uses.add((at.find((x) => x.file === rec.file) ?? at[0]).id);
    }
  };
  const recordType = (t) => { while (t && (t.k === 'optional' || t.k === 'list')) t = t.of; return t?.k === 'record' ? t.name : null; };
  const seen = new Set();
  const walk = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { for (const y of x) walk(y); return; }
    const ref = x.ref;
    if (ref?.kind === 'const') add('keep', ref.name ?? x.name);
    else if (ref?.kind === 'func') add('function', ref.name);
    else if (ref?.kind === 'store') add('store', ref.name ?? x.name);
    if (x.k === 'call' && x.method) { const e = endpointFor(units, x.method, x.path); if (e) uses.add(e); } // a test's "calling POST /orders/1"
    else if (x.k === 'call' && x.name) add('function', x.name);
    else if (x.k === 'new' && x.record) addRecord(x.record);
    else if (x.k === 'httpCall') uses.add('http');
    else if (x.k === 'callEndpoint') { const e = endpointFor(units, x.method, x.path); if (e) uses.add(e); }
    else if (x.k === 'field' && x.obj?.type) { const r = recordType(x.obj.type); if (r) addRecord(r); }
    if (Array.isArray(x.params)) for (const p of x.params) { const r = recordType(p.type); if (r) addRecord(r); }
    for (const [k, v] of Object.entries(x)) if (!SKIP_KEYS.has(k)) walk(v);
  };
  walk(u.kind === 'never' ? u.node.cond : u.node);
  uses.delete(u.id);
  // Only rules this side has (and "http", a call to another service), so a built-in name is not a dependency.
  return new Set([...uses].filter((d) => d === 'http' || units.has(d)));
}

/**
 * The endpoint answering METHOD /path (a test's "calling POST /orders/1/refunds" -> POST /orders/{number}/refunds):
 * literal parts win over {parts}, then the first one written, as the servers choose.
 */
export function endpointFor(units, method, path) {
  const got = String(path).split('/').filter(Boolean);
  let best = null, rank = null;
  for (const u of units.values()) {
    if (u.kind !== 'endpoint' || u.node.endpoint.method !== method) continue;
    const parts = u.node.endpoint.path.split('/').filter(Boolean);
    if (parts.length === got.length && parts.every((p, i) => /^\{.*\}$/.test(p) || p === got[i])) {
      const r = parts.map((p) => (/^\{.*\}$/.test(p) ? 1 : 0)).join('');
      if (rank === null || r < rank) { best = u.id; rank = r; }
    }
  }
  return best;
}

/** Everything a rule uses, all the way down. */
export function reach(s, id) {
  const out = new Set();
  const todo = [id];
  while (todo.length) { const x = todo.pop(); for (const d of s.units.get(x)?.uses ?? []) if (!out.has(d)) { out.add(d); todo.push(d); } }
  return out;
}

/** Everything that uses one of `ids`, all the way up, each with the chain that reaches it: Map(id -> [via ids]). */
export function dependents(s, ids) {
  const via = new Map();
  const todo = [...ids].map((id) => [id, [id]]);
  while (todo.length) {
    const [x, chain] = todo.shift();
    for (const u of s.usedBy.get(x) ?? []) if (!via.has(u) && !ids.has(u)) { via.set(u, chain); todo.push([u, [...chain, u]]); }
  }
  return via;
}
