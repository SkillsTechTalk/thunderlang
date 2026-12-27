// Thunder Core -> Rust (a binary crate; standard library only).
//
// The same checked program the Python target, the Thunder engine, and the TypeScript target use (compileCore ->
// program + info), and the same meaning: every statement does what target-typescript.mjs writes for it, and every
// operation calls thunder_runtime.rs, a line-by-line port of the engine's own value code (engine-values.mjs).
// compiler/test/core-engines.mjs runs every Core test program on Python, the Thunder engine, compiled TypeScript, and
// compiled Rust, and requires the same output.
//
// Every generated statement sets the frame's line (T::set_line(N)) and ends with `// thunder:N`, the Thunder line it
// came from, so an error says which Thunder line failed, exactly as the other targets do. An error is a panic
// carrying the Thunder error; each function's frame (T::call) catches it on the way out and remembers where it was.

import { valueChecks } from './expect.mjs';
import { librariesFor } from './libraries.mjs';
import { percentDecimal } from './target-python.mjs';
import { markUnset } from './unset.mjs';
import { firstLine } from './target-typescript.mjs';
import { neededFields } from './store-format.mjs';

const INVISIBLE = /^[\p{Cf}\p{Zl}\p{Zp}]$/u;

/** A Rust string literal for any text. */
export function rs(s) {
  let out = '"';
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    // Invisible and direction-changing characters (rustc refuses bidi ones in a literal) are written as escapes.
    else if (cp < 0x20 || cp === 0x7f || (cp >= 0xd800 && cp <= 0xdfff) || INVISIBLE.test(ch)) out += `\\u{${cp.toString(16)}}`;
    else out += ch;
  }
  return `${out}"`;
}

const RESERVED = new Set(('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while abstract become box do final macro override priv typeof unsized virtual yield try union T Value FILE main init thunder_tests std core alloc').split(' '));
/** A Rust name for a Thunder (Python) name: the same, unless Rust or the generated code owns it. */
export const id = (py) => (py === '_' ? 'underscore_' : RESERVED.has(py) ? `${py}_` : py); // "_" alone is a pattern in Rust, never a name
/** The function that gives a kept value, and the one that gives a record's kind. */
export const keptFn = (py) => `kept_${py}`;
export const kindFn = (py) => `kind_${py}`;

const KNOWN_BOOL = new Set(['cmp', 'contains', 'between', 'adj', 'isNothing', 'not', 'bool', 'affix']);

/**
 * Speed-ups of the generated Rust. Each one keeps the meaning exactly and can be switched off, giving back the
 * reference code it replaces: THUNDER_RUST_REFERENCE=literals (a comma list, or all) when the Rust is generated.
 *   literals  a number, money, or text written in the program is made once per thread (a lazily made static) and
 *             copied where it is used, instead of read from its text every time the line runs
 *   compare   (in thunder_runtime.rs) decimals and money compared without copies or needless scaling
 *   fields    (in thunder_runtime.rs) a record's field found by its own name first
 * The runtime ones are switched in the runtime text the compiler writes (rustRuntime in rust-run.mjs).
 */
export const RUST_SPEEDUPS = Object.freeze(['literals', 'compare', 'fields']);
/** The speed-ups that are on: every one, except those THUNDER_RUST_REFERENCE names. */
export function rustSpeedups(env = process.env) {
  const off = new Set(String(env.THUNDER_RUST_REFERENCE ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  return new Set(RUST_SPEEDUPS.filter((x) => !off.has(x) && !off.has('all')));
}

/** Thunder modules a program uses that only Python has (Use): compiled Rust cannot call them. */
export function pythonOnlyUses(info) {
  return (info.modules ?? []).filter((m) => !info.imported?.has(m) && (m.ecosystem ?? 'python') === 'python').map((m) => ({ module: m.module, line: m.line }));
}

/**
 * Compile one checked file. `imports`: [{ module, names }] for a test file (the project's src modules it sees).
 * Gives back the text of the module's .rs file.
 */
export function toRust(program, info, { source = 'main.thunder', imports = [], speedups = rustSpeedups() } = {}) {
  return new Gen(program, info, source, speedups).module(imports);
}

/** The names a src module gives a test module: its record kinds, functions, and kept values. */
export function exportedRustNames(info) {
  const own = (s) => !info.imported?.has(s);
  return [
    ...info.records.filter(own).map((r) => kindFn(r.py)),
    ...info.funcs.filter((f) => own(f) && !f.made).map((f) => id(f.py)), // (a function the compiler made stays in its file)
    ...info.consts.filter(own).map((k) => keptFn(k.py)),
    ...(info.stores ?? []).filter(own).map((s) => keptFn(s.py)),
  ];
}

/** Does this step leave (or skip in) a loop that is around it? */
function leaves(s, k) {
  if (s.k === k) return true;
  const inside = [...(s.branches ?? []).flatMap((b) => b.body), ...(s.otherwise ?? []), ...(s.handler ?? []), ...(s.k === 'scoped' ? s.body : []), ...(s.stmt ? [s.stmt] : [])];
  return inside.some((x) => leaves(x, k)); // (a loop's own body is left out: its Leave is its own)
}

class Gen {
  constructor(program, info, source, speedups = new Set()) {
    this.p = program; this.info = info; this.source = source; this.speedups = speedups;
    this.lits = new Map(); // literal code -> the static that holds it (speed-up "literals")
    this.out = []; this.ind = 0; this.tmp = 0;
    this.consts = new Set([...info.consts, ...(info.stores ?? [])].map((k) => k.py));
    this.funcs = new Map(info.funcs.map((f) => [f.py, f]));
    this.tryDepth = 0; // inside "If this fails": a Give leaves through the closure
    this.loopDepth = 0; // what tryDepth was where the loop these steps are in began
    this.isVoid = false;
    this.ruleFns = [];
  }
  emit(text, line) { this.out.push(`${'    '.repeat(this.ind)}${text}${line ? `  // thunder:${line}` : ''}`); }
  blank() { if (this.out.length && this.out[this.out.length - 1] !== '') this.out.push(''); }
  fresh(base) { return `${base}__${++this.tmp}`; } // two underscores: no Thunder name has them

  module(imports) {
    const own = (s) => !this.info.imported?.has(s);
    const head = [
      `// Generated by the Thunder compiler from ${this.source}.`,
      `// A build artifact: change ${this.source.split('/').pop()} and build again, or keep this file and edit it as Rust.`,
      '// It needs only Rust and thunder_runtime.rs (written next to it). "// thunder:N" marks the Thunder line.',
      '#![allow(unused_mut, unused_variables, unused_assignments, unreachable_code, non_snake_case, dead_code, unused_imports, unused_parens, unused_braces, non_upper_case_globals, clippy::all)]',
      '',
      'use thunder_runtime::{self as T, Value};',
      ...(librariesFor(this.info, 'rust').length ? ['use crate::thunder_libraries as L;'] : []),
      ...imports.filter((m) => m.names.length).map((m) => `use crate::${m.module}::{${m.names.join(', ')}};`),
      '',
      `const FILE: &str = ${rs(this.source)};`,
    ];
    for (const r of this.info.records.filter(own)) { this.blank(); this.record(r); }
    for (const f of this.info.funcs.filter(own)) { this.blank(); this.func(f); }
    const consts = this.info.consts.filter(own);
    // Stored lists: a slot like a kept value's, holding the list; filled from data/<name>.json when the program runs
    // and saved when it finishes well (T::run).
    const stores = (this.info.stores ?? []).filter(own);
    this.blank();
    if (consts.length || stores.length) {
      // One block each: the macro reads its block one value at a time, and Rust limits how far that goes.
      for (const k of [...stores, ...consts]) this.emit(`thread_local! { static ${this.slot(k.py)}: T::Kept = T::Kept::new(); }`, k.line);
      for (const k of [...stores, ...consts]) this.emit(`pub fn ${keptFn(k.py)}() -> Value { ${this.slot(k.py)}.with(|k| k.get()) }`, k.line);
      this.blank();
    }
    this.emit('/// Work out this file\'s kept values (before anything runs).');
    this.emit('pub fn init() {');
    this.ind++;
    const kind = (t) => (t.k === 'optional' ? `?${kind(t.of)}` : t.k);
    for (const s of stores) {
      const r = s.record, alts = r.alts ? Object.entries(neededFields(r)).map(([name, fs]) => `(${rs(name)}, vec![${fs.map(rs).join(', ')}])`).join(', ') : '';
      const fields = r.fields.map((f) => `(${rs(f.py)}, ${rs(kind(f.type))})`).join(', ');
      this.emit(`${this.slot(s.py)}.with(|k| k.set(T::new_store(FILE, ${s.line}, ${rs(s.py.toLowerCase())}, ${kindFn(r.py)}(), vec![${fields}], vec![${alts}])));`, s.line);
    }
    if (consts.length) {
      this.emit('T::init(FILE, || {');
      this.ind++;
      for (const k of consts) this.emit(`T::set_line(${k.line}); let v = ${this.x(k.e)}; ${this.slot(k.py)}.with(|k| k.set(v));`, k.line);
      this.ind--;
      this.emit('});');
    }
    this.ind--;
    this.emit('}');
    const tests = this.info.tests;
    for (const t of tests) {
      this.blank();
      this.emit(`fn ${id(t.py)}() {`, t.line);
      this.ind++;
      this.frameBody(`T::frame(FILE, ${t.line}`, t.body, [], true);
      this.ind--;
      this.emit('}');
    }
    this.blank();
    this.emit('pub fn thunder_tests() -> Vec<(&\'static str, fn(), i64)> {');
    this.ind++;
    this.emit(`vec![${tests.map((t) => `(${rs(t.title)}, ${id(t.py)} as fn(), ${t.line})`).join(', ')}]`);
    this.ind--;
    this.emit('}');
    const main = this.p.main ?? [];
    this.blank();
    this.emit('pub fn main() {');
    this.ind++;
    if (main.length) this.frameBody('T::frame(FILE, 0', main, [], true);
    this.ind--;
    this.emit('}');
    const rules = this.ruleFns.length ? `\n${this.ruleFns.join('\n')}\n` : '';
    // The literals, each made once per thread (one block each: the macro reads its block one value at a time).
    const lits = this.lits.size ? `\n// The values written in the program, each made once (THUNDER_RUST_REFERENCE=literals makes them on every use).\n${[...this.lits].map(([code, name]) => `thread_local! { static ${name}: Value = ${code}; }`).join('\n')}\n` : '';
    return `${head.join('\n')}\n${this.out.join('\n').replace(/\n{3,}/g, '\n\n')}\n${rules}${lits}`;
  }

  slot(py) { return `KEPT_${py.toUpperCase()}`; }

  /**
   * A literal value. With the "literals" speed-up it is made once, the first time it is used on this thread, and each
   * use is a copy of it (a number's digits, or a count for shared text): the same value, so the same meaning.
   */
  lit(code) {
    if (!this.speedups.has('literals')) return code;
    let name = this.lits.get(code);
    if (!name) this.lits.set(code, (name = `LIT__${this.lits.size}`)); // two underscores: no Thunder name has them
    return `${name}.with(Value::clone)`;
  }

  record(r) {
    const fields = r.fields.map((f) => `(${rs(f.py)}, ${rs(r.alts && f.py === 'which' ? 'alternative' : f.type?.k ?? 'any')})`).join(', ');
    const rules = r.rulesToCheck ?? [];
    const bySubject = new Map();
    for (const rule of rules) { const f = r.fieldMap.get(rule.subject); (bySubject.get(f.py) ?? bySubject.set(f.py, []).get(f.py)).push(rule); }
    const ruleCode = [...bySubject].map(([field, rs_]) => `(${rs(field)}, vec![${rs_.map((rule) => {
      const fn = this.ruleFn(`rule_${r.py}_${field}_${rule.line}_${++this.tmp}`, rule.rule.cond);
      return `T::Rule { cond: ${fn}, text: ${rs(rule.text)}, line: ${rule.line} }`;
    }).join(', ')}])`).join(', ');
    this.emit('thread_local! {', r.line);
    this.ind++;
    this.emit(`static KIND_${r.py.toUpperCase()}: std::rc::Rc<T::Kind> = T::kind(${rs(r.py)}, vec![${fields}], vec![${ruleCode}]);`, r.line);
    this.ind--;
    this.emit('}');
    this.emit(`/// The ${r.py} record: its fields${rules.length ? ' and the rules they must keep' : ''}.`);
    this.emit(`pub fn ${kindFn(r.py)}() -> std::rc::Rc<T::Kind> { KIND_${r.py.toUpperCase()}.with(|k| k.clone()) }`, r.line);
  }

  /** A Never rule's condition as a function of the new value. */
  ruleFn(name, cond) {
    const saved = { tryDepth: this.tryDepth };
    const body = this.x(cond, { subject: 'value.clone()' });
    Object.assign(this, saved);
    this.ruleFns.push(`fn ${name}(value: Value) -> Value { ${body} }`);
    return name;
  }

  func(f) {
    const params = f.params.map((p) => `${id(p.py)}: Value`);
    this.emit(`pub fn ${id(f.py)}(${params.join(', ')}) -> Value {`, f.line);
    this.ind++;
    const pre = [];
    for (const p of f.params) pre.push([`let mut ${id(p.py)} = ${id(p.py)};`, null]);
    for (const p of f.params) if (p.dflt?.k === 'name') pre.push([`if matches!(${id(p.py)}, Value::NotGiven) { T::set_line(${p.line}); ${id(p.py)} = ${this.x(p.dflt)}; }`, p.line]);
    for (const p of f.params) for (const rule of p.rules ?? []) pre.push([`T::set_line(${p.line}); T::never(${this.x(rule.rule.cond, { subject: `${id(p.py)}.clone()` })}, ${rs(rule.text)}, ${rule.line}, ${id(p.py)}.clone());`, p.line]);
    const first = firstLine(f);
    this.frameBody(`T::call(FILE, ${f.line}, ${first == null ? 'None' : `Some(${first})`}`, f.body, pre, false, f.params.map((p) => p.py));
    this.ind--;
    this.emit('}');
  }

  /** A body that runs in its own frame: errors leave with the Thunder line they happened on. */
  frameBody(enter, body, pre, isVoid, params = []) {
    const savedVoid = this.isVoid;
    this.isVoid = isVoid;
    this.emit(`${enter}, move || {`);
    this.ind++;
    const locals = [...this.localsOf(body)].filter((n) => !params.includes(n));
    const unset = markUnset(body, params);
    for (const n of locals) this.emit(`let mut ${id(n)}: Value = T::${unset.has(n) ? 'NOT_GIVEN' : 'NOTHING'};`);
    for (const [code, line] of pre) this.emit(code, line);
    this.block(body);
    if (!isVoid) this.emit('T::NOTHING');
    this.ind--;
    this.emit(isVoid ? '});' : '})');
    this.isVoid = savedVoid;
  }

  /** The names a body assigns (Python's locals): declared once at the top, as a Python function's are. */
  localsOf(body) {
    const names = new Set();
    const visit = (ss) => {
      for (const s of ss ?? []) {
        if (s.k === 'set' && s.target.k === 'name' && s.target.ref?.py) names.add(s.target.ref.py);
        for (const v of s.vars ?? []) if (v?.py) names.add(v.py);
        if (s.k === 'range' && s.v?.py) names.add(s.v.py);
        if (s.errPy) names.add(s.errPy);
        visit(s.body); visit(s.handler); visit(s.otherwise);
        for (const b of s.branches ?? []) visit(b.body);
        if (s.stmt) visit([s.stmt]);
      }
    };
    visit(body);
    const globals = new Set([...this.info.consts, ...(this.info.stores ?? []), ...this.info.funcs, ...this.info.records].map((x) => x.py));
    return [...names].filter((n) => !globals.has(n));
  }

  block(body) { for (const s of body) this.stmt(s); }

  /** T::set_line(N); <code>  // thunder:N */
  line(L, code) { this.emit(`T::set_line(${L}); ${code}`, L); }

  /** Give: leave the function (or, inside "If this fails", the closure that catches the failure). */
  giveCode(value) {
    if (this.tryDepth > 0) return `return T::Flow::Give(${this.isVoid ? 'T::NOTHING' : value});`;
    return this.isVoid ? 'return;' : `return ${value};`;
  }

  /** Leave the loop, or skip to its next round (through the closure, when the loop is outside "If this fails"). */
  loopCode(word) { return this.tryDepth > this.loopDepth ? `return T::Flow::${word === 'break' ? 'Leave' : 'Skip'};` : `${word};`; }
  loopBody(body) {
    const saved = this.loopDepth;
    this.loopDepth = this.tryDepth;
    this.ind++; this.block(body); this.ind--;
    this.loopDepth = saved;
  }

  /** Check a watched name's Never rules on its new value, then store it. */
  assign(s, name, valueCode) {
    if (!s.rules?.length) { this.line(s.line, `${id(name)} = ${valueCode};`); return; }
    const v = this.fresh('new');
    this.line(s.line, `{ let ${v} = ${valueCode};`);
    this.ind++;
    for (const rule of s.rules) this.emit(`T::never(${this.x(rule.rule.cond, { subject: `${v}.clone()` })}, ${rs(rule.text)}, ${rule.line}, ${v}.clone());`, s.line);
    this.emit(`${id(name)} = ${v}; }`, s.line);
    this.ind--;
  }
  rulesAfter(s, name) {
    for (const rule of s.rules ?? []) this.emit(`T::never(${this.x(rule.rule.cond, { subject: `${id(name)}.clone()` })}, ${rs(rule.text)}, ${rule.line}, ${id(name)}.clone());`, s.line);
  }

  /** Code that stores `v` (a Rust variable holding the value) into a name, a field, or an entry. */
  storeCode(t, v) {
    if (t.k === 'name') return `${id(t.ref?.py ?? 'unknown')} = ${v};`;
    if (t.k === 'field') return t.static ? `T::set_attr(${this.x(t.obj)}, ${rs(t.py)}, ${v});` : `T::set_field(${this.x(t.obj)}, ${rs(t.text)}, ${v});`;
    if (t.k === 'at') {
      const fn = t.objKind === 'list' ? 'T::set_item' : t.objKind === 'map' ? 'T::map_set' : 'T::set_entry';
      return `${fn}(${this.x(t.obj)}, ${this.x(t.key)}, ${v});`;
    }
    return '';
  }

  stmt(s) {
    const L = s.line;
    switch (s.k) {
      case 'say': this.line(L, `T::say(${this.said(s.e)});`); return;
      case 'set': {
        const t = s.target;
        if (t.k === 'name') { this.assign(s, t.ref.py, this.x(s.e)); return; }
        const v = this.fresh('v');
        this.line(L, `{ let ${v} = ${this.x(s.e)}; ${this.storeCode(t, v)} }`);
        return;
      }
      case 'give': this.line(L, this.giveCode(s.e.k === 'nothing' ? 'T::NOTHING' : this.x(s.e))); return;
      case 'stop': { const v = this.x(s.e); this.line(L, `T::stop_with(${this.said(s.e, v)});`); return; }
      case 'if': {
        this.emit(`T::set_line(${L});`, L);
        s.branches.forEach((b, k) => {
          this.emit(`${k === 0 ? 'if' : '} else if'} { T::set_line(${b.line}); ${this.yn(b.cond)} } {`, b.line);
          this.ind++; this.block(b.body); this.ind--;
        });
        if (s.otherwise) { this.emit('} else {'); this.ind++; this.block(s.otherwise); this.ind--; }
        this.emit('}');
        return;
      }
      case 'each': {
        const [a, b] = s.vars;
        const it = this.x(s.iter);
        const seq = b ? (s.iterKind === 'map' ? `T::map_items(${it})` : s.iterKind === 'pairs' ? `T::each(${it})` : `T::pairs_of(${it})`) : `T::each(${it})`;
        const el = this.fresh('el');
        this.line(L, `for ${el} in ${seq} {`);
        this.ind++;
        if (b) {
          const p = this.fresh('pair');
          this.line(L, `let ${p} = T::unpack2(${el});`);
          this.assign({ rules: a.rules, line: L }, a.py, `${p}.0`);
          this.assign({ rules: b.rules, line: L }, b.py, `${p}.1`);
        } else this.assign({ rules: a.rules, line: L }, a.py, el);
        this.ind--;
        this.loopBody(s.body);
        this.emit('}');
        return;
      }
      case 'range': {
        const lo = this.fresh('from'), hi = this.fresh('to'), n = this.fresh('n');
        const to = s.to.k === 'num' && s.to.whole ? `T::int(${rs(String(BigInt(s.to.text.replace(/_/g, '')) + 1n))})` : `T::add(${this.x(s.to)}, T::int_n(1))`;
        const a = this.fresh('a'), b = this.fresh('b');
        this.line(L, `{ let ${a} = ${this.x(s.from)}; let ${b} = ${to}; let ${lo} = T::range_int(${a}); let ${hi} = T::range_int(${b});`);
        this.ind++;
        this.emit(`for ${n} in ${lo}..${hi} {`);
        this.ind++;
        this.assign({ rules: s.v.rules, line: L }, s.v.py, `T::int_n(${n})`);
        this.ind--;
        this.loopBody(s.body);
        this.emit('}');
        this.ind--;
        this.emit('}');
        return;
      }
      case 'while':
        this.emit(`while { T::set_line(${L}); ${s.until ? `!${this.yn(s.cond)}` : this.yn(s.cond)} } {`, L);
        this.loopBody(s.body);
        this.emit('}');
        return;
      case 'times': {
        const count = this.fresh('count'), k = this.fresh('k');
        this.line(L, `{ let ${count} = T::range_int(${this.x(s.count)});`);
        this.ind++;
        this.emit(`for ${k} in 0..${count} {`);
        this.ind++;
        this.emit(`T::set_line(${L});`, L);
        this.ind--;
        this.loopBody(s.body);
        this.emit('}');
        this.ind--;
        this.emit('}');
        return;
      }
      case 'expect': this.expect(s); return;
      case 'add': case 'remove': this.addRemove(s); return;
      case 'increase': case 'decrease': {
        const op = s.k === 'increase' ? 'T::add' : 'T::sub';
        if (s.target.k === 'name') { const py = s.target.ref?.py ?? 'unknown'; this.assign(s, py, `${op}(${s.target.maybeUnset ? this.x(s.target) : this.nameRef(py, s.target.ref)}, ${this.x(s.e)})`); return; }
        const v = this.fresh('v');
        this.line(L, `{ let ${v} = ${op}(${this.x(s.target)}, ${this.x(s.e)}); ${this.storeCode(s.target, v)} }`);
        return;
      }
      case 'sort': {
        const key = s.field ? `Some(T::key_with(Box::new(|item: Value| ${this.fieldGet('item', s.field)})))` : 'None';
        this.line(L, `T::sort_in_place(${this.x(s.target)}, ${key}, ${!!s.desc});`);
        return;
      }
      case 'reverse': this.line(L, `T::reverse_in_place(${this.x(s.target)});`); return;
      case 'do': this.line(L, `${this.x(s.e)};`); return;
      case 'leave': this.line(L, this.loopCode('break')); return;
      case 'skip': this.line(L, this.loopCode('continue')); return;
      case 'scoped': {
        const r = this.fresh('tried'), e = this.fresh('failure'), file = this.x(s.e);
        this.emit(`let ${r} = T::catch(|| -> T::Flow {`, L);
        this.ind++;
        this.tryDepth++;
        this.block(s.body);
        this.tryDepth--;
        this.emit('#[allow(unreachable_code)]');
        this.emit('T::Flow::Next');
        this.ind--;
        this.emit('});', L);
        this.emit(`T::close_after(${file}, ${r}.is_err());`, L);
        this.emit(`match ${r} {`, L);
        this.ind++;
        this.emit(`Ok(T::Flow::Give(given)) => { ${this.giveCode('given')} }`);
        for (const [k, word] of [['leave', 'break'], ['skip', 'continue']]) if (s.body.some((x) => leaves(x, k))) this.emit(`Ok(T::Flow::${k === 'leave' ? 'Leave' : 'Skip'}) => { ${this.loopCode(word)} }`);
        this.emit('Ok(_) => {}');
        this.emit(`Err(${e}) => T::raise(${e}),`);
        this.ind--;
        this.emit('}');
        return;
      }
      case 'tryFail': {
        const r = this.fresh('tried'), e = this.fresh('failure');
        this.emit(`let ${r} = T::catch(|| -> T::Flow {`, L);
        this.ind++;
        this.tryDepth++;
        this.stmt(s.stmt);
        this.tryDepth--;
        this.emit('T::Flow::Next');
        this.ind--;
        this.emit('});', L);
        this.emit(`match ${r} {`, L);
        this.ind++;
        this.emit(`Ok(T::Flow::Give(given)) => { ${this.giveCode('given')} }`);
        for (const [k, word] of [['leave', 'break'], ['skip', 'continue']]) if (leaves(s.stmt, k)) this.emit(`Ok(T::Flow::${k === 'leave' ? 'Leave' : 'Skip'}) => { ${this.loopCode(word)} }`);
        this.emit('Ok(_) => {}');
        this.emit(`Err(${e}) => {`);
        this.ind++;
        this.line(L, `${id(s.errPy)} = T::explain(${e});`);
        this.block(s.handler);
        this.ind--;
        this.emit('}');
        this.ind--;
        this.emit('}');
        return;
      }
      default: this.emit(`// not generated: ${s.k}`, L);
    }
  }

  addRemove(s) {
    const L = s.line;
    const isName = s.target.k === 'name';
    const py = isName ? s.target.ref?.py ?? 'unknown' : null;
    const v = this.fresh('v'), t = this.fresh('t');
    const head = `let ${v} = ${this.x(s.e)}; let ${t} = ${this.x(s.target)};`;
    if (s.guard) {
      // A list a Never rule watches: change a copy, check it, then keep it (the old list stays if refused).
      const n = this.fresh('new');
      const op = s.k === 'add' ? `T::append_to(${n}.clone(), ${v});` : `T::remove_from(${n}.clone(), ${v});`;
      if (isName) {
        this.line(L, `{ ${head} let ${n} = T::copy_list(${t}); ${op}`);
        this.ind++;
        for (const rule of s.rules) this.emit(`T::never(${this.x(rule.rule.cond, { subject: `${n}.clone()` })}, ${rs(rule.text)}, ${rule.line}, ${n}.clone());`, L);
        this.emit(`${id(py)} = ${n}; }`, L);
        this.ind--;
        this.rulesAfter(s, py);
      } else this.line(L, `{ ${head} let ${n} = T::copy_list(${t}); ${op} ${this.storeCode(s.target, n)} }`);
      return;
    }
    let body;
    if (s.targetKind === 'list') body = s.k === 'add' ? `T::append_to(${t}, ${v});` : `T::remove_from(${t}, ${v});`;
    else if (s.targetKind === 'map') body = `T::remove_from(${t}, ${v});`;
    else if (s.targetKind === 'number') {
      const nv = `${s.k === 'add' ? 'T::add' : 'T::sub'}(${t}, ${v})`;
      if (isName && s.rules?.length) {
        const n = this.fresh('new');
        this.line(L, `{ ${head} let ${n} = ${nv};`);
        this.ind++;
        for (const rule of s.rules) this.emit(`T::never(${this.x(rule.rule.cond, { subject: `${n}.clone()` })}, ${rs(rule.text)}, ${rule.line}, ${n}.clone());`, L);
        this.emit(`${id(py)} = ${n}; }`, L);
        this.ind--;
        this.rulesAfter(s, py);
        return;
      }
      body = isName ? `${id(py)} = ${nv};` : this.storeCode(s.target, nv);
    } else if (s.k === 'add') body = isName ? `${id(py)} = T::add_to(${t}, ${v});` : this.storeCode(s.target, `T::add_to(${t}, ${v})`);
    else body = `T::remove_from(${t}, ${v});`;
    this.line(L, `{ ${head} ${body} }`);
    if (isName) this.rulesAfter(s, py);
  }

  expect(s) {
    const L = s.line;
    const text = rs((s.raw ?? 'Expect').trim());
    if (s.mode === 'true') { this.line(L, `T::expect_true(${this.x(s.e)}, ${text});`); return; }
    if (s.mode === 'fail') {
      const m = this.fresh('msg');
      this.line(L, `{ let ${m} = ${s.msg ? this.x(s.msg) : 'T::NOTHING'}; T::expect_failure(|| { ${this.x(s.e)}; }, ${text}, ${m}); }`);
      return;
    }
    const checks = valueChecks(s);
    const saved = checks.length > 1 ? this.fresh('actual') : null;
    if (saved) this.line(L, `let ${saved} = ${this.x(s.e)};`);
    for (const check of checks) {
      const want = check.lo ? `T::list(vec![${this.x(check.lo)}, ${this.x(check.hi)}])` : check.want ? this.x(check.want) : 'T::NOTHING';
      this.line(L, `T::expect_value(${saved ? `${saved}.clone()` : this.x(s.e)}, ${rs(check.full)}, ${rs(check.op)}, ${want}, ${rs(check.text)});`);
    }
  }

  fieldGet(v, field) { return field.dynamic ? `T::get_field(${v}, ${rs(field.key)})` : `T::get_attr(${v}, ${rs(field.py)})`; }

  /** A value used as yes/no: a Rust bool, checked when the program runs. */
  yn(e, ctx = {}) { return `T::yes_no(${this.x(e, ctx)})`; }

  /** A name's value: a kept value comes from its slot; a local or an input is cloned (values are shared, like Python's). */
  nameRef(py, ref) {
    if (ref?.kind === 'const' || ref?.kind === 'store' || (this.consts.has(py) && ref?.kind !== 'var' && ref?.kind !== 'param')) return `${keptFn(py)}()`;
    return `${id(py)}.clone()`;
  }

  /** A call to a Thunder function, with the inputs it leaves out filled in (as Python's defaults do). */
  callCode(e, sub) {
    const f = this.funcs.get(e.py);
    const args = e.args.map(sub);
    if (f && args.length < f.params.length) {
      for (const p of f.params.slice(args.length)) args.push(p.dflt?.k === 'name' ? 'T::NOT_GIVEN' : p.dflt ? this.x(p.dflt) : 'T::NOTHING');
    }
    return `${id(e.py)}(${args.join(', ')})`;
  }

  /** An operation of the runtime (items 2 to 4 of xs, xs reversed, 2 ** 10, …). */
  fnCode(e, sub) {
    const args = e.args.map(sub);
    if (e.fn === 'mapOf') return `T::map_of(vec![${args.flatMap((a, i) => (i % 2 ? [] : [`(${a}, ${args[i + 1]})`])).join(', ')}])`;
    return `T::${e.fn.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}(${args.join(', ')})`;
  }

  x(e, ctx = {}) {
    const sub = (k) => this.x(k, ctx);
    switch (e.k) {
      case 'num': return this.lit(e.whole ? `T::int(${rs(String(BigInt(e.text.replace(/_/g, ''))))})` : `T::dec(${rs(e.text)})`);
      case 'money': return this.lit(`T::money(${rs(e.text)})`);
      case 'percent': return this.lit(`T::dec(${rs(percentDecimal(e.text))})`);
      case 'bool': return `T::yes(${e.v ? 'true' : 'false'})`;
      case 'nothing': case 'hole': return 'T::NOTHING';
      case 'paren': return sub(e.e);
      case 'today': return 'T::today()';
      case 'date': return `T::date(${rs(e.text)})`;
      case 'str': return this.str(e, ctx);
      case 'list': return e.items ? `T::list(vec![${e.items.map(sub).join(', ')}])` : 'T::new_map()';
      case 'map': return 'T::new_map()';
      case 'name': {
        const r = e.ref ?? {};
        if (r.kind === 'subject') return ctx.subject ?? 'T::NOTHING';
        if (r.kind === 'elemField') return `T::get_attr(${ctx.item}, ${rs(r.py)})`;
        if (r.kind === 'elemKey') return `T::get_field(${ctx.item}, ${rs(r.key)})`;
        if (r.kind === 'elem') return ctx.item;
        const name = this.nameRef(r.py ?? e.name.replace(/ /g, '_'), r);
        return e.maybeUnset ? `T::was_set(${name}, ${rs(r.py)})` : name;
      }
      case 'dot': {
        const m = e.obj.k === 'name' ? librariesFor(this.info, 'rust').find((x) => x.name === e.obj.name) : null;
        if (!m) return `${librariesFor(this.info, 'rust').length ? 'L' : 'crate::thunder_libraries'}::no_library(${sub(e.obj)}, ${rs(e.attr)})`;
        const path = m.ecosystem === 'cargo' || /^(std|core)\b/.test(m.module) ? `::${m.module}::${e.attr}` : /^[a-z]\w*$/.test(m.module) ? `<${m.module}>::${e.attr}` : `${m.module}::${e.attr}`;
        return e.args ? `L::call(${rs(`${m.module}::${e.attr}`)}, ${path}, &L::held(vec![${e.args.map(sub).join(', ')}]))` : `L::Give::give(${path})`;
      }
      case 'fn': return this.fnCode(e, sub);
      case 'when': return `(if ${this.yn(e.cond, ctx)} { ${sub(e.a)} } else { ${sub(e.b)} })`;
      case 'funcValue': return `T::make_function(${rs(e.id)}, ${rs(e.text)}, ${e.n}, vec![${(e.caps ?? []).map(sub).join(', ')}], |${(e.caps ?? []).length + e.n ? 'a' : '_a'}| ${id(e.py)}(${Array.from({ length: (e.caps ?? []).length + e.n }, (_, i) => `a[${i}].clone()`).join(', ')}))`;
      case 'call': return this.callCode(e, sub);
      case 'new': return `T::new_record(${kindFn(e.py)}(), vec![${e.fields.map((f) => `(${rs(f.py)}, ${sub(f.e)})`).join(', ')}])`;
      case 'field': return e.static ? `T::get_attr(${sub(e.obj)}, ${rs(e.py)})` : `T::get_field(${sub(e.obj)}, ${rs(e.text)})`;
      case 'at': {
        const fn = e.objKind === 'map' ? 'T::map_get' : e.objKind === 'list' ? 'T::item_at' : 'T::entry';
        return `${fn}(${sub(e.obj)}, ${sub(e.key)}, ${e.dflt ? `Some(${sub(e.dflt)})` : 'None'})`;
      }
      case 'conv': {
        const fn = { __proto__: null, list: 'T::py_list', number: 'T::to_number', whole: 'T::to_whole', money: 'T::to_money', text: 'T::show', bool: 'T::to_yes_no', date: 'T::to_date' }[e.to];
        return fn ? `${fn}(${sub(e.e)})` : sub(e.e);
      }
      case 'where': {
        const v = this.fresh('item');
        return `T::list(T::py_iter(${sub(e.list)}).into_iter().filter(|${v}: &Value| T::truthy(&${this.x(e.cond, { ...ctx, item: `${v}.clone()` })})).collect())`;
      }
      case 'from': {
        const inner = e.list.k === 'where' ? e.list : null;
        const v = this.fresh('item');
        const list = `T::py_iter(${sub(inner ? inner.list : e.list)}).into_iter()`;
        const filtered = inner ? `${list}.filter(|${v}: &Value| T::truthy(&${this.x(inner.cond, { ...ctx, item: `${v}.clone()` })}))` : list;
        return `T::list(${filtered}.map(|${v}: Value| ${this.fieldGet(v, e.field)}).collect())`;
      }
      case 'sorted': {
        if (e.mapSort) return `T::py_sort(T::list(T::map_items(${sub(e.list)})), Some(T::key_with(Box::new(|entry: Value| T::tuple_at(entry, ${e.by === 'key' ? 0 : 1})))), ${!!e.desc})`;
        return `T::py_sort(T::py_list(${sub(e.list)}), Some(T::key_with(Box::new(|item: Value| ${this.fieldGet('item', e.field)}))), ${!!e.desc})`;
      }
      case 'op': return `T::apply_op(${rs(e.op)}, ${sub(e.arg)})`;
      case 'round': if (e.mode) return `T::${e.mode === 'down' ? 'round_down' : 'round_up'}(${sub(e.e)})`; return `T::round_to(${sub(e.e)}, ${e.places ? sub(e.places) : 'T::int_n(0)'})`;
      case 'readFile': return `T::read_text(${sub(e.path)})`;
      case 'neg': return `T::neg(${sub(e.e)})`;
      case 'not': return `T::yes(!${this.yn(e.e, ctx)})`;
      case 'bin': {
        if (e.op === 'and') return `T::yes(${this.yn(e.l, ctx)} && ${this.yn(e.r, ctx)})`;
        if (e.op === 'or') return `T::yes(${this.yn(e.l, ctx)} || ${this.yn(e.r, ctx)})`;
        const fn = { __proto__: null, '+': 'T::add', '-': 'T::sub', '*': 'T::mul', '/': 'T::divide', div: 'T::int_div', floordiv: 'T::floor_div', rem: 'T::remainder' }[e.op]
          ?? (e.op === 'mod' ? (e.l.type?.k === 'whole' && e.r.type?.k === 'whole' ? 'T::int_mod' : 'T::modulo') : null);
        return fn ? `${fn}(${sub(e.l)}, ${sub(e.r)})` : 'T::NOTHING';
      }
      case 'cmp': {
        if (e.r.k === 'bool' && (e.op === '==' || e.op === '!=')) return `T::yes(${this.yn(e.l, ctx)} ${e.op === '==' ? '==' : '!='} ${e.r.v ? 'true' : 'false'})`;
        return `T::compare(${rs(e.op)}, ${sub(e.l)}, ${sub(e.r)})`;
      }
      case 'between': return `T::between(${sub(e.lo)}, ${sub(e.e)}, || ${sub(e.hi)})`;
      case 'contains': return `T::is_in(${sub(e.r)}, ${sub(e.l)})`;
      case 'affix': return `T::affix(${sub(e.l)}, ${sub(e.r)}, ${!!e.end})`;
      case 'sortedValues': return `T::py_sort(T::py_list(${sub(e.list)}), None, ${!!e.desc})`;
      case 'joined': return `T::joined(${sub(e.list)}, ${sub(e.sep)})`;
      case 'splitAt': return `T::split_at(${sub(e.text)}, ${sub(e.sep)})`;
      case 'replacing': return `T::replacing(${sub(e.text)}, ${sub(e.from)}, ${sub(e.to)})`;
      case 'adj': {
        if (e.adj === 'empty') return `T::eq(T::len_of(${sub(e.e)}), T::int_n(0))`;
        return `T::compare(${rs({ __proto__: null, positive: '>', negative: '<', zero: '==' }[e.adj])}, ${sub(e.e)}, T::int_n(0))`;
      }
      case 'isNothing': return `T::yes(${e.neg ? '!' : ''}T::is_nothing(${sub(e.e)}))`;
      default: return `T::NOTHING /* not generated: ${e.k} */`;
    }
  }

  /**
   * A value as "say", "Stop with", and a {hole} show it. Only text written in the program is used as it is: a value
   * whose kind says text can still be nothing (a function that ended without Give), and that shows as "nothing".
   */
  said(e, code = this.x(e)) { return e.k === 'str' ? `T::py_str(${code})` : `T::show(${code})`; }

  /** Text with {holes}: each value shown the Thunder way. */
  str(e, ctx) {
    const parts = e.parts.filter((p) => p !== '').map((p) => {
      if (typeof p === 'string') return { text: `T::text(${rs(p)})` };
      return this.said(p.e, this.x(p.e, ctx));
    });
    if (!parts.length) return this.lit('T::text("")');
    return parts.length === 1 && parts[0].text ? this.lit(parts[0].text) : `T::cat(vec![${parts.map((x) => (x.text ? this.lit(x.text) : x)).join(', ')}])`;
  }
}
