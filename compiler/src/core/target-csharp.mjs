// Thunder Core -> C# (.NET): readable static classes, one per Thunder file, and ThunderRuntime.cs next to them.
//
// The same checked program the other targets use (compileCore -> program + info), and the same meaning: every
// statement does what the Thunder engine does for it, and every operation calls ThunderRuntime.cs, a line-by-line port
// of the engine's own value code (engine-values.mjs). compiler/test/core-engines.mjs runs every Core test program on
// Python, the Thunder engine, compiled TypeScript, and compiled C#, and requires the same output from all of them.
//
// Every generated statement sets the frame's line (F.line = N) and ends with `// thunder:N`, the Thunder line it came
// from, so an error says which Thunder line failed, exactly as the other targets do.

import { percentDecimal } from './target-python.mjs';
import { markUnset } from './unset.mjs';
import { firstLine } from './target-typescript.mjs';

/** A C# string literal for any text (JSON's escapes are C#'s, except the line breaks C# does not allow raw). */
export const cs = (s) => JSON.stringify(s).replace(/[\u0085\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const KEYWORDS = new Set(('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while').split(' '));
const OWNED = new Set(['T', 'F', 'FILE', 'main', 'Init', 'THUNDER_TESTS', 'Thunder', 'System', 'Program']);
/** A C# name for a Thunder (Python) name: the same, unless C# or the generated code owns it. */
export const id = (py) => (OWNED.has(py) ? `${py}_` : KEYWORDS.has(py) ? `@${py}` : py);
/** The static class a Thunder module becomes. */
export const classOf = (module) => `M_${module}`;

const KNOWN_BOOL = new Set(['cmp', 'contains', 'between', 'adj', 'isNothing', 'not', 'bool']);

/** Thunder modules a program uses that only Python has (Use): compiled C# cannot call them. */
export function pythonOnlyUses(info) {
  return (info.modules ?? []).filter((m) => !info.imported?.has(m) && (m.ecosystem ?? 'python') === 'python').map((m) => ({ module: m.module, line: m.line }));
}

/**
 * Compile one checked file to C#: a static class M_<module> in `namespace`. `imports`: the src modules a test file
 * sees, as [{ module, names }] (their classes are brought in with `using static`).
 */
export function toCSharp(program, info, { source = 'main.thunder', module = 'main', namespace = 'ThunderProgram', imports = [] } = {}) {
  return new Gen(program, info, source).module(module, namespace, imports);
}

class Gen {
  constructor(program, info, source) {
    this.p = program; this.info = info; this.source = source;
    this.out = []; this.ind = 2; this.tmp = 0;
    this.owner = new Map();
  }
  /** A record, function, or kept value, with its class when two src files have one of that name. */
  global(py) { const o = this.owner.get(py); return o ? `${o}.${id(py)}` : id(py); }
  emit(text, line) { this.out.push(`${'    '.repeat(this.ind)}${text}${line ? `  // thunder:${line}` : ''}`); }
  blank() { if (this.out.length && this.out[this.out.length - 1] !== '') this.out.push(''); }
  fresh(base) { return `__t_${base}${++this.tmp}`; }

  module(module, namespace, imports) {
    // A name two src files have means the last one's, as in Python: those calls say which class they mean.
    const times = new Map();
    for (const m of imports) for (const n of m.names ?? []) { times.set(n, (times.get(n) ?? 0) + 1); if (times.get(n) > 1) this.owner.set(n, classOf(m.module)); }
    const own = (s) => !this.info.imported?.has(s);
    // .NET types (Use "<type>" from .NET or NuGet): one field each, found by name when the class is first used.
    for (const m of (this.info.modules ?? []).filter((x) => own(x) && (x.ecosystem === 'dotnet' || x.ecosystem === 'nuget'))) this.emit(`public static readonly object ${id(m.py)} = Dotnet.library(${cs(m.module)});`, m.line);
    for (const r of this.info.records.filter(own)) { this.blank(); this.record(r); }
    for (const f of this.info.funcs.filter(own)) { this.blank(); this.func(f); }
    const consts = this.info.consts.filter(own);
    this.blank();
    for (const k of consts) this.emit(`public static object ${id(k.py)};`, k.line);
    this.emit('public static void Init()');
    this.emit('{');
    this.ind++;
    if (consts.length) {
      this.emit('T.init(FILE, F =>');
      this.emit('{');
      this.ind++;
      for (const k of consts) this.emit(`F.line = ${k.line}; ${id(k.py)} = ${this.x(k.e)};`, k.line);
      this.ind--;
      this.emit('});');
    }
    this.ind--;
    this.emit('}');
    const tests = this.info.tests;
    for (const t of tests) {
      this.blank();
      this.emit(`static void ${id(t.py)}()`, t.line);
      this.emit('{');
      this.ind++;
      this.frameBody(`T.enterFrame(FILE, ${t.line})`, t.body, [], true);
      this.ind--;
      this.emit('}');
    }
    this.blank();
    this.emit('public static readonly (string, System.Action, int)[] THUNDER_TESTS = new (string, System.Action, int)[]');
    this.emit('{');
    for (const t of tests) this.emit(`    (${cs(t.title)}, new System.Action(${id(t.py)}), ${t.line}),`);
    this.emit('};');
    const main = this.p.main ?? [];
    this.blank();
    this.emit('public static void main()');
    this.emit('{');
    if (main.length) {
      this.ind++;
      this.frameBody('T.enterFrame(FILE, 0)', main, [], true);
      this.ind--;
    }
    this.emit('}');
    const head = [
      `// Generated by the Thunder compiler from ${this.source}.`,
      `// A build artifact: change ${this.source.split('/').pop()} and build again, or keep this file and edit it as C#.`,
      '// It needs only .NET and ThunderRuntime.cs (written next to it). "// thunder:N" marks the Thunder line.',
      '#nullable disable',
      '#pragma warning disable CS0162, CS0168, CS0219, CS0472, CS1717, CS8321',
      `namespace ${namespace}`,
      '{',
      '    using Thunder;',
      ...imports.map((m) => `    using static ${namespace}.${classOf(m.module ?? m)};`),
      '',
      `    public static class ${classOf(module)}`,
      '    {',
      `        const string FILE = ${cs(this.source)};`,
      '',
    ];
    return `${head.join('\n')}\n${this.out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '')}\n    }\n}\n`;
  }

  record(r) {
    const fields = r.fields.map((f) => `T.field(${cs(f.py)}, ${cs(r.alts && f.py === 'which' ? 'alternative' : f.type?.k ?? 'any')})`).join(', ');
    const rules = r.rulesToCheck ?? [];
    if (!rules.length) { this.emit(`public static readonly RecordKind ${id(r.py)} = T.recordKind(${cs(r.py)}, new FieldDef[] { ${fields} });`, r.line); return; }
    this.emit(`public static readonly RecordKind ${id(r.py)} = T.recordKind(${cs(r.py)}, new FieldDef[] { ${fields} }, new System.Collections.Generic.Dictionary<string, Rule[]>`, r.line);
    this.emit('{');
    this.ind++;
    const bySubject = new Map();
    for (const rule of rules) { const f = r.fieldMap.get(rule.subject); (bySubject.get(f.py) ?? bySubject.set(f.py, []).get(f.py)).push(rule); }
    for (const [field, rs] of bySubject) {
      this.emit(`[${cs(field)}] = new Rule[]`);
      this.emit('{');
      this.ind++;
      for (const rule of rs) {
        const v = this.fresh('value');
        this.emit(`new Rule(${v} => { var F = T.topFrame(); return ${this.x(rule.rule.cond, { subject: v })}; }, ${cs(rule.text)}, ${rule.line}),`, rule.line);
      }
      this.ind--;
      this.emit('},');
    }
    this.ind--;
    this.emit('});');
  }

  func(f) {
    const params = f.params.map((p) => `object ${id(p.py)}`);
    // Inputs with a default: a call may leave them out (one overload per number of inputs given); a left-out input
    // arrives as T.NOT_GIVEN and is filled in here: a fixed value at once, a kept value inside the call's frame.
    const required = f.params.filter((p) => !p.dflt).length;
    for (let k = required; k < f.params.length; k++) {
      const given = f.params.slice(0, k).map((p) => id(p.py));
      const rest = f.params.slice(k).map(() => 'T.NOT_GIVEN');
      this.emit(`public static object ${id(f.py)}(${params.slice(0, k).join(', ')}) => ${id(f.py)}(${[...given, ...rest].join(', ')});`, f.line);
    }
    this.emit(`public static object ${id(f.py)}(${params.join(', ')})`, f.line);
    this.emit('{');
    this.ind++;
    for (const p of f.params) if (p.dflt && p.dflt.k !== 'name') this.emit(`if (ReferenceEquals(${id(p.py)}, T.NOT_GIVEN)) ${id(p.py)} = ${this.x(p.dflt)};`);
    const pre = [];
    for (const p of f.params) if (p.dflt?.k === 'name') pre.push([`if (ReferenceEquals(${id(p.py)}, T.NOT_GIVEN)) { F.line = ${p.line}; ${id(p.py)} = ${this.x(p.dflt)}; }`, p.line]);
    for (const p of f.params) for (const rule of p.rules ?? []) pre.push([`F.line = ${p.line}; T.never(${this.x(rule.rule.cond, { subject: id(p.py) })}, ${cs(rule.text)}, ${rule.line}, ${id(p.py)});`, p.line]);
    const first = firstLine(f);
    this.frameBody(`T.enterCall(FILE, ${f.line}, ${first ?? -1})`, f.body, pre, false, f.params.map((p) => p.py));
    this.ind--;
    this.emit('}');
  }

  /** A body that runs in its own frame: errors leave with the Thunder line they happened on. */
  frameBody(enter, body, pre, isVoid, params = []) {
    this.emit(`var F = ${enter};`);
    this.emit('try');
    this.emit('{');
    this.ind++;
    const locals = [...this.localsOf(body)].filter((n) => !params.includes(n));
    const unset = markUnset(body, params);
    if (locals.length) this.emit(`object ${locals.map((n) => `${id(n)} = ${unset.has(n) ? 'T.NOT_GIVEN' : 'null'}`).join(', ')};`);
    for (const [code, line] of pre) this.emit(code, line);
    this.block(body, isVoid);
    if (!isVoid) this.emit('return null;');
    this.ind--;
    this.emit('}');
    const e = this.fresh('e');
    this.emit(`catch (System.Exception ${e}) { throw T.fail(${e}); }`);
    this.emit('finally { T.leave(); }');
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
    const globals = new Set([...this.info.consts, ...this.info.funcs, ...this.info.records].map((x) => x.py));
    return [...names].filter((n) => !globals.has(n));
  }

  block(body, isVoid) { for (const s of body) this.stmt(s, isVoid); }

  /** F.line = N; <code>  // thunder:N */
  line(L, code) { this.emit(`F.line = ${L}; ${code}`, L); }

  /** Check a watched name's Never rules on its new value, then store it. */
  assign(s, name, valueCode) {
    if (!s.rules?.length) { this.line(s.line, `${id(name)} = ${valueCode};`); return; }
    const v = this.fresh('new');
    this.line(s.line, `{ object ${v} = ${valueCode};`);
    this.ind++;
    for (const rule of s.rules) this.emit(`T.never(${this.x(rule.rule.cond, { subject: v })}, ${cs(rule.text)}, ${rule.line}, ${v});`, s.line);
    this.emit(`${id(name)} = ${v}; }`, s.line);
    this.ind--;
  }
  rulesAfter(s, name) {
    for (const rule of s.rules ?? []) this.emit(`T.never(${this.x(rule.rule.cond, { subject: id(name) })}, ${cs(rule.text)}, ${rule.line}, ${id(name)});`, s.line);
  }

  /** Code that stores `v` (a name of generated code) into a name, a field, or an entry. */
  storeCode(t, v) {
    if (t.k === 'name') return `${id(t.ref?.py ?? 'unknown')} = ${v};`;
    if (t.k === 'field') return t.static ? `T.setAttr(${this.x(t.obj)}, ${cs(t.py)}, ${v});` : `T.setField(${this.x(t.obj)}, ${cs(t.text)}, ${v});`;
    if (t.k === 'at') {
      const fn = t.objKind === 'list' ? 'T.setItem' : t.objKind === 'map' ? 'T.mapSet' : 'T.setEntry';
      return `${fn}(${this.x(t.obj)}, ${this.x(t.key)}, ${v});`;
    }
    return '';
  }

  stmt(s, isVoid) {
    const L = s.line;
    switch (s.k) {
      case 'say': this.line(L, `T.say(${this.said(s.e)});`); return;
      case 'set': {
        const t = s.target;
        if (t.k === 'name') { this.assign(s, t.ref.py, this.x(s.e)); return; }
        const v = this.fresh('v');
        this.line(L, `{ object ${v} = ${this.x(s.e)}; ${this.storeCode(t, v)} }`);
        return;
      }
      case 'give': this.line(L, isVoid ? 'return;' : `return ${s.e.k === 'nothing' ? 'null' : this.x(s.e)};`); return;
      case 'stop': { const v = this.x(s.e); this.line(L, `throw T.Stop(${this.said(s.e, v)});`); return; }
      case 'if': {
        this.emit(`F.line = ${L};`, L);
        s.branches.forEach((b, k) => {
          this.emit(`${k === 0 ? 'if' : '} else if'} (T.at(F, ${b.line}) && ${this.yn(b.cond)}) {`, b.line);
          this.ind++; this.block(b.body, isVoid); this.ind--;
        });
        if (s.otherwise) { this.emit('} else {'); this.ind++; this.block(s.otherwise, isVoid); this.ind--; }
        this.emit('}');
        return;
      }
      case 'each': {
        const [a, b] = s.vars;
        const it = this.x(s.iter);
        const seq = b ? (s.iterKind === 'map' ? `T.mapItems(${it})` : s.iterKind === 'pairs' ? `T.pyList(${it})` : `T.pairsOf(${it})`) : `T.pyList(${it})`; // a copy taken when the loop starts
        const el = this.fresh('el');
        this.line(L, `foreach (var ${el} in ${seq}) {`);
        this.ind++;
        if (b) {
          const pr = this.fresh('pair');
          this.line(L, `var ${pr} = T.unpack2(${el});`);
          this.assign({ rules: a.rules, line: L }, a.py, `${pr}[0]`);
          this.assign({ rules: b.rules, line: L }, b.py, `${pr}[1]`);
        } else this.assign({ rules: a.rules, line: L }, a.py, el);
        this.block(s.body, isVoid);
        this.ind--;
        this.emit('}');
        return;
      }
      case 'range': {
        const lo = this.fresh('from'), hi = this.fresh('to'), n = this.fresh('n');
        const to = s.to.k === 'num' && s.to.whole ? `T.I(${cs(String(BigInt(s.to.text.replace(/_/g, '')) + 1n))})` : `T.add(${this.x(s.to)}, T.I("1"))`;
        const a = this.fresh('a'), b = this.fresh('b');
        this.line(L, `{ object ${a} = ${this.x(s.from)}, ${b} = ${to}; System.Numerics.BigInteger ${lo} = T.rangeInt(${a}), ${hi} = T.rangeInt(${b});`);
        this.ind++;
        this.emit(`for (System.Numerics.BigInteger ${n} = ${lo}; ${n} < ${hi}; ${n}++) {`);
        this.ind++;
        this.assign({ rules: s.v.rules, line: L }, s.v.py, n);
        this.block(s.body, isVoid);
        this.ind--;
        this.emit('}');
        this.ind--;
        this.emit('}');
        return;
      }
      case 'while':
        this.emit(`while (T.at(F, ${L}) && ${s.until ? `!(${this.yn(s.cond)})` : this.yn(s.cond)}) {`, L);
        this.ind++; this.block(s.body, isVoid); this.ind--;
        this.emit('}');
        return;
      case 'times': {
        const count = this.fresh('count'), k = this.fresh('k');
        this.line(L, `{ System.Numerics.BigInteger ${count} = T.rangeInt(${this.x(s.count)});`);
        this.ind++;
        this.emit(`for (System.Numerics.BigInteger ${k} = 0; ${k} < ${count}; ${k}++) {`);
        this.ind++;
        this.emit(`F.line = ${L};`, L);
        this.block(s.body, isVoid);
        this.ind--;
        this.emit('}');
        this.ind--;
        this.emit('}');
        return;
      }
      case 'expect': this.expect(s); return;
      case 'add': case 'remove': this.addRemove(s); return;
      case 'increase': case 'decrease': {
        const op = s.k === 'increase' ? 'T.add' : 'T.sub';
        if (s.target.k === 'name') { const py = s.target.ref?.py ?? 'unknown'; this.assign(s, py, `${op}(${s.target.maybeUnset ? this.x(s.target) : id(py)}, ${this.x(s.e)})`); return; }
        const v = this.fresh('v');
        this.line(L, `{ object ${v} = ${op}(${this.x(s.target)}, ${this.x(s.e)}); ${this.storeCode(s.target, v)} }`);
        return;
      }
      case 'sort': {
        const it = this.fresh('item');
        const key = s.field ? `T.keyAt(F, ${it} => ${this.fieldGet(it, s.field)})` : 'null';
        this.line(L, `T.sortInPlace(${this.x(s.target)}, ${key}, ${s.desc ? 'true' : 'false'});`);
        return;
      }
      case 'reverse': this.line(L, `T.reverseInPlace(${this.x(s.target)});`); return;
      case 'do': this.line(L, `T.discard(${this.x(s.e)});`); return;
      case 'leave': this.line(L, 'break;'); return;
      case 'skip': this.line(L, 'continue;'); return;
      case 'scoped': {
        const file = this.x(s.e), close = s.lib ? 'Dotnet.closeLibrary' : 'T.closeAfter';
        this.emit('try {', L);
        this.ind++; this.block(s.body, isVoid); this.ind--;
        this.emit(`} catch (System.Exception) {`, L);
        this.emit(`  ${close}(${file}, true); throw;`);
        this.emit(`} finally { ${close}(${file}, false); }`, L);
        return;
      }
      case 'tryFail': {
        this.emit('try {', L);
        this.ind++; this.stmt(s.stmt, isVoid); this.ind--;
        const e = this.fresh('failure');
        this.emit(`} catch (System.Exception ${e}) {`, L);
        this.ind++;
        this.line(L, `${id(s.errPy)} = T.explain(T.asPyErr(${e}));`);
        this.block(s.handler, isVoid);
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
    const head = `object ${v} = ${this.x(s.e)}, ${t} = ${this.x(s.target)};`;
    if (s.guard) {
      // A list a Never rule watches: change a copy, check it, then keep it (the old list stays if refused).
      const n = this.fresh('new');
      const op = s.k === 'add' ? `T.appendTo(${n}, ${v});` : `T.removeFrom(${n}, ${v});`;
      if (isName) {
        this.line(L, `{ ${head} object ${n} = T.copyList(${t}); ${op}`);
        this.ind++;
        for (const rule of s.rules) this.emit(`T.never(${this.x(rule.rule.cond, { subject: n })}, ${cs(rule.text)}, ${rule.line}, ${n});`, L);
        this.emit(`${id(py)} = ${n}; }`, L);
        this.ind--;
        this.rulesAfter(s, py);
      } else this.line(L, `{ ${head} object ${n} = T.copyList(${t}); ${op} ${this.storeCode(s.target, n)} }`);
      return;
    }
    let body;
    if (s.targetKind === 'list') body = s.k === 'add' ? `T.appendTo(${t}, ${v});` : `T.removeFrom(${t}, ${v});`;
    else if (s.targetKind === 'map') body = `T.removeFrom(${t}, ${v});`;
    else if (s.targetKind === 'number') {
      const nv = `${s.k === 'add' ? 'T.add' : 'T.sub'}(${t}, ${v})`;
      if (isName && s.rules?.length) {
        const n = this.fresh('new');
        this.line(L, `{ ${head} object ${n} = ${nv};`);
        this.ind++;
        for (const rule of s.rules) this.emit(`T.never(${this.x(rule.rule.cond, { subject: n })}, ${cs(rule.text)}, ${rule.line}, ${n});`, L);
        this.emit(`${id(py)} = ${n}; }`, L);
        this.ind--;
        this.rulesAfter(s, py);
        return;
      }
      body = isName ? `${id(py)} = ${nv};` : this.storeCode(s.target, nv);
    } else if (s.k === 'add') body = isName ? `${id(py)} = T.addTo(${t}, ${v});` : this.storeCode(s.target, `T.addTo(${t}, ${v})`);
    else body = `T.removeFrom(${t}, ${v});`;
    this.line(L, `{ ${head} ${body} }`);
    if (isName) this.rulesAfter(s, py);
  }

  expect(s) {
    const L = s.line;
    const text = cs((s.raw ?? 'Expect').trim());
    if (s.mode === 'true') { this.line(L, `T.expectTrue(${this.x(s.e)}, ${text});`); return; }
    if (s.mode === 'fail') {
      const m = this.fresh('msg');
      this.line(L, `{ object ${m} = ${s.msg ? this.x(s.msg) : 'null'}; T.expectFailure(() => { T.discard(${this.x(s.e)}); }, ${text}, ${m}); }`);
      return;
    }
    if (s.mode === 'cmp') { this.line(L, `T.expectValue(${this.x(s.e)}, "contains", "contains", ${this.x(s.want)}, ${text});`); return; }
    let c = s.check, negate = false;
    if (c.k === 'not') { negate = true; c = c.e; }
    const OPS = { __proto__: null, '==': 'is', '!=': 'is not', '>=': 'at least', '<=': 'at most', '>': 'more than', '<': 'less than' };
    let op, want = 'null';
    if (c.k === 'cmp') { op = OPS[c.op]; want = this.x(c.r); }
    else if (c.k === 'adj') op = c.adj;
    else if (c.k === 'isNothing') op = c.neg ? 'not nothing' : 'nothing';
    else if (c.k === 'between') { op = 'between'; want = `T.list(${this.x(c.lo)}, ${this.x(c.hi)})`; }
    else if (c.k === 'contains') { op = 'in'; want = this.x(c.l); }
    else op = 'is';
    this.line(L, `T.expectValue(${this.x(s.e)}, ${cs(negate ? `not ${op}` : op)}, ${cs(op)}, ${want}, ${text});`);
  }

  fieldGet(v, field) { return field.dynamic ? `T.getField(${v}, ${cs(field.key)})` : `T.getAttr(${v}, ${cs(field.py)})`; }

  /** A value used as yes/no: checked when the program runs unless it is known to be yes/no. */
  yn(e, ctx = {}) {
    const c = this.x(e, ctx);
    if (KNOWN_BOOL.has(e.k) || (e.k === 'bin' && (e.op === 'and' || e.op === 'or'))) return c;
    if (e.type?.k === 'bool') return `T.B(${c})`;
    return `T.yesNo(${c})`;
  }

  x(e, ctx = {}) {
    const sub = (k) => this.x(k, ctx);
    switch (e.k) {
      case 'num': return e.whole ? `T.I(${cs(String(BigInt(e.text.replace(/_/g, ''))))})` : `T.dec(${cs(e.text)})`;
      case 'money': return `T.money(${cs(e.text)})`;
      case 'percent': return `T.dec(${cs(percentDecimal(e.text))})`;
      case 'bool': return e.v ? 'true' : 'false';
      case 'nothing': case 'hole': return 'null';
      case 'paren': return sub(e.e);
      case 'today': return 'T.today()';
      case 'date': return `T.date(${cs(e.text)})`;
      case 'str': return this.str(e, ctx);
      case 'list': return e.items ? `T.list(${e.items.map(sub).join(', ')})` : 'T.newMap()';
      case 'map': return 'T.newMap()';
      case 'name': {
        const r = e.ref ?? {};
        if (r.kind === 'subject') return ctx.subject ?? 'null';
        if (r.kind === 'elemField') return `T.getAttr(${ctx.item}, ${cs(r.py)})`;
        if (r.kind === 'elemKey') return `T.getField(${ctx.item}, ${cs(r.key)})`;
        if (r.kind === 'elem') return ctx.item;
        const py = r.py ?? e.name.replace(/ /g, '_');
        const name = r.kind === 'const' ? this.global(py) : id(py);
        return e.maybeUnset ? `T.wasSet(${name}, ${cs(r.py)})` : name;
      }
      case 'fn': return `${e.fn === 'openLibrary' ? 'Dotnet' : 'T'}.${e.fn}(${e.args.map(sub).join(', ')})`;
      case 'when': return `(${this.yn(e.cond, ctx)} ? (object)(${sub(e.a)}) : ${sub(e.b)})`;
      case 'funcValue': return `T.makeFunction(${cs(e.id)}, ${cs(e.text)}, ${e.n}, new object[] { ${(e.caps ?? []).map(sub).join(', ')} }, a => ${this.global(e.py)}(${Array.from({ length: (e.caps ?? []).length + e.n }, (_, i) => `a[${i}]`).join(', ')}))`;
      case 'call': return `${this.global(e.py)}(${e.args.map(sub).join(', ')})`;
      // <library>.<name>(…): a call into a .NET type, through the boundary (ThunderDotnet.cs).
      case 'dot': return e.args ? `Dotnet.call(${sub(e.obj)}, ${cs(e.attr)}, new object[] { ${e.args.map(sub).join(', ')} })` : `Dotnet.get(${sub(e.obj)}, ${cs(e.attr)})`;
      case 'new': return `T.newRecord(${this.global(e.py)}${e.fields.map((f) => `, ${cs(f.py)}, ${sub(f.e)}`).join('')})`;
      case 'field': return e.static ? `T.getAttr(${sub(e.obj)}, ${cs(e.py)})` : `T.getField(${sub(e.obj)}, ${cs(e.text)})`;
      case 'at': {
        const fn = e.objKind === 'map' ? 'T.mapGet' : e.objKind === 'list' ? 'T.itemAt' : 'T.entry';
        return `${fn}(${sub(e.obj)}, ${sub(e.key)}${e.dflt ? `, ${sub(e.dflt)}` : ''})`;
      }
      case 'conv': {
        const fn = { __proto__: null, list: 'T.pyList', number: 'T.toNumber', whole: 'T.toWhole', money: 'T.toMoney', text: 'T.show', bool: 'T.toYesNo', date: 'T.toDate' }[e.to];
        return fn ? `${fn}(${sub(e.e)})` : sub(e.e);
      }
      case 'where': {
        const v = this.fresh('item');
        return `T.filter(T.pyIter(${sub(e.list)}), ${v} => T.truthy(${this.x(e.cond, { ...ctx, item: v })}))`;
      }
      case 'from': {
        const inner = e.list.k === 'where' ? e.list : null;
        const v = this.fresh('item');
        const list = `T.pyIter(${sub(inner ? inner.list : e.list)})`;
        const filtered = inner ? `T.filter(${list}, ${v} => T.truthy(${this.x(inner.cond, { ...ctx, item: v })}))` : list;
        const w = this.fresh('item');
        return `T.map(${filtered}, ${w} => ${this.fieldGet(w, e.field)})`;
      }
      case 'sorted': {
        const v = this.fresh(e.mapSort ? 'entry' : 'item');
        if (e.mapSort) return `T.pySort(T.mapItems(${sub(e.list)}), T.keyAt(F, ${v} => T.tupleAt(${v}, ${e.by === 'key' ? 0 : 1})), ${e.desc ? 'true' : 'false'})`;
        return `T.pySort(T.pyList(${sub(e.list)}), T.keyAt(F, ${v} => ${this.fieldGet(v, e.field)}), ${e.desc ? 'true' : 'false'})`;
      }
      case 'op': return `T.applyOp(${cs(e.op)}, ${sub(e.arg)})`;
      case 'round': if (e.mode) return `T.${e.mode === 'down' ? 'roundDown' : 'roundUp'}(${sub(e.e)})`; return `T.roundTo(${sub(e.e)}${e.places ? `, ${sub(e.places)}` : ''})`;
      case 'readFile': return `T.readText(${sub(e.path)})`;
      case 'neg': return `T.neg(${sub(e.e)})`;
      case 'not': return `!${this.yn(e.e, ctx)}`;
      case 'bin': {
        if (e.op === 'and') return `(${this.yn(e.l, ctx)} && ${this.yn(e.r, ctx)})`;
        if (e.op === 'or') return `(${this.yn(e.l, ctx)} || ${this.yn(e.r, ctx)})`;
        const fn = { __proto__: null, '+': 'T.add', '-': 'T.sub', '*': 'T.mul', '/': 'T.divide', div: 'T.intDiv', floordiv: 'T.floorDiv', rem: 'T.remainder' }[e.op]
          ?? (e.op === 'mod' ? (e.l.type?.k === 'whole' && e.r.type?.k === 'whole' ? 'T.intMod' : 'T.modulo') : null);
        return fn ? `${fn}(${sub(e.l)}, ${sub(e.r)})` : 'null';
      }
      case 'cmp': {
        if (e.r.k === 'bool' && (e.op === '==' || e.op === '!=')) return `(${this.yn(e.l, ctx)} ${e.op === '==' ? '==' : '!='} ${sub(e.r)})`;
        return `T.compare(${cs(e.op)}, ${sub(e.l)}, ${sub(e.r)})`;
      }
      case 'between': return `T.between(${sub(e.lo)}, ${sub(e.e)}, () => ${sub(e.hi)})`;
      case 'contains': return `T.isIn(${sub(e.r)}, ${sub(e.l)})`;
      case 'affix': return `T.affix(${sub(e.l)}, ${sub(e.r)}, ${e.end ? 'true' : 'false'})`;
      case 'sortedValues': return `T.pySort(T.pyList(${sub(e.list)}), null, ${e.desc ? 'true' : 'false'})`;
      case 'joined': return `T.joined(${sub(e.list)}, ${sub(e.sep)})`;
      case 'splitAt': return `T.splitAt(${sub(e.text)}, ${sub(e.sep)})`;
      case 'replacing': return `T.replacing(${sub(e.text)}, ${sub(e.from)}, ${sub(e.to)})`;
      case 'adj': {
        if (e.adj === 'empty') return `T.eq(T.pyLen(${sub(e.e)}), T.I("0"))`;
        return `T.compare(${cs({ __proto__: null, positive: '>', negative: '<', zero: '==' }[e.adj])}, ${sub(e.e)}, T.I("0"))`;
      }
      case 'isNothing': return `(${sub(e.e)} ${e.neg ? '!=' : '=='} null)`;
      default: return `null /* not generated: ${e.k} */`;
    }
  }

  /**
   * A value as "say", "Stop with", and a {hole} show it. Only text written in the program is used as it is: a value
   * whose kind says text can still be nothing (a function that ended without Give), and that shows as "nothing".
   */
  said(e, code = this.x(e)) { return e.k === 'str' ? `T.pyStr(${code})` : `T.show(${code})`; }

  /** Text with {holes}: each value shown the Thunder way. */
  str(e, ctx) {
    const parts = e.parts.filter((p) => p !== '').map((p) => {
      if (typeof p === 'string') return cs(p);
      return this.said(p.e, this.x(p.e, ctx));
    });
    if (!parts.length) return '""';
    return parts.length === 1 ? parts[0] : `(${parts.join(' + ')})`;
  }
}
