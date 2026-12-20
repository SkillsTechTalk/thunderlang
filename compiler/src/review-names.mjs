// What a name in one file stands for in another: fixed values (LIMIT = 100) and functions, followed through imports.
// thunder review uses it to see that a change in one file changes an answer in another, and that a call names an
// input that is gone.
//
// Honest by design: nothing is run and nothing is guessed. A name is followed only when every step is a plain
// assignment or an import of a file that was given; otherwise the answer is a reason ("it is set more than once").
// Pure and browser-safe.
import { codeTokens } from './code-tokens.mjs';
import { readableLanguage } from './read-repo.mjs';
import { plainFromReading } from './plain-contract.mjs';

const JS = new Set(['typescript', 'javascript']);
const FOLLOWED = new Set(['python', 'typescript', 'javascript']);
const MAX_STEPS = 12;
const BREAKS = new Set(['nl', 'indent', 'dedent']);
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '//=', '%=', '**=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '&&=', '||=', '??=', ':=', '++', '--']);

const closeOf = (ts, open) => { let d = 0; for (let i = open; i < ts.length; i++) { if (ts[i].k !== 'op') continue; if ('([{'.includes(ts[i].t)) d++; else if (')]}'.includes(ts[i].t) && --d === 0) return i; } return -1; };
/** The parts between commas at the top of a token list. */
function parts(ts) {
  const out = [[]]; let d = 0;
  for (const t of ts) { if (t.k === 'op' && '([{'.includes(t.t)) d++; if (t.k === 'op' && ')]}'.includes(t.t)) d--; if (t.t === ',' && !d) { out.push([]); continue; } if (!BREAKS.has(t.k)) out.at(-1).push(t); }
  return out.filter((x) => x.length);
}
const textOf = (t) => (/^(["'])(?:(?!\1)[^\\\n])*\1$/.test(t) ? t.slice(1, -1) : null);

/** What one file names at its top: fixed values, what it imports, and (TypeScript) what it exports. */
function fileNames(path, source, language) {
  const ts = codeTokens(source, language, { places: true });
  const starts = [0]; for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1);
  const lineOf = (t) => { let lo = 0, hi = starts.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (starts[m] <= t.at) lo = m; else hi = m; } return lo + 1; };
  const out = { path, language, ts, lineOf, values: new Map(), imports: new Map(), stars: [], exports: new Map(), exportStars: [], set: new Map(), functions: new Set() };
  const sets = (name) => out.set.set(name, (out.set.get(name) ?? 0) + 1);
  if (language === 'python') {
    // Where each token sits: at the file's own level, or inside a def or class (by the line that opened the block).
    const blocks = []; let first = null, d = 0; const globals = new Set();
    let statement = [];
    const done = () => { if (statement.length && !blocks.length) pythonStatement(out, statement, lineOf); statement = []; };
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (t.k === 'indent') { blocks.push(first); first = null; continue; }
      if (t.k === 'dedent') { blocks.pop(); first = null; continue; }
      if (t.k === 'nl') { done(); const next = ts[i + 1]; if (next?.k !== 'indent') first = null; continue; }
      if (!first) first = t.t === 'async' ? ts[i + 1]?.t : t.t;
      statement.push(t);
      if (t.k === 'op') { if ('([{'.includes(t.t)) d++; else if (')]}'.includes(t.t)) d--; }
      const inside = blocks.some((b) => b === 'def' || b === 'class');
      if (t.t === 'global') for (let j = i + 1; ts[j] && !BREAKS.has(ts[j].k); j++) if (ts[j].k === 'id') { globals.add(ts[j].t); sets(ts[j].t); sets(ts[j].t); }
      if (t.k === 'id' && !d && !inside && ts[i - 1]?.t !== '.' && (ASSIGN.has(ts[i + 1]?.t) || (blocks.length || first !== t.t) && ts[i + 1]?.t === ':' && ts.slice(i, i + 12).some((x) => x.t === '=') && first === t.t)) sets(t.t);
      else if (t.k === 'id' && !d && !inside && first === t.t && ts[i + 1]?.t === ':' && ts[i - 1]?.k !== 'id') { let j = i + 1; while (ts[j] && !BREAKS.has(ts[j].k) && ts[j].t !== '=') j++; if (ts[j]?.t === '=') sets(t.t); }
      if (t.k === 'id' && !inside && ['for', 'as', 'del'].includes(ts[i - 1]?.t) && !['from', 'import'].includes(first)) { sets(t.t); sets(t.t); }
      if (t.t === 'def' && !inside && !blocks.length) out.functions.add(ts[i + 1]?.t);
    }
    done();
  } else if (JS.has(language)) {
    let d = 0, statement = [];
    const done = () => { if (statement.length) scriptStatement(out, statement, lineOf); statement = []; };
    ts.forEach((t, i) => {
      if (t.k === 'op' && '([{'.includes(t.t)) d++;
      if (t.k === 'op' && ')]}'.includes(t.t)) d--;
      // A statement ends at `;` or a line break, unless the line plainly goes on.
      if (!d && (t.t === ';' && t.k === 'op' || t.k === 'nl' && !(['=', ',', 'from'].includes(ts[i - 1]?.t) || ['=', 'from', '*', '+'].includes(ts[i + 1]?.t)))) { done(); return; }
      if (!BREAKS.has(t.k)) statement.push(t);
      if (t.k === 'id' && ts[i - 1]?.t !== '.' && (ASSIGN.has(ts[i + 1]?.t) && !['const', 'let', 'var'].includes(ts[i - 1]?.t) && ts[i - 1]?.t !== ',' && ts[i - 1]?.t !== '{' && ts[i - 1]?.t !== '(' || ['++', '--'].includes(ts[i - 1]?.t))) sets(t.t);
    });
    done();
  }
  return out;
}

function pythonStatement(out, st, lineOf) {
  const [a, b] = st;
  if (a.t === 'from') {
    const at = st.findIndex((t) => t.t === 'import'); if (at < 0) return;
    const module = st.slice(1, at).map((t) => t.t).join('');
    for (const p of parts(st.slice(at + 1).filter((t) => t.t !== '(' && t.t !== ')'))) {
      if (p[0].t === '*') out.stars.push(module);
      else out.imports.set(p[2]?.t ?? p[0].t, { module, name: p[0].t, line: lineOf(a) });
    }
    return;
  }
  if (a.t === 'import') {
    for (const p of parts(st.slice(1))) {
      const as = p.findIndex((t) => t.t === 'as'), module = (as < 0 ? p : p.slice(0, as)).map((t) => t.t).join('');
      out.imports.set(as < 0 ? module : p[as + 1].t, { module, name: null, line: lineOf(a) });
    }
    return;
  }
  if (a.k !== 'id') return;
  if (b?.t === '=') { if (!st.slice(2).some((t) => t.t === '=')) out.values.set(a.t, { line: lineOf(a), value: st.slice(2) }); }
  else if (b?.t === ':') { const eq = st.findIndex((t) => t.t === '='); if (eq > 0) out.values.set(a.t, { line: lineOf(a), value: st.slice(eq + 1) }); }
}

function scriptStatement(out, st, lineOf) {
  let s = st; const exported = s[0].t === 'export';
  if (exported) s = s.slice(1);
  if (!s.length) return;
  const from = s.findLastIndex((t) => t.t === 'from'), module = from >= 0 ? textOf(s[from + 1]?.t ?? '') : null;
  const names = (ts) => parts(ts).map((p) => p.filter((t) => t.t !== 'type')).filter((p) => p.length).map((p) => [p[0].t, p[2]?.t ?? p[0].t]);
  if (exported && (s[0].t === '*' || s[0].t === '{' || (s[0].t === 'type' && s[1]?.t === '{'))) {
    if (s[0].t === '*') { if (s[1]?.t === 'as') out.imports.set(s[2].t, { module, name: null, line: lineOf(st[0]) }); else if (module != null) out.exportStars.push(module); return; }
    const open = s.findIndex((t) => t.t === '{');
    for (const [name, as] of names(s.slice(open + 1, closeOf(s, open)))) out.exports.set(as, module != null ? { module, name } : { local: name });
    return;
  }
  if (s[0].t === 'import' && !exported) {
    if (module == null) return;
    const head = s.slice(1, from).filter((t, i) => !(i === 0 && t.t === 'type')), open = head.findIndex((t) => t.t === '{'), star = head.findIndex((t) => t.t === '*');
    if (head[0]?.k === 'id') out.imports.set(head[0].t, { module, name: 'default', line: lineOf(st[0]) });
    if (star >= 0) out.imports.set(head[star + 2]?.t, { module, name: null, line: lineOf(st[0]) });
    if (open >= 0) for (const [name, as] of names(head.slice(open + 1, closeOf(head, open)))) out.imports.set(as, { module, name, line: lineOf(st[0]) });
    return;
  }
  if (s[0].t === 'default') { if (s[1]?.k === 'id' && s.length === 2) out.exports.set('default', { local: s[1].t }); return; }
  if (s[0].t === 'async' || s[0].t === 'function') { const f = s[s[0].t === 'async' ? 2 : 1]; if (f?.k === 'id') { out.functions.add(f.t); if (exported) out.exports.set(f.t, { local: f.t }); } return; }
  if (!['const', 'let', 'var'].includes(s[0].t)) return;
  for (const p of parts(s.slice(1))) {
    const eq = p.findIndex((t) => t.t === '=');
    if (p[0].k !== 'id') continue;
    if (exported) out.exports.set(p[0].t, { local: p[0].t });
    if (eq < 0) { out.set.set(p[0].t, 9); continue; }
    let v = p.slice(eq + 1);
    if (v.at(-1)?.t === 'const' && v.at(-2)?.t === 'as') v = v.slice(0, -2);
    out.values.set(p[0].t, { line: lineOf(p[0]), value: v });
    // `const { max } = require('./limits')`-style imports are not followed: the name then has no value here.
  }
}

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const joinPath = (dir, rel) => { const out = dir ? dir.split('/') : []; for (const x of rel.split('/')) { if (x === '' || x === '.') continue; if (x === '..') { if (!out.length) return null; out.pop(); } else out.push(x); } return out.join('/'); };

/** The files an import could mean, best first. */
export function importPaths(from, module, language) {
  if (language === 'python') {
    const dots = /^\.*/.exec(module)[0].length, rest = module.slice(dots).split('.').filter(Boolean).join('/');
    let dir = dirOf(from);
    for (let i = 1; i < dots; i++) dir = dirOf(dir);
    const under = (d) => { const base = [d, rest].filter(Boolean).join('/'); return base ? [`${base}.py`, `${base}/__init__.py`] : ['__init__.py']; };
    if (dots) return under(dir);
    // A plain import is found from a folder on Python's path: beside the file, or any folder above it.
    const out = [];
    for (let d = dirOf(from); ; d = dirOf(d)) { out.push(...under(d)); if (!d) break; }
    return [...out, ...under('src')];
  }
  if (!module.startsWith('.')) return [];
  const base = joinPath(dirOf(from), module); if (base == null) return [];
  const bare = base.replace(/\.(m|c)?jsx?$/, '');
  return [...new Set([...(/\.(ts|tsx|mts|cts)$/.test(base) ? [base] : []), ...['.ts', '.tsx', '.mts', '.cts'].map((e) => bare + e), ...(bare !== base ? [base] : ['.js', '.jsx', '.mjs', '.cjs'].map((e) => bare + e)), ...['ts', 'tsx', 'js', 'mjs'].map((e) => `${base}/index.${e}`)])];
}

/** One side's names, read as they are asked for. `files`: [{ path, source }]. */
export function nameIndex(files) {
  const sources = new Map(files.filter((f) => f && f.source != null).map((f) => [f.path, String(f.source)]));
  const read = new Map(), missing = new Set();
  const names = (path) => {
    if (!read.has(path)) {
      const language = sources.has(path) ? readableLanguage(path) : null;
      let r = null;
      if (FOLLOWED.has(language)) { try { r = fileNames(path, sources.get(path), language); } catch { r = null; } }
      read.set(path, r);
    }
    return read.get(path);
  };
  /** The given file an import means, or null (and remembers what it looked for). */
  const fileOf = (from, module, language) => {
    const all = importPaths(from, module, language), hit = all.find((p) => sources.has(p));
    if (!hit) for (const p of all) missing.add(p);
    return hit ?? null;
  };

  /** Where a name in a file really comes from: { path, name }, { stop }, or null when the file does not name it. */
  function origin(path, name, seen = new Set(), exported = false) {
    const key = `${path}\u0000${name}`;
    if (seen.has(key)) return { stop: `${name} comes back to itself through imports` };
    if (seen.size >= MAX_STEPS) return { stop: `${name} passes through more than ${MAX_STEPS} files` };
    seen.add(key);
    const f = names(path); if (!f) return { stop: `${path} could not be read for names` };
    const follow = (module, as) => {
      const to = fileOf(path, module, f.language);
      if (!to) return { stop: `${module} was not among the files read` };
      return origin(to, as, seen, true);
    };
    if (exported && JS.has(f.language)) {
      const e = f.exports.get(name);
      if (e?.module) return follow(e.module, e.name);
      if (e?.local) name = e.local;
      else {
        const found = f.exportStars.map((m) => [m, follow(m, name)]).filter(([, r]) => r);
        const real = found.filter(([, r]) => !r.stop);
        if (real.length === 1) return real[0][1];
        return real.length ? { stop: `${name} is exported by more than one file` } : found[0]?.[1] ?? null;
      }
    }
    if (f.values.has(name) || f.functions.has(name) || f.set.has(name)) return { path, name };
    const i = f.imports.get(name);
    if (i) return i.name == null ? { path: fileOf(path, i.module, f.language), name: null, module: i.module } : follow(i.module, i.name);
    if (f.stars.length) {
      const found = f.stars.map((m) => follow(m, name)).filter(Boolean), real = found.filter((r) => !r.stop);
      if (real.length === 1 && found.length === 1) return real[0];
      if (found.length) return { stop: `${name} may come from "import *"` };
    }
    return null;
  }

  /** A name's fixed value: { value, file, line }, { stop: reason, file?, line? }, or null when it is not a top-level name. */
  function valueOf(path, dotted, seen = new Set()) {
    let at; const dot = dotted.lastIndexOf('.');
    if (dot > 0) {
      const f = names(path), space = f?.imports.get(dotted.slice(0, dot));
      if (!space) return null;
      let file = null;
      if (space.name == null) file = fileOf(path, space.module, f.language);
      else file = f.language === 'python' ? fileOf(path, `${space.module.replace(/\.$/, '.')}${/\.$/.test(space.module) ? '' : '.'}${space.name}`, f.language) : null; // (from package import module)
      if (!file) return space.name == null ? { stop: `${space.module} was not among the files read` } : null;
      at = origin(file, dotted.slice(dot + 1), new Set(), true);
    } else at = origin(path, dotted);
    if (!at) return null;
    if (at.stop) return at;
    if (at.name == null) return null;
    const key = `${at.path}\u0000${at.name}`;
    if (seen.has(key)) return { stop: `${at.name} is worked out from itself` };
    if (seen.size >= MAX_STEPS) return { stop: `${dotted} passes through more than ${MAX_STEPS} names` };
    const f = names(at.path), v = f.values.get(at.name);
    if (!v) return f.functions.has(at.name) ? null : { stop: `${at.name} is set in a way Thunder does not follow`, file: at.path };
    const where = { name: at.name, file: at.path, line: v.line, raw: v.value.map((t) => t.t).join(' ') }; // (raw: so a change is seen even when the value cannot be followed)
    if ((f.set.get(at.name) ?? 0) > (f.language === 'python' ? 1 : 0)) return { stop: `${at.name} is set more than once`, ...where };
    const outside = changedFromOutside(at.name, at.path);
    if (outside) return { stop: `${at.name} is also set from ${outside}`, ...where };
    const r = worked(v.value, (n) => valueOf(at.path, n, new Set([...seen, key])));
    return r.stop ? { stop: r.stop, ...where, raw: `${where.raw} ${r.raw ?? ''}` } : { value: r.value, ...where };
  }

  /** `limits.LIMIT = 5` in another file changes it while the program runs. */
  let patched = null;
  function changedFromOutside(name, file) {
    if (!patched) {
      patched = new Map();
      for (const [p, src] of sources) {
        if (!FOLLOWED.has(readableLanguage(p))) continue;
        for (const m of src.matchAll(/(?:^|[^\w.])([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s*(?:[-+*/%&|^]|\*\*|\/\/)?=(?![=>])/gm)) { if (!patched.has(m[2])) patched.set(m[2], []); patched.get(m[2]).push([p, m[1]]); }
      }
    }
    for (const [p, space] of patched.get(name) ?? []) {
      const f = names(p), i = f?.imports.get(space);
      if (i && i.name == null && fileOf(p, i.module, f.language) === file) return p;
      if (i && i.name != null && f.language === 'python' && fileOf(p, `${i.module}${/\.$/.test(i.module) ? '' : '.'}${i.name}`, 'python') === file) return p;
    }
    return null;
  }
  return { sources, names, origin, valueOf, fileOf, missing };
}

/** A fixed value from its tokens: a number, a text, yes/no, another name, or whole numbers added and multiplied. */
function worked(ts, look) {
  const fail = { stop: null };
  let i = 0;
  const number = (t) => { const n = t.replace(/(?<=\d)_(?=\d)/g, ''); return /^\d+(\.\d+)?$/.test(n) && n.replace('.', '').replace(/^0+/, '').length <= 15 ? Number(n) : null; };
  const name = () => { let n = ts[i++].t; while (ts[i]?.t === '.' && ts[i + 1]?.k === 'id') { n += `.${ts[i + 1].t}`; i += 2; } return n; };
  const atom = () => {
    const t = ts[i]; if (!t) throw fail;
    if (t.t === '(') { i++; const v = sum(); if (ts[i++]?.t !== ')') throw fail; return v; }
    if (t.t === '-') { i++; const v = atom(); if (typeof v !== 'number') throw fail; return -v; }
    if (t.k === 'num') { i++; const v = number(t.t); if (v == null) throw fail; return v; }
    if (t.k === 'str') { i++; const v = textOf(t.t); if (v == null) throw fail; return v; }
    if (/^(True|true)$/.test(t.t)) { i++; return true; }
    if (/^(False|false)$/.test(t.t)) { i++; return false; }
    if (t.k !== 'id') throw fail;
    const n = name(), v = look(n);
    if (!v) throw fail;
    if (v.stop) throw { stop: v.stop, raw: v.raw };
    return v.value;
  };
  const whole = (a, b, f) => { if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(f)) throw fail; return f; };
  const product = () => { let a = atom(); while (ts[i]?.t === '*') { i++; const b = atom(); a = whole(a, b, a * b); } return a; };
  const sum = () => { let a = product(); while (ts[i]?.t === '+' || ts[i]?.t === '-') { const op = ts[i++].t, b = product(); a = whole(a, b, op === '+' ? a + b : a - b); } return a; };
  const runs = ts.some((t) => /^(environ|env|getenv|process|input|open|require)$/.test(t.t));
  try { const value = sum(); if (i < ts.length) throw fail; return { value }; } catch (e) { if (e instanceof Error) throw e; return { raw: e.raw, stop: e.stop ?? (runs ? 'its value is read when the program runs' : 'it is not one fixed value') }; }
}

// ── Names inside a function ──────────────────────────────────────────────────────────────────────────────────

/** Names a function declares itself (its inputs, and what it sets), which hide a name of the file. */
export function ownNames(tokens, language) {
  const ts = tokens, own = new Set(), global = new Set();
  const open = ts.findIndex((t) => t.t === '('), end = open < 0 ? -1 : closeOf(ts, open);
  if (language === 'python') {
    for (const p of pythonInputs(ts)) own.add(p.name);
    let d = 0;
    ts.forEach((t, i) => {
      if (t.t === 'global' || t.t === 'nonlocal') for (let j = i + 1; ts[j]?.k === 'id' || ts[j]?.t === ','; j++) global.add(ts[j].t);
      if (i <= end) return;
      if (t.k === 'op' && '([{'.includes(t.t)) d++; if (t.k === 'op' && ')]}'.includes(t.t)) d--;
      if (t.k !== 'id' || ts[i - 1]?.t === '.') return;
      const next = ts[i + 1]?.t, prev = ts[i - 1]?.t;
      if ((!d && ASSIGN.has(next)) || next === ':=' || ['for', 'as', 'import', 'def', 'class', 'lambda', 'del'].includes(prev)) own.add(t.t);
      if (!d && (next === ',' || prev === ',' || next === ':') ) { let j = i; while (ts[j] && !BREAKS.has(ts[j].k)) { if (ts[j].t === '=') { own.add(t.t); break; } if (ts[j].t === 'return' || ts[j].t === '(') break; j++; } }
      if (prev === ',' && ts.slice(Math.max(0, i - 8), i).some((x) => x.t === 'for')) own.add(t.t);
    });
    for (const g of global) own.delete(g);
    return own;
  }
  const inputs = (a, b) => { for (const p of parts(ts.slice(a + 1, b))) for (const t of p) { if (t.t === '=' || t.t === ':' && p[0].t !== '{') break; if (t.k === 'id') own.add(t.t); } };
  if (open >= 0 && end > 0) inputs(open, end);
  ts.forEach((t, i) => {
    if (t.t === '=>' && ts[i - 1]?.k === 'id') own.add(ts[i - 1].t);
    if (t.t === '(') { const c = closeOf(ts, i); if (c > 0 && (ts[c + 1]?.t === '=>' || ts[i - 1]?.t === 'catch' || ts[i - 1]?.t === 'function' || ts[i - 2]?.t === 'function')) inputs(i, c); }
    if (['const', 'let', 'var', 'function', 'class'].includes(t.t)) {
      const n = ts[i + 1]; if (n?.k === 'id') own.add(n.t);
      else if (n && '{['.includes(n.t)) for (const x of ts.slice(i + 1, closeOf(ts, i + 1))) if (x.k === 'id') own.add(x.t);
    }
  });
  return own;
}

/** Each name of its file that a function uses, with its fixed value: Map(name → { value … } or { stop … }). */
export function usedValues(index, path, tokens, language, hidden = new Set()) {
  const out = new Map();
  if (!FOLLOWED.has(language)) return out;
  const own = ownNames(tokens, language);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.k !== 'id' || ['.', '?.'].includes(tokens[i - 1]?.t)) continue;
    let name = t.t, j = i;
    if (own.has(name) || hidden.has(name)) continue;
    while (tokens[j + 1]?.t === '.' && tokens[j + 2]?.k === 'id') { name += `.${tokens[j + 2].t}`; j += 2; }
    if (tokens[j + 1]?.t === '=' && ['(', ','].includes(tokens[i - 1]?.t)) continue; // (an input named in a call)
    if (out.has(name) || tokens[j + 1]?.t === '(') continue;
    const v = index.valueOf(path, name);
    if (v) out.set(name, v);
  }
  return out;
}

const NAMES = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g;
/** A rule with the fixed values of its names put in (amount <= LIMIT becomes amount <= 100), as a card, or null. */
export function ruleWithValues(item, values, tokens) {
  if (!item || item.kind !== 'decision' || !item.rules?.length) return null;
  const known = new Map([...values].filter(([, v]) => !v.stop));
  if (!known.size) return null;
  let used = false;
  const put = (text) => String(text).replace(NAMES, (n) => { const v = known.get(n); if (!v) return n; used = true; return typeof v.value === 'string' ? JSON.stringify(v.value) : String(v.value); });
  // An answer is given without quotes, so a name is an answer's value only when the code has no such text.
  const answer = (r) => { const v = known.get(String(r)); if (!v || tokens.some((t) => t.k === 'str' && t.t.slice(1, -1) === r)) return r; used = true; return String(v.value); };
  const rules = [];
  for (const r of item.rules) {
    let when = put(r.when ?? '');
    const any = / or /.test(when), all = / and /.test(when);
    if (/\b(?:true|false)\b/.test(when)) {
      if (any && all) return null;
      const terms = when.split(any ? ' or ' : ' and ').map((t) => t.trim()), yes = (t) => t === 'true' || /^(?:not |!)false$/.test(t), no = (t) => t === 'false' || /^(?:not |!)true$/.test(t);
      if (any ? terms.some(yes) : terms.every(yes)) return rules.length ? plain({ ...item, rules, otherwise: { ...item.otherwise, result: answer(r.result) } }) : null;
      if (any ? terms.every(no) : terms.some(no)) continue;
      when = terms.filter((t) => !yes(t) && !no(t)).join(any ? ' or ' : ' and ');
    }
    rules.push({ ...r, when, result: answer(r.result) });
  }
  if (!rules.length) return null;
  const rule = plain({ ...item, rules, otherwise: item.otherwise ? { ...item.otherwise, result: answer(item.otherwise.result) } : item.otherwise });
  return used ? rule : null;
}
const plain = (item) => { try { return plainFromReading(item); } catch { return null; } };

// ── Inputs that callers name ─────────────────────────────────────────────────────────────────────────────────

/** A Python function's inputs, in order: { name, how: 'place' | 'either' | 'name' | 'rest' | 'names', start }. */
export function pythonInputs(tokens) {
  const def = tokens.findIndex((t) => t.t === 'def'), open = tokens.findIndex((t, i) => i > def && t.t === '(');
  if (def < 0 || open < 0) return [];
  const list = parts(tokens.slice(open + 1, closeOf(tokens, open))), out = [];
  let byName = false;
  for (const p of list) {
    if (p[0].t === '/') { for (const x of out) x.how = 'place'; continue; }
    if (p[0].t === '*' && p.length === 1) { byName = true; continue; }
    if (p[0].t === '*') { out.push({ name: p[1]?.t, how: 'rest' }); byName = true; continue; }
    if (p[0].t === '**') { out.push({ name: p[1]?.t, how: 'names' }); continue; }
    out.push({ name: p[0].t, how: byName ? 'name' : 'either', ...(p.some((t) => t.t === '=') ? { start: true } : {}) });
  }
  return out;
}

// Other languages where a call can name an input, and the sign between the name and the value.
const NAMED = { __proto__: null, python: '=', kotlin: '=', scala: '=', r: '=', csharp: ':', php: ':', swift: ':', ruby: ':' };
export const callsCanName = (language) => language in NAMED;

/** The inputs callers can name: what old code accepted by name that the new code does not, and what took their place. */
export function lostInputs(o, n, language, { method = false, renames = [] } = {}) {
  if (!callsCanName(language)) return { lost: [], moved: [] };
  if (language !== 'python') {
    const open = o.findIndex((t) => t.t === '('), end = open < 0 ? -1 : closeOf(o, open);
    const lost = renames.filter(([a]) => o.slice(open + 1, end).some((t, i, h) => {
      const prev = h[i - 1]?.t, next = h[i + 1]?.t;
      if (t.t !== a || t.k !== 'id') return false;
      if (language === 'swift') return next === ':' && (i === 0 || prev === ','); // (an outer name, or _, comes first)
      if (language === 'ruby') return next === ':';
      if (language === 'csharp') return next === ',' || next === undefined || next === '=';
      if (language === 'php') return true;
      return next === ':' || language === 'r';
    })).map(([name, now]) => ({ name: name.replace(/^\$/, ''), now: now.replace(/^\$/, '') }));
    return { lost, moved: [], any: false };
  }
  const drop = (ps) => (method && /^(self|cls)$/.test(ps[0]?.name ?? '') ? ps.slice(1) : ps);
  const po = drop(pythonInputs(o)), pn = drop(pythonInputs(n)), named = (p) => p.how === 'either' || p.how === 'name';
  const now = new Set(pn.filter(named).map((p) => p.name));
  const lost = po.map((p, i) => ({ p, i })).filter(({ p }) => named(p) && !now.has(p.name))
    .map(({ p, i }) => ({ name: p.name, now: pn[i] && !po.some((x) => x.name === pn[i].name) && pn.length === po.length ? pn[i].name : null, ...(p.start ? { start: true } : {}) }));
  // The same names in other places: f(a, b) and f(b, a) read different values.
  const moved = po.length === pn.length && !lost.length ? po.filter((p, i) => p.how === 'either' && pn[i].name !== p.name && now.has(p.name)).map((p) => p.name) : [];
  return { lost, moved, any: pn.some((p) => p.how === 'names') };
}

/**
 * The calls of a function in the files given: [{ file, line, names: [inputs it names], spread, sure }]. `sure`: the call
 * is followed to this function; otherwise it only has the same name.
 */
export function callsOf(index, def, { language, method = false, only = null } = {}) {
  const out = [], sign = NAMED[language];
  for (const [path, src] of index.sources) {
    if (readableLanguage(path) !== language || (only && !only(path))) continue;
    const f = language === 'python' ? index.names(path) : null;
    // The names this file calls it by (`from refund import refund as give_back`).
    const called = new Set([def.name]);
    if (f) for (const [as, i] of f.imports) if (i.name === def.name) called.add(as);
    if (![...called].some((n) => src.includes(n))) continue;
    let ts, lineOf;
    if (f) ({ ts, lineOf } = f);
    else { ts = codeTokens(src, language, { places: true }); lineOf = (t) => src.slice(0, t.at).split('\n').length; }
    const scopes = f ? pythonScopes(ts) : null;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (t.k !== 'id' || !called.has(t.t) || ts[i + 1]?.t !== '(') continue;
      const prev = ts[i - 1]?.t;
      if (['def', 'func', 'fun', 'fn', 'function', 'class'].includes(prev)) continue;
      let sure = false;
      if (f) {
        if (prev === '.') {
          let j = i - 2, space = ts[j]?.t;
          while (ts[j - 1]?.t === '.' && ts[j - 2]?.k === 'id') { space = `${ts[j - 2].t}.${space}`; j -= 2; }
          if (t.t !== def.name) continue;
          const imp = f.imports.get(space);
          if (method) { if (imp && imp.name == null) continue; sure = /^(self|cls)$/.test(space) && path === def.file; }
          else {
            if (!imp) continue; // (a method of some object: another function)
            const file = imp.name == null ? index.fileOf(path, imp.module, 'python') : index.fileOf(path, `${imp.module}${/\.$/.test(imp.module) ? '' : '.'}${imp.name}`, 'python');
            if (!file && !sameEnd(imp.module, def.file)) continue;
            const at = file ? index.origin(file, def.name) : null;
            if (at && !at.stop && !(at.path === def.file && at.name === def.name)) continue;
            sure = !!at && !at.stop;
          }
        } else {
          if (method) continue;
          if (scopes.hides(i, t.t)) continue; // (a name of the calling function's own)
          const at = index.origin(path, t.t);
          if (!at) continue;
          if (at.stop) { const imp = f.imports.get(t.t); if (imp && !sameEnd(imp.module, def.file)) continue; } else if (at.path !== def.file || at.name !== def.name) continue;
          sure = !at.stop;
        }
      } else if (prev === '.' && !method && language !== 'csharp' && language !== 'scala' && language !== 'kotlin') continue;
      const end = closeOf(ts, i + 1), names = []; let spread = false;
      for (const p of parts(ts.slice(i + 2, end < 0 ? ts.length : end))) {
        if (p[0].t === '**') spread = true;
        else if (p[0].k === 'id' && p[1]?.t === sign) names.push(p[0].t);
      }
      out.push({ file: path, line: lineOf(t), names, spread, sure });
    }
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}
/** Could this module name be that file? (Its last part is the file's name.) */
const sameEnd = (module, file) => { const last = module.split('.').filter(Boolean).at(-1), stem = file.replace(/\.py$/, '').replace(/\/__init__$/, '').split('/').at(-1); return last === stem; };

/** For each place in a Python file: whether a function around it has a name of its own. */
function pythonScopes(ts) {
  const defs = [];
  for (let i = 0; i < ts.length; i++) {
    if (ts[i].t !== 'def') continue;
    let j = i, d = 0, end = ts.length;
    while (j < ts.length && ts[j].k !== 'nl') j++;
    if (ts[j + 1]?.k === 'indent') { for (let k = j + 1; k < ts.length; k++) { if (ts[k].k === 'indent') d++; else if (ts[k].k === 'dedent' && --d === 0) { end = k; break; } } } else end = j;
    defs.push({ from: i, end, own: null });
  }
  return { hides: (at, name) => defs.some((x) => x.from < at && at < x.end && (x.own ??= ownNames(ts.slice(x.from, x.end), 'python')).has(name)) };
}

/** Top-level fixed values that differ between two sides, for the files given: [{ name, file, before, after }]. */
export function changedValues(A, B, paths) {
  const out = [];
  for (const path of paths) {
    const a = A.names(path), b = B.names(path);
    for (const name of new Set([...(a?.values.keys() ?? []), ...(b?.values.keys() ?? [])])) {
      const x = a?.values.has(name) ? A.valueOf(path, name) : null, y = b?.values.has(name) ? B.valueOf(path, name) : null;
      const show = (v, f) => (v && !v.stop ? JSON.stringify(v.value) : f?.values.get(name)?.value.map((t) => t.t).join(' ') ?? null);
      const before = show(x, a), after = show(y, b);
      if (before !== after) out.push({ name, file: path, line: (y ?? x)?.line ?? null, before, after });
    }
  }
  return out;
}
