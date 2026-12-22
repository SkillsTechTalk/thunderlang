// Java, C#, TypeScript, and JavaScript source as one tree: types, classes, functions, steps, and expressions.
// Browser-safe. Used to write a file as typed Python (c-python.mjs), which the Python translator then prints as Thunder.
// What this does not know how to read throws a CParseError with the line, so nothing is ever skipped quietly.

export class CParseError extends Error { constructor(message, line) { super(message); this.line = line; } }

const OPS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '??=', '&&=', '||=', '=>', '->', '::', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '**', '..', '<<', '>>',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}', '&', '|', '^', '@', '#'];
const ESC = { n: '\n', t: '\t', r: '\r', 0: '\0', b: '\b', f: '\f', '\\': '\\', "'": "'", '"': '"', '`': '`', '\n': '' };

export function tokenize(src, lang) {
  const ts = []; let i = 0, line = 1;
  const push = (t, v, o = {}) => ts.push({ t, v, line, at: i, ...o });
  const bad = (m) => { throw new CParseError(m, line); };
  const js = lang === 'typescript' || lang === 'javascript';
  const escaped = () => { // after the backslash
    const c = src[i];
    if (c === 'u' || c === 'x') {
      const m = (src[i + 1] === '{' ? /^\{([0-9a-fA-F]+)\}/ : c === 'x' ? /^([0-9a-fA-F]{2})/ : /^([0-9a-fA-F]{4})/).exec(src.slice(i + 1));
      if (!m) bad('a character code Thunder could not read');
      i += 1 + m[0].length; return String.fromCodePoint(parseInt(m[1], 16));
    }
    i++;
    if (!(c in ESC)) bad(`the escape \\${c}`);
    if (c === '0' && /\d/.test(src[i] ?? '')) bad('an octal escape');
    return ESC[c];
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); const to = e < 0 ? src.length : e + 2; for (; i < to; i++) if (src[i] === '\n') line++; continue; }
    if (lang === 'csharp' && c === '#' && /(^|\n)[ \t]*$/.test(src.slice(0, i))) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*)?(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)/.exec(src.slice(i))[0];
      // (1..3 in C#: the two dots belong to the range.)
      const suffix = /^(?:[uU]?[lL]{1,2}|[fFdDmMnuU])?/.exec(src.slice(i + m.length))[0];
      const hex = /^0[xXbB]/.test(m);
      let text = m.replace(/_/g, '');
      // A JavaScript number is one double, however it is spelled: 1.00 and 1 are the same number and print as 1,
      // 1.50 prints as 1.5, 1e3 as 1000. So the literal is the number JavaScript gives (kept as written when that is
      // not a plain decimal, such as 1e21).
      if (js && !/^0[xXbB]/.test(text) && /[.eE]/.test(text) && !suffix) { const said = String(Number(text)); if (/^\d+(?:\.\d+)?$/.test(said)) text = said; }
      const use = hex && /^[fFdD]$/.test(suffix) ? '' : suffix;
      push('num', hex ? String(BigInt(text)) : text, { whole: hex || (!/[.eE]/.test(text) && !/[fFdDmM]/.test(use)), suffix: use.toLowerCase() });
      i += m.length + use.length; continue;
    }
    if (/[A-Za-z_$]/.test(c) && !(lang === 'csharp' && c === '$' && /^["@]/.test(src[i + 1] ?? ''))) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))[0];
      push('id', m); i += m.length; continue;
    }
    if (src.startsWith('"""', i) && !js) bad('a text block ("""…""")');
    if (c === '"' || (c === "'" && js)) {
      const at = i, l0 = line; let s = ''; i++;
      while (src[i] !== c) { if (i >= src.length || src[i] === '\n') bad('a text that is not closed'); if (src[i] === '\\') { i++; s += escaped(); } else s += src[i++]; }
      i++; ts.push({ t: 'str', v: s, line: l0, at }); continue;
    }
    if (c === "'") {
      const at = i; i++; let s; if (src[i] === '\\') { i++; s = escaped(); } else { s = String.fromCodePoint(src.codePointAt(i)); i += s.length; }
      if (src[i] !== "'") bad('a character that is not closed');
      i++; ts.push({ t: 'chr', v: s, line, at }); continue;
    }
    if ((c === '`' && js) || (lang === 'csharp' && (src.startsWith('$"', i)))) {
      const at = i, l0 = line, close = c === '`' ? '`' : '"', open = c === '`' ? '${' : '{'; i += c === '`' ? 1 : 2;
      const parts = []; let s = '';
      while (src[i] !== close) {
        if (i >= src.length) bad('a text that is not closed');
        if (src[i] === '\n') line++;
        if (src[i] === '\\') { i++; s += escaped(); continue; }
        if (close === '"' && (src.startsWith('{{', i) || src.startsWith('}}', i))) { s += src[i]; i += 2; continue; }
        if (src.startsWith(open, i)) {
          let d = 1, j = i + open.length, q = null;
          for (; j < src.length && d; j++) { const ch = src[j]; if (q) { if (ch === '\\') j++; else if (ch === q) q = null; } else if ('"\'`'.includes(ch)) q = ch; else if (ch === '{') d++; else if (ch === '}') d--; }
          const code = src.slice(i + open.length, j - 1);
          if (s) parts.push(s); s = '';
          parts.push({ code, line }); i = j; continue;
        }
        s += src[i++];
      }
      if (s) parts.push(s);
      i++; ts.push({ t: 'tmpl', v: parts, line: l0, at }); continue;
    }
    if (lang === 'csharp' && (src.startsWith('@"', i) || src.startsWith('$@', i) || src.startsWith('@$', i))) bad('a verbatim text (@"…")');
    if (js && c === '/' && (!ts.length || /^(?:[(,=:[!&|?{};+*%<>~^-]|=>|return|&&|\|\|)$/.test(ts.at(-1).v))) bad('a regular expression');
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) bad(`the character ${c}`);
    push('op', op); i += op.length;
  }
  ts.push({ t: 'end', v: '', line, at: i });
  return ts;
}

const PRIM = { java: new Set(['int', 'long', 'short', 'byte', 'char', 'boolean', 'double', 'float', 'void', 'var']),
  csharp: new Set(['int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'char', 'bool', 'double', 'float', 'decimal', 'string', 'object', 'void', 'var', 'nint']),
  typescript: new Set(), javascript: new Set() };
const MODS = new Set(['public', 'private', 'protected', 'internal', 'static', 'final', 'abstract', 'readonly', 'sealed', 'partial', 'virtual', 'override', 'synchronized', 'transient', 'volatile', 'native', 'strictfp', 'default', 'const', 'async', 'export', 'declare', 'unsafe', 'extern', 'new', 'required', 'ref', 'file']);
const NOT_TYPE = new Set(['return', 'new', 'throw', 'else', 'if', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'this', 'base', 'super', 'null', 'true', 'false', 'try', 'catch', 'finally', 'yield', 'await', 'in', 'is', 'as', 'instanceof', 'typeof', 'delete', 'let', 'const', 'function', 'class', 'assert', 'using', 'goto', 'lock', 'import', 'package', 'default', 'undefined']);
const BIN = [['??'], ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!=', '===', '!=='], ['<', '>', '<=', '>=', 'instanceof', 'is', 'as', 'in'], ['<<', '>>', '>>>'], ['+', '-'], ['*', '/', '%'], ['**']];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=', '**=', '??=', '&&=', '||=']);

export function parseC(src, lang) {
  const p = new Parser(src, lang);
  try { return p.file(); } catch (e) { if (e instanceof CParseError && p.far && p.far.at > p.p.at) throw p.far.e; throw e; }
}

const NOT_A_TYPE = new Set('return new in of else throw case await yield instanceof is as typeof delete void do out ref when and or not'.split(' '));
/** The names a run of tokens gives a value itself: inputs, let x, int n, for (var a of xs), (a, b) => … */
function boundIn(ts, js) {
  const out = new Set(), is = (t, ...vs) => t && (t.t === 'op' || t.t === 'id') && vs.includes(t.v);
  // the names directly inside a bracket that opens at i: (a, b), [p, q], {x, y: z}, (int a, T b)
  const inside = (i) => { let d = 0; for (let k = i; k < ts.length; k++) { if (is(ts[k], '(', '[', '{')) d++; else if (is(ts[k], ')', ']', '}')) { if (!--d) return; } else if (ts[k].t === 'id' && is(ts[k + 1], ',', ')', ']', '}', ':', '=', '?') && !(js && d === 1 && is(ts[k - 1], ':', '|', '&'))) out.add(ts[k].v); } };
  const opens = (k) => { let d = 0; for (; k >= 0; k--) { if (is(ts[k], ')', ']', '}')) d++; else if (is(ts[k], '(', '[', '{') && !--d) return k; } return -1; };
  ts.forEach((t, i) => {
    const b = ts[i - 1], a = ts[i + 1];
    if (is(t, '=>', '->')) { if (b?.t === 'id') out.add(b.v); else if (is(b, ')')) inside(opens(i - 1)); return; }
    if (js && is(t, 'function')) { let k = i; while (k < ts.length && !is(ts[k], '(')) k++; inside(k); return; }
    if (js ? is(t, 'let', 'const', 'var') : is(t, 'var')) { if (is(a, '[', '{', '(')) inside(i + 1); else if (a?.t === 'id') out.add(a.v); return; }
    if (js && is(t, '=>') === false && is(t, ')') && (is(a, '{') || is(a, ':'))) { const o = opens(i), f = ts[o - 1]; if (f?.t === 'id' && !is(f, 'if', 'while', 'for', 'switch', 'catch')) inside(o); return; }
    if (js || t.t !== 'id') { if (js && t.t === 'id' && is(b, ',') && is(a, '=') && out.size) out.add(t.v); return; }
    if (((b?.t === 'id' && !NOT_A_TYPE.has(b.v)) || is(b, '>', ']', '?')) && (is(a, '=', ';', ',', ')', ':', 'in', '->') || !a)) out.add(t.v);
    else if (is(b, ',') && is(a, '=', ';')) out.add(t.v);
  });
  return out;
}
/**
 * The parts at the top level of a file: [{ names, text, line, uses, value, makes }]. `uses` are the names in it that are
 * not fields, methods of something, or its own. A part that cannot be read is passed over (it names nothing).
 */
export function topParts(src, lang) {
  let p; try { p = new Parser(src, lang); } catch (e) { if (!(e instanceof CParseError)) throw e; return []; }
  const parts = [], out = { classes: [], functions: [], values: [], other: [], imports: [] };
  const usesIn = (from, to, mine) => {
    const own = new Set([...mine, ...boundIn(p.ts.slice(from, to), p.js)]);
    const uses = new Set(); for (let i = from; i < to; i++) { const t = p.ts[i], b = p.ts[i - 1], a = p.ts[i + 1]; if (t.t === 'tmpl' || t.parts) for (const m of src.slice(t.at, a?.at ?? src.length).matchAll(/\$?\{([^{}]*)/g)) for (const w of m[1].matchAll(/(?<![\w.])[A-Za-z_]\w*/g)) uses.add(w[0]); if (t.t !== 'id' || own.has(t.v) || (b?.t === 'op' && (b.v === '.' || b.v === '?.')) || (p.js && a?.t === 'op' && a.v === ':' && (b?.v === '{' || b?.v === ','))) continue; uses.add(t.v); } return uses; };
  while (p.p.t !== 'end') {
    const i = p.i, n = [out.classes.length, out.functions.length, out.values.length];
    let read = true; try { p.topLevel(out); } catch (e) { if (!(e instanceof CParseError)) throw e; read = false; }
    if (!read || p.i === i) { // to the end of the line or the block that could not be read
      p.i = i; let d = 0; do { if (['{', '(', '['].some((v) => p.is(v))) d++; else if (['}', ')', ']'].some((v) => p.is(v))) d--; p.i++; } while (p.p.t !== 'end' && (d > 0 || !(p.ts[p.i - 1].v === ';' || p.ts[p.i - 1].v === '}') ));
      parts.push({ names: [], text: '', line: p.ts[i].line, uses: usesIn(i, p.i, new Set()) }); continue;
    }
    const classes = out.classes.slice(n[0]), functions = out.functions.slice(n[1]), values = out.values.slice(n[2]);
    const names = [...classes, ...functions, ...values].map((x) => x.name), own = new Set([...names, ...classes.flatMap((c) => c.methods.map((m) => m.name))]);
    parts.push({ names, text: src.slice(p.ts[i].at, p.p.t === 'end' ? src.length : p.ts[p.i].at).replace(/\s*(?:(?:\/\/[^\n]*|\/\*(?:[^*]|\*(?!\/))*\*\/)\s*)*$/, '').trimEnd(), line: p.ts[i].line, uses: usesIn(i, p.i, own),
      ...(values.length ? { value: true, makes: values.every((v) => v.init?.k === 'lambda' || v.isStatic) } : {}) });
  }
  return parts;
}

class Parser {
  constructor(src, lang, line = 1) {
    this.lang = lang; this.js = lang === 'typescript' || lang === 'javascript'; this.ts = tokenize(src, lang); this.i = 0; this.src = src;
    if (line > 1) for (const t of this.ts) t.line += line - 1;
  }
  get p() { return this.ts[this.i]; }
  at(n = 0) { return this.ts[Math.min(this.i + n, this.ts.length - 1)]; }
  is(v, n = 0) { const t = this.at(n); return (t.t === 'op' || t.t === 'id') && t.v === v; }
  eat(v) { if (this.is(v)) { this.i++; return true; } return false; }
  need(v) { if (!this.eat(v)) this.fail(`expected ${v}, but found ${this.p.v || 'the end'}`); }
  fail(m) { throw new CParseError(m, this.p.line); }
  id() { if (this.p.t !== 'id') this.fail(`expected a name, but found ${this.p.v || 'the end'}`); return this.ts[this.i++].v; }
  /** Try to read something; null, with nothing read, when it is not there. */
  attempt(fn) { const at = this.i, ts = this.ts.slice(); try { return fn(); } catch (e) { if (!(e instanceof CParseError)) throw e; this.miss(e); this.i = at; this.ts = ts; return null; } }
  /** The reading that got furthest says best what could not be read. */
  miss(e) { const at = this.p.at; if (e.message.length > 1 && !/^(?:expected|not a declaration)/.test(e.message) && at >= (this.far?.at ?? -1)) this.far = { at, e }; }
  /** >> closes two type lists: Map<String, List<Integer>> */
  closeAngle() { const t = this.p; if (t.t === 'op' && /^>{2,3}$/.test(t.v)) { this.ts.splice(this.i, 1, { ...t, v: '>' }, { ...t, v: t.v.slice(1) }); } this.need('>'); }

  // ── types: { name, args, dims, nullable } ──
  type() {
    if (this.js) return this.tsType();
    let t;
    if (this.lang === 'csharp' && this.is('(')) {
      this.i++; const items = [], names = [];
      do { items.push(this.type()); names.push(this.p.t === 'id' ? this.id() : null); } while (this.eat(','));
      this.need(')'); if (items.length < 2) this.fail('expected a type'); t = { name: '(tuple)', args: items, names };
    } else {
      if (this.p.t !== 'id' || NOT_TYPE.has(this.p.v)) this.fail('expected a type');
      let name = this.id();
      while (this.is('.') && this.at(1).t === 'id') { this.i++; name = this.id(); } // Map.Entry, System.Collections…
      t = { name, args: [] };
      if (this.is('<')) {
        this.i++;
        if (!this.is('>')) do {
          if (this.eat('?')) { if (this.eat('extends') || this.eat('super')) t.args.push(this.type()); else t.args.push({ name: 'Object', args: [] }); } else t.args.push(this.type());
        } while (this.eat(','));
        this.closeAngle();
      }
    }
    for (;;) {
      if (this.is('[') && this.is(']', 1)) { this.i += 2; t = { name: '[]', args: [t] }; } else if (this.lang === 'csharp' && this.is('[') && this.is(',', 1) && this.is(']', 2)) { this.i += 3; t = { name: '[]', args: [{ name: '[]', args: [t] }], grid: true }; }
      else if (this.lang === 'csharp' && this.is('?') && !this.is('.', 1)) { this.i++; t = { ...t, nullable: true }; } else return t;
    }
  }
  tsType() {
    const parts = []; this.eat('|');
    do { let one = this.tsOne(); while (this.eat('&')) { this.tsOne(); one = { name: '(other)', args: [] }; } parts.push(one); } while (this.eat('|'));
    const rest = parts.filter((p) => !['null', 'undefined'].includes(p.name));
    const t = rest.length === 1 ? rest[0] : rest.length && rest.every((p) => p.literal === rest[0].literal && p.literal) ? { name: rest[0].literal, args: [] } : { name: rest.length ? '(other)' : 'null', args: [] };
    return rest.length < parts.length ? { ...t, nullable: true } : t;
  }
  tsOne() {
    let t;
    if (this.is('(')) {
      const f = this.attempt(() => { const ps = this.params(); this.need('=>'); return { name: '(function)', args: [], params: ps, ret: this.tsType() }; });
      if (f) return f;
      this.i++; t = this.tsType(); this.need(')');
    } else if (this.eat('[')) { const items = []; while (!this.is(']')) { if (this.p.t === 'id' && this.is(':', 1)) this.i += 2; items.push(this.tsType()); if (!this.eat(',')) break; } this.need(']'); t = { name: '(tuple)', args: items, names: [] }; }
    else if (this.is('{')) t = { name: '(shape)', args: [], fields: this.shape() };
    else if (this.p.t === 'str') { this.i++; t = { name: 'string', args: [], literal: 'string' }; }
    else if (this.p.t === 'num') { this.i++; t = { name: 'number', args: [], literal: 'number' }; }
    else {
      if (this.eat('readonly')) return this.tsOne();
      let name = this.id(); if (name === 'typeof' || name === 'keyof') this.fail(`the type ${name}`);
      while (this.is('.') && this.at(1).t === 'id') { this.i++; name = this.id(); }
      t = { name, args: [] };
      if (this.eat('<')) { do t.args.push(this.tsType()); while (this.eat(',')); this.closeAngle(); }
    }
    while (this.is('[') && this.is(']', 1) && this.p.line === this.ts[this.i - 1].line) { this.i += 2; t = { name: '[]', args: [t] }; }
    return t;
  }
  shape() {
    const fields = []; this.need('{');
    while (!this.is('}')) {
      this.eat('readonly'); if (this.p.t !== 'id') this.fail('this shape of object');
      const line = this.p.line, name = this.id(), opt = this.eat('?');
      if (this.is('(')) this.fail('a method in a shape'); this.need(':');
      const type = this.tsType(); fields.push({ name, type: opt ? { ...type, nullable: true } : type, line, init: null });
      if (!this.eat(';')) this.eat(',');
    }
    this.need('}'); return fields;
  }

  // ── the file ──
  file() {
    const out = { classes: [], functions: [], values: [], other: [], imports: [] };
    while (this.p.t !== 'end') this.topLevel(out);
    return out;
  }
  skipToSemi() { while (!this.is(';') && this.p.t !== 'end') this.i++; this.eat(';'); }
  topLevel(out) {
    const start = this.i, line = this.p.line;
    if (this.eat(';')) return;
    if (this.js) {
      if (this.is('import')) { const l0 = this.p.line; this.i++; while (this.p.t !== 'end' && !this.is(';') && !(this.p.line > l0 && this.ts[this.i - 1].t === 'str')) this.i++; this.eat(';'); return; }
      while (this.is('export') || this.is('default') || this.is('declare')) this.i++;
      if (this.eat('{')) { while (!this.eat('}')) this.i++; this.eat(';'); return; } // export { a, b }
      if (this.is('class') || (this.is('abstract') && this.is('class', 1))) { this.eat('abstract'); out.classes.push(this.klass([])); return; }
      if (this.is('interface') && this.at(1).t === 'id') { this.i++; const name = this.id(); const gen = this.generics(); if (this.is('extends')) this.fail('an interface that builds on another one'); const sh = this.attempt(() => this.shape()); if (!sh) { this.skipGroup('{', '}'); out.classes.push({ name, kind: 'interface', line, fields: [], methods: [], classes: [], bases: [], generics: gen }); } else out.classes.push({ name, kind: 'shape', line, fields: sh, methods: [], classes: [], generics: gen }); this.eat(';'); return; }
      if (this.is('type') && this.at(1).t === 'id' && (this.is('=', 2) || this.is('<', 2))) { this.i++; const name = this.id(), gen = this.generics(); this.need('='); const type = this.tsType(); if (gen.length) type.gen = gen; this.eat(';'); if (type.name === '(shape)') out.classes.push({ name, kind: 'shape', line, fields: type.fields, methods: [], classes: [] }); else (out.aliases ??= new Map()).set(name, type); return; }
      if (this.is('function') || (this.is('async') && this.is('function', 1))) { out.functions.push(this.func()); return; }
      const s = this.statement();
      if (s.k === 'localFunc') out.functions.push({ ...s.fn, line });
      else if (s.k === 'decl' && s.vars.every((v) => v.init && typeof v.target === 'string')) for (const v of s.vars) out.values.push({ ...v, name: v.target, line, changes: !s.fixed });
      else if (s.k !== 'empty') out.other.push({ line, s });
      return;
    }
    if (['package', 'import', 'using'].includes(this.p.v) && this.p.t === 'id') { this.skipToSemi(); return; }
    if (this.eat('namespace')) { this.id(); while (this.eat('.')) this.id(); if (this.eat(';')) return; this.need('{'); while (!this.eat('}')) this.topLevel(out); return; }
    const mods = this.modifiers();
    if (this.isClass()) { out.classes.push(this.klass(mods)); return; }
    // C# top-level functions and steps, and Java written without a class (a lesson sample).
    this.i = start; this.modifiers();
    const m = this.attempt(() => this.member('', mods));
    if (m?.body !== undefined && m.k === 'method') { out.functions.push(m); return; }
    if (m?.k === 'field' && (mods.includes('static') || mods.includes('final') || mods.includes('const'))) { for (const f of m.fields) out.values.push({ ...f, changes: !mods.includes('final') && !mods.includes('const') }); return; }
    this.i = start;
    const s = this.statement();
    if (s.k === 'localFunc') out.functions.push({ ...s.fn, line }); else if (s.k !== 'empty') out.other.push({ line, s });
  }
  isClass() { return (this.is('class') || this.is('interface') || this.is('enum') || this.is('struct') || (this.is('record') && this.at(1).t === 'id' && (this.is('(', 2) || this.is('struct', 1) || this.is('class', 1) || this.is('{', 2) || this.is('<', 2)))) && this.at(1).t === 'id'; }
  modifiers() {
    const mods = [];
    for (;;) {
      if (this.is('@') && this.at(1).t === 'id' && !this.is('interface', 1)) { this.i += 2; while (this.eat('.')) this.id(); if (this.is('(')) this.skipGroup('(', ')'); mods.push('@'); continue; }
      if (this.lang === 'csharp' && this.is('[') && this.at(1).t === 'id' && !mods.length) { this.skipGroup('[', ']'); mods.push('@'); continue; }
      if (this.p.t === 'id' && MODS.has(this.p.v) && !(this.p.v === 'new' && !mods.length) && !(this.js && (this.is('(', 1) || this.is(':', 1) || this.is('=', 1)))) { mods.push(this.p.v); this.i++; continue; }
      return mods;
    }
  }
  skipGroup(a, b) { this.need(a); let d = 1; while (d) { if (this.p.t === 'end') this.fail(`expected ${b}`); if (this.is(a)) d++; if (this.is(b)) d--; this.i++; } }
  klass(mods) {
    const line = this.p.line, kind = this.id(), struct = kind === 'struct' || (kind === 'record' && this.is('struct')); if (kind === 'record' && (this.is('struct') || this.is('class'))) this.i++;
    const name = this.id(), c = { name, kind, line, ...(struct ? { struct } : {}), fields: [], methods: [], classes: [], bases: [], mods, refuse: null, generics: [] };
    if (this.eat('<')) { do { c.generics.push(this.id()); if (this.eat('extends') || this.eat('super')) { this.type(); while (this.eat('&')) this.type(); } } while (this.eat(',')); this.closeAngle(); }
    if (kind === 'enum') { c.refuse = 'an enum'; this.skipGroup('{', '}'); return c; }
    if (this.is('(')) c.params = this.params(); // record Pair(int a, int b), or a C# primary constructor
    if (this.eat('extends') || this.eat(':')) do c.bases.push(this.type().name); while (this.eat(','));
    if (this.eat('implements')) do c.bases.push(this.type().name); while (this.eat(','));
    while (this.eat('where')) { this.id(); this.need(':'); do { if (this.eat('new')) { this.need('('); this.need(')'); } else this.type(); } while (this.eat(',')); }
    if (this.eat(';')) return c;
    this.need('{');
    while (!this.eat('}')) {
      if (this.eat(';')) continue;
      const m0 = this.modifiers(), l = this.p.line;
      if (this.isClass()) { c.classes.push(this.klass(m0)); continue; }
      if (this.is('{')) { c.refuse ??= 'a block of steps in a class body'; this.skipGroup('{', '}'); continue; }
      const m = this.member(name, m0);
      if (m.k === 'field') c.fields.push(...m.fields); else {
        const kept = m.ctor ? m.params.filter((p) => p.keeps) : [];
        for (const p of kept) c.fields.push({ name: p.name, type: p.type, init: null, isStatic: false, fixed: false, line: p.line });
        if (kept.length && m.body) m.body = { ...m.body, body: [...kept.map((p) => ({ k: 'expr', line: p.line, e: { k: 'assign', op: '=', target: { k: 'member', o: { k: 'name', v: 'this', line: p.line }, name: p.name, line: p.line }, value: { k: 'name', v: p.name, line: p.line }, line: p.line } })), ...m.body.body] };
        c.methods.push({ ...m, line: m.line ?? l });
      }
    }
    this.eat(';');
    return c;
  }
  params() {
    const ps = []; this.need('(');
    while (!this.is(')')) {
      const keeps = this.modifiers().some((m) => ['public', 'private', 'protected', 'readonly'].includes(m)) && this.js;
      if (['out', 'ref', 'in'].includes(this.p.v) && !this.js && this.at(1).t === 'id') this.fail(`a ${this.p.v} input`);
      if (this.is('this') && !this.js) this.i++;
      const line = this.p.line;
      if (this.js) {
        if (this.eat('...')) { const l1 = this.p.line, name = this.id(); ps.push({ name, type: this.eat(':') ? this.tsType() : null, dflt: null, rest: true, line: l1 }); continue; }
        if (this.is('[')) { const parts = this.attempt(() => { this.i++; const ns = []; do ns.push(this.is(',') || this.is(']') ? null : this.id()); while (this.eat(',')); this.need(']'); return ns; }); if (parts) { const type = this.eat(':') ? this.tsType() : null; ps.push({ name: '$parts', parts, type, dflt: null, line }); if (!this.eat(',')) break; continue; } }
        if (!(this.p.t === 'id')) this.fail('an input that is taken apart');
        const name = this.id(), opt = this.eat('?'); let type = this.eat(':') ? this.tsType() : null; if (opt && type) type = { ...type, nullable: true };
        ps.push({ name, type, dflt: this.eat('=') ? this.assignExpr() : opt ? { k: 'null', line } : null, line, ...(keeps ? { keeps } : {}) });
      } else {
        const many = this.eat('params');
        const type = this.type(); if (this.eat('...')) { ps.push({ name: this.id(), type: { name: '[]', args: [type] }, dflt: null, rest: true, line }); continue; }
        const name = this.id(); let t2 = type; while (this.is('[') && this.is(']', 1)) { this.i += 2; t2 = { name: '[]', args: [t2] }; }
        ps.push({ name, type: t2, dflt: this.eat('=') ? this.assignExpr() : null, line, ...(many ? { rest: true } : {}) });
      }
      if (!this.eat(',')) break;
    }
    this.need(')'); return ps;
  }
  generics() { const out = []; if (this.eat('<')) { do { out.push(this.id()); if (this.eat('extends') || this.eat('super')) { this.type(); while (this.eat('&')) this.type(); } } while (this.eat(',')); this.closeAngle(); } return out; }
  member(cls, mods) {
    const line = this.p.line, isStatic = mods.includes('static') || mods.includes('const');
    if (this.js) {
      if ((this.is('get') || this.is('set')) && this.at(1).t === 'id' && this.is('(', 2)) { const g = this.id(); if (g === 'set') this.fail('a setter'); const name = this.id(); const params = this.params(), ret = this.eat(':') ? this.tsType() : null; return { k: 'method', name, params, ret, isStatic, body: this.block(), line, property: true }; }
      this.eat('#'); const name = this.id();
      if (this.is('(') || this.is('<')) { const gen = this.generics(), params = this.params(), ret = this.eat(':') ? this.tsType() : null; const body = this.is('{') ? this.block() : (this.eat(';'), null); return { k: 'method', name, ctor: name === 'constructor', params, ret, isStatic, body, line, generics: gen, mods }; }
      const opt = this.eat('?') || this.eat('!'); const type = this.eat(':') ? this.tsType() : null, init = this.eat('=') ? this.assignExpr() : null; this.eat(';');
      return { k: 'field', fields: [{ name, type: opt && type ? { ...type, nullable: true } : type, init, isStatic, fixed: mods.includes('readonly'), line }] };
    }
    const gen = this.generics();
    if (this.p.v === cls && this.is('(', 1)) { this.i++; const params = this.params(); if (this.eat('throws')) do this.type(); while (this.eat(',')); if (this.is(':')) this.fail('a constructor that calls another one first'); return { k: 'method', name: cls, ctor: true, params, ret: null, isStatic: false, body: this.bodyOrArrow(), line, mods }; }
    const type = this.type(); if (this.is('operator') || this.is('this')) this.fail('an operator or an indexer of a class');
    let name = this.id();
    if (this.is('<') || this.is('(')) {
      gen.push(...this.generics()); const params = this.params(); if (this.eat('throws')) do this.type(); while (this.eat(','));
      while (this.eat('where')) { this.id(); this.need(':'); do this.type(); while (this.eat(',')); }
      const body = this.eat(';') ? null : this.bodyOrArrow(type.name === 'void');
      return { k: 'method', name, params, ret: type, isStatic, body, line, generics: gen, mods };
    }
    if (this.lang === 'csharp' && this.is('=>')) { this.i++; const e = this.expr(); this.need(';'); return { k: 'method', name, params: [], ret: type, isStatic, body: { k: 'block', body: [{ k: 'return', e, line }], line }, line, property: true, mods }; }
    if (this.lang === 'csharp' && this.is('{')) {
      // A property: { get; set; } is a field; { get { … } } is worked out.
      const at = this.i; this.i++; let auto = true, body = null;
      while (!this.eat('}')) { this.modifiers(); const w = this.id(); if (w === 'init') { this.need(';'); continue; } if (this.eat(';')) continue; auto = false; const b = this.bodyOrArrow(); if (w === 'get') body = b; else this.fail('a setter with steps of its own'); }
      if (!auto) { void at; return { k: 'method', name, params: [], ret: type, isStatic, body, line, property: true, mods }; }
      const init = this.eat('=') ? this.initializer() : null; if (init) this.need(';');
      return { k: 'field', fields: [{ name, type, init, isStatic, fixed: false, line }] };
    }
    const fields = [];
    for (;;) {
      let t = type; while (this.is('[') && this.is(']', 1)) { this.i += 2; t = { name: '[]', args: [t] }; }
      fields.push({ name, type: t, init: this.eat('=') ? this.initializer() : null, isStatic, fixed: mods.includes('final') || mods.includes('const') || mods.includes('readonly'), line });
      if (!this.eat(',')) break; name = this.id();
    }
    this.need(';');
    return { k: 'field', fields };
  }
  bodyOrArrow(isVoid = false) { const line = this.p.line; if (this.eat('=>')) { const e = this.expr(); this.need(';'); return { k: 'block', body: [isVoid ? { k: 'expr', e, line } : { k: 'return', e, line }], line }; } return this.block(); }
  func() {
    const line = this.p.line; if (this.eat('async')) this.fail('an async function'); this.need('function'); if (this.is('*')) this.fail('a function that gives values one at a time (function*)');
    const name = this.id(), generics = this.generics(), params = this.params(); let ret = null;
    if (this.eat(':')) ret = this.tsType();
    return { k: 'method', name, params, ret, isStatic: true, generics, body: this.is('{') ? this.block() : (this.eat(';'), null), line, mods: [] };
  }

  // ── steps ──
  block() { const line = this.p.line; this.need('{'); const body = []; while (!this.eat('}')) { if (this.p.t === 'end') this.fail('expected }'); body.push(this.oneStep()); } return { k: 'block', body, line }; }
  /** A step, or the reason it could not be read: the steps after it are still read. */
  oneStep() {
    const at = this.i, ts = this.ts.slice(), line = this.p.line, far = this.far; this.far = null;
    try { const s = this.statement(); this.far = far; return s; } catch (e) {
      if (!(e instanceof CParseError)) throw e;
      const why = this.far && this.far.at > this.p.at ? this.far.e : e; this.far = far; this.i = at; this.ts = ts;
      let d = 0;
      for (; this.p.t !== 'end'; this.i++) {
        const t = this.p; if (t.t !== 'op') { if (this.js && !d && this.i > at && t.line > this.ts[this.i - 1].line && !/^[-+*\/%=<>&|?:,.([]$/.test(this.ts[this.i - 1].v)) break; continue; }
        if ('([{'.includes(t.v)) d++; else if (')]}'.includes(t.v)) { if (!d) break; d--; if (!d && t.v === '}' && !this.is(';', 1) && !this.is(')', 1) && !['else', 'catch', 'finally'].includes(this.at(1).v) && !this.is('.', 1) && !this.is(',', 1)) { this.i++; break; } } else if (t.v === ';' && !d) { this.i++; break; }
      }
      if (this.i === at) throw why;
      return { k: 'bad', why: why.message, line: why.line ?? line };
    }
  }
  semi() { if (this.eat(';')) return; if (this.js && (this.is('}') || this.p.t === 'end' || this.p.line > this.ts[this.i - 1].line)) return; this.fail(`expected ;, but found ${this.p.v || 'the end'}`); }
  initializer() { return !this.js && this.is('{') ? this.braceList() : this.expr(); }
  braceList() { const line = this.p.line, items = []; this.need('{'); while (!this.is('}')) { items.push(this.initializer()); if (!this.eat(',')) break; } this.need('}'); return { k: 'list', items, line, braces: true }; }
  declarators(type, fixed, line) {
    const vars = [];
    do {
      const name = this.id(); let t = type; while (this.is('[') && this.is(']', 1)) { this.i += 2; t = { name: '[]', args: [t] }; }
      vars.push({ target: name, type: t, init: this.eat('=') ? this.initializer() : null });
    } while (this.eat(','));
    return { k: 'decl', vars, fixed, line };
  }
  /** let x = 1, [a, b] = pair, { p } = thing */
  letVars(line) {
    const fixed = this.id() === 'const', vars = [];
    do {
      let target;
      if (this.eat('[')) { target = []; while (!this.is(']')) { if (this.is(',')) { target.push(null); this.i++; continue; } target.push(this.is('[') ? this.fail('names taken apart twice') : this.id()); if (!this.eat(',')) break; } this.need(']'); }
      else if (this.is('{')) this.fail('an object taken apart into names'); else target = this.id();
      this.eat('!'); const type = this.eat(':') ? this.tsType() : null;
      vars.push({ target, type, init: this.eat('=') ? this.assignExpr() : null });
    } while (this.eat(','));
    return { k: 'decl', vars, fixed, line };
  }
  isLet() { return this.js && (this.is('let') || this.is('const') || this.is('var')) && (this.at(1).t === 'id' || this.is('[', 1) || this.is('{', 1)); }
  statement() {
    const line = this.p.line, t = this.p;
    if (this.is('{')) return this.block();
    if (this.eat(';')) return { k: 'empty', line };
    if (t.t === 'id') {
      if (this.is(':', 1) && !this.js && t.v !== 'default') this.fail('a labeled loop');
      if (this.js && this.is(':', 1) && (this.is('for', 2) || this.is('while', 2))) this.fail('a labeled loop');
      switch (t.v) {
        case 'if': { this.i++; this.need('('); const test = this.expr(); this.need(')'); const then = this.statement(); return { k: 'if', test, then, else: this.eat('else') ? this.statement() : null, line }; }
        case 'while': { this.i++; this.need('('); const test = this.expr(); this.need(')'); return { k: 'while', test, body: this.statement(), line }; }
        case 'do': { this.i++; const body = this.statement(); this.need('while'); this.need('('); const test = this.expr(); this.need(')'); this.semi(); return { k: 'do', test, body, line }; }
        case 'for': return this.forLoop();
        case 'foreach': { this.i++; this.need('('); const l = this.eachHead(); this.need(')'); return { k: 'each', ...l, body: this.statement(), line }; }
        case 'return': { this.i++; const e = this.is(';') || this.is('}') || (this.js && this.p.line > line) ? null : this.expr(); this.semi(); return { k: 'return', e, line }; }
        case 'break': case 'continue': { this.i++; if (this.p.t === 'id' && this.p.line === line) this.fail(`${t.v} to a label`); this.semi(); return { k: t.v, line }; }
        case 'throw': { this.i++; const e = this.expr(); this.semi(); return { k: 'throw', e, line }; }
        case 'switch': { const s = this.attempt(() => this.switchSteps()); if (s) return s; break; }
        case 'try': case 'lock': case 'synchronized': this.fail(`a ${t.v} block`); break;
        case 'yield': if (!this.is('.', 1) && !this.is('=', 1)) this.fail('a function that gives values one at a time (yield)'); break;
        case 'assert': this.fail('an assert'); break;
        case 'function': return { k: 'localFunc', fn: this.func(), line };
        case 'final': if (!this.js) { this.i++; return this.statement(); } break;
        case 'class': case 'record': case 'interface': case 'enum': if (this.isClass()) this.fail(`a ${t.v} written inside a function`); break;
        default:
      }
      if (this.isLet()) {
        const s = this.letVars(line); this.semi();
        // const visit = (x) => …: a function of its own.
        if (s.vars.length === 1 && s.vars[0].init?.k === 'lambda' && typeof s.vars[0].target === 'string') return { k: 'localFunc', line, fn: this.lambdaFunc(s.vars[0], line) };
        return s;
      }
      if (!this.js) {
        const d = this.attempt(() => {
          const isConst = this.eat('const'), gen = this.is('static') ? (this.i++, []) : []; void gen;
          const type = this.type(); if (this.p.t !== 'id' || NOT_TYPE.has(this.p.v)) this.fail('not a declaration');
          if (this.is('(', 1) || (this.lang === 'csharp' && this.is('<', 1))) { if (this.lang !== 'csharp') this.fail('not a declaration'); const name = this.id(), g = this.generics(), params = this.params(); return { k: 'localFunc', line, fn: { k: 'method', name, params, ret: type, isStatic: true, generics: g, body: this.bodyOrArrow(type.name === 'void'), line, mods: [] } }; }
          if (!['=', ';', ',', '[', ':'].includes(this.at(1).v)) this.fail('not a declaration');
          const s = this.declarators(type, isConst, line); this.need(';'); return s;
        });
        if (d) {
          if (d.k === 'decl' && d.vars.length === 1 && d.vars[0].init?.k === 'lambda' && this.lang === 'csharp') return { k: 'localFunc', line, fn: this.lambdaFunc(d.vars[0], line) };
          return d;
        }
        // (a, b) = (b, a) and var (a, b) = pair
        if (this.lang === 'csharp' && this.is('var') && this.is('(', 1)) { this.i += 2; const target = []; do target.push(this.id()); while (this.eat(',')); this.need(')'); this.need('='); const init = this.expr(); this.semi(); return { k: 'decl', vars: [{ target, type: null, init }], line }; }
      }
    }
    if (this.lang === 'csharp' && this.is('(')) {
      const g = this.attempt(() => { const type = this.type(); if (this.p.t !== 'id' || !['=', ';'].includes(this.at(1).v)) this.fail('not a declaration'); const s = this.declarators(type, false, line); this.need(';'); return s; });
      if (g) return g;
      const d = this.attempt(() => { this.need('('); const target = [], types = []; do { types.push(this.type()); target.push(this.id()); } while (this.eat(',')); this.need(')'); this.need('='); const init = this.expr(); this.semi(); return { k: 'decl', vars: [{ target, types, type: null, init }], line }; });
      if (d) return d;
    }
    const e = this.expr(); this.semi();
    return { k: 'expr', e, line };
  }
  lambdaFunc(v, line) {
    const f = v.init, ft = v.type?.name === '(function)' ? v.type : null;
    const body = f.body.k === 'block' ? f.body : { k: 'block', body: [(f.ret ?? ft?.ret)?.name === 'void' ? { k: 'expr', e: f.body, line: f.line } : { k: 'return', e: f.body, line: f.line }], line: f.line };
    let ret = f.ret ?? ft?.ret ?? null; const params = f.params.map((p, i) => ({ ...p, type: p.type ?? ft?.params[i]?.type ?? null }));
    if (v.type && /^(Func|Action|Predicate|Comparison)$/.test(v.type.name)) { params.forEach((p, i) => { p.type ??= v.type.args[v.type.name === 'Comparison' ? 0 : i] ?? null; }); if (v.type.name === 'Predicate') ret ??= { name: 'bool', args: [] }; if (v.type.name === 'Comparison') ret ??= { name: 'int', args: [] }; if (v.type.name === 'Func') ret ??= v.type.args.at(-1); if (v.type.name === 'Action') { ret = { name: 'void', args: [] }; if (f.body.k !== 'block') body.body[0] = { k: 'expr', e: f.body, line: f.line }; } }
    return { k: 'method', name: v.target, params, ret, isStatic: true, generics: [], body, line, mods: [] };
  }
  eachHead() {
    if (this.js) {
      if (!this.isLet()) this.fail('a loop over a name made before it');
      this.i++; let target; if (this.eat('[')) { target = []; do target.push(this.is(',') || this.is(']') ? null : this.eat('[') ? (() => { const t = []; do t.push(this.id()); while (this.eat(',')); this.need(']'); return t; })() : this.id()); while (this.eat(',')); this.need(']'); } else target = this.id();
      if (this.is('in')) this.fail('for … in (goes through the keys as text)'); this.need('of'); return { target, type: null, iter: this.expr() };
    }
    if (this.lang === 'csharp' && ((this.is('var') && this.is('(', 1)) || this.is('('))) { const typed = this.is('('); this.eat('var'); this.need('('); const target = []; do { if (typed) this.type(); target.push(this.id()); } while (this.eat(',')); this.need(')'); this.need('in'); return { target, type: null, iter: this.expr() }; }
    this.eat('final'); const type = this.type(), target = this.id(); if (!this.eat(this.lang === 'csharp' ? 'in' : ':')) this.fail('expected what the loop goes through'); return { target, type, iter: this.expr() };
  }
  forLoop() {
    const line = this.p.line; this.need('for'); if (this.is('await')) this.fail('for await'); this.need('(');
    if (this.lang !== 'csharp') { const each = this.attempt(() => this.eachHeadOnly()); if (each) return { k: 'each', ...each, body: this.statement(), line }; }
    let init = [];
    if (!this.is(';')) {
      const l0 = this.p.line;
      if (this.isLet()) init = [this.letVars(l0)];
      else { const d = this.js ? null : this.attempt(() => { const type = this.type(); if (this.p.t !== 'id') this.fail('x'); const s = this.declarators(type, false, l0); if (!this.is(';')) this.fail('x'); return s; }); if (d) init = [d]; else do init.push({ k: 'expr', e: this.assignExpr(), line: l0 }); while (this.eat(',')); }
    }
    this.need(';'); const test = this.is(';') ? null : this.expr(); this.need(';');
    const update = []; if (!this.is(')')) do update.push({ k: 'expr', e: this.assignExpr(), line: this.p.line }); while (this.eat(','));
    this.need(')'); return { k: 'for', init, test, update, body: this.statement(), line };
  }
  eachHeadOnly() { const h = this.eachHead(); this.need(')'); return h; }
  /** switch (x) { case 1: … break; case 2 -> …; default: … }: each case with its values and its steps. */
  switchSteps() {
    const line = this.p.line; this.need('switch'); this.need('('); const subject = this.expr(); this.need(')'); this.need('{');
    const cases = [];
    while (!this.eat('}')) {
      let values = []; const l = this.p.line; let arrow = false;
      for (;;) {
        if (this.eat('default')) values = null; else { this.need('case'); do { const v = this.cond(); values?.push(v); } while (this.eat(',')); if (this.is('when')) this.fail('a case with a condition (when)'); }
        if (this.eat('->')) { arrow = true; break; } this.need(':');
        if (!this.is('case') && !this.is('default')) break;
      }
      const body = [];
      if (arrow) { if (this.is('{')) body.push(this.block()); else if (this.is('throw')) body.push(this.statement()); else { const e = this.expr(); this.need(';'); body.push({ k: 'expr', e, line: l }); } }
      else while (!this.is('case') && !this.is('default') && !this.is('}')) body.push(this.statement());
      cases.push({ values, body, line: l, arrow });
    }
    return { k: 'switch', subject, cases, line };
  }

  // ── expressions ──
  expr() { const e = this.assignExpr(); if (this.js && this.is(',') && this.commaOk) this.fail('several values separated by commas'); return e; }
  assignExpr() {
    const line = this.p.line, l = this.lambda() ?? this.cond();
    if (this.p.t === 'op' && ASSIGN.has(this.p.v)) { const op = this.ts[this.i++].v; return { k: 'assign', op, target: l, value: !this.js && this.is('{') ? this.braceList() : this.assignExpr(), line }; }
    return l;
  }
  lambda() {
    const line = this.p.line, arrow = this.lang === 'java' ? '->' : '=>';
    if (this.is('async') && this.js) this.fail('an async function');
    if (this.p.t === 'id' && this.is(arrow, 1)) { const name = this.id(); this.i++; return this.lambdaBody([{ name, type: null }], null, line); }
    if (!this.is('(')) return null;
    // Only when the matching ) is followed by the arrow.
    let d = 0, j = this.i; for (; j < this.ts.length; j++) { const t = this.ts[j]; if (t.t === 'op' && '([{'.includes(t.v) && t.v.length === 1) d++; if (t.t === 'op' && ')]}'.includes(t.v) && t.v.length === 1 && --d === 0) break; }
    const n = this.ts[j + 1]; if (!n || !(n.v === arrow || (this.js && n.v === ':'))) return null;
    return this.attempt(() => {
      let params;
      if (this.js) params = this.params(); else params = this.attempt(() => { const ps = this.params(); if (!this.is(arrow)) this.fail('x'); return ps; }) ?? (() => { this.need('('); const ps = []; while (!this.is(')')) { ps.push({ name: this.id(), type: null }); if (!this.eat(',')) break; } this.need(')'); return ps; })();
      const ret = this.js && this.eat(':') ? this.tsType() : null; this.need(arrow); return this.lambdaBody(params, ret, line);
    });
  }
  lambdaBody(params, ret, line) { return { k: 'lambda', params, ret, body: this.is('{') ? this.block() : this.assignExpr(), line }; }
  cond() {
    const line = this.p.line, test = this.bin(0);
    if (this.is('switch') && this.lang === 'csharp') return this.switchValue(test, line);
    if (!this.eat('?')) return test;
    const then = this.lambda() ?? this.assignExpr(); this.need(':'); return { k: 'cond', test, then, else: this.lambda() ?? this.assignExpr(), line };
  }
  /** C#: x switch { 1 => "a", _ => "b" } */
  switchValue(subject, line) {
    this.need('switch'); this.need('{'); const cases = [];
    while (!this.is('}')) { const l = this.p.line; let values = []; if (this.is('_')) { this.i++; values = null; } else do values.push(this.bin(4)); while (this.eat('or')); if (this.is('when')) this.fail('a case with a condition (when)'); this.need('=>'); cases.push({ values, value: this.assignExpr(), line: l }); if (!this.eat(',')) break; }
    this.need('}'); return { k: 'switchValue', subject, cases, line };
  }
  bin(n) {
    if (n === BIN.length) return this.unary();
    let l = this.bin(n + 1);
    for (;;) {
      const t = this.p, op = t.v;
      if (!((t.t === 'op' || ['instanceof', 'is', 'as', 'in'].includes(op)) && BIN[n].includes(op))) return l;
      if (['is', 'as', 'instanceof', 'in'].includes(op)) {
        if (t.t !== 'id' || (op === 'in' && !this.js) || (op === 'is' && this.lang !== 'csharp')) return l;
        this.i++;
        if (op === 'is') { const neg = this.eat('not'); if (this.eat('null')) { l = { k: 'bin', op: neg ? '!=' : '==', l, r: { k: 'null', line: t.line }, line: t.line }; continue; } 
          if (this.is('{')) { // { } found, { Keys.Count: >= 2 }
            this.i++; const tests = [];
            while (!this.is('}')) { let e = l; do e = { k: 'member', o: e, name: this.id(), line: t.line }; while (this.eat('.')); this.need(':'); const rel = ['<', '>', '<=', '>='].includes(this.p.v) ? this.at().v : null; if (rel) this.i++; tests.push({ k: 'bin', op: rel ?? '==', l: e, r: this.bin(8), line: t.line }); if (!this.eat(',')) break; }
            this.need('}'); const name = this.p.t === 'id' && !['and', 'or'].includes(this.p.v) ? this.id() : null; if (name && tests.length) this.fail('a test of fields that also gives a name');
            let e = { k: 'isA', l, type: null, neg: false, name, line: t.line }; if (tests.length) { e = tests.reduce((a, b) => ({ k: 'bin', op: '&&', l: a, r: b, line: t.line }), { k: 'bin', op: '!=', l, r: { k: 'null', line: t.line }, line: t.line }); if (neg) e = { k: 'un', op: '!', e, line: t.line }; } else e.neg = !!neg;
            l = e; continue;
          }
          if (this.p.t === 'id' && !NOT_TYPE.has(this.p.v)) { const type = this.type(); const name = this.p.t === 'id' && !['and', 'or'].includes(this.p.v) ? this.id() : null; l = { k: 'isA', l, type, neg: !!neg, name, line: t.line }; continue; } const alts = [this.bin(8)]; while (this.eat('or')) alts.push(this.bin(8)); let e = alts.map((r) => ({ k: 'bin', op: '==', l, r, line: t.line })).reduce((a, b) => ({ k: 'bin', op: '||', l: a, r: b, line: t.line })); if (neg) e = { k: 'un', op: '!', e, line: t.line }; l = e; continue; }
        if (op === 'as') { const type = this.type(); l = this.js ? { k: 'cast', type, e: l, soft: true, line: t.line } : this.fail('a conversion with as'); continue; }
        this.fail(op === 'in' ? 'the question whether an object has a key (in)' : 'a test of what kind a value is (instanceof)');
      }
      if (op === '**') { if (l.k === 'un') this.fail(`${l.op} in front of ** without brackets, which ${this.lang === 'typescript' ? 'TypeScript' : 'JavaScript'} does not allow (write (-x) ** 2 or -(x ** 2))`); this.i++; l = { k: 'bin', op, l, r: this.bin(n), line: t.line }; continue; }
      this.i++;
      l = { k: 'bin', op: op === '===' ? '==' : op === '!==' ? '!=' : op, strict: op.length === 3, l, r: this.bin(n + 1), line: t.line };
    }
  }
  unary() {
    const t = this.p, line = t.line;
    if (t.t === 'op') {
      if (['!', '-', '+', '~'].includes(t.v)) { this.i++; return { k: 'un', op: t.v, e: this.unary(), line }; }
      if (t.v === '++' || t.v === '--') { this.i++; return { k: 'inc', op: t.v, pre: true, e: this.unary(), line }; }
      if (t.v === '^' && this.lang === 'csharp') { this.i++; return { k: 'fromEnd', e: this.unary(), line }; }
      if (t.v === '...') { this.i++; return { k: 'spread', e: this.assignExpr(), line }; }
      if (t.v === '..' && this.lang === 'csharp') { this.i++; return { k: 'range', from: null, to: this.is(']') ? null : this.unary(), line }; }
      if (t.v === '(' && !this.js) {
        const c = this.attempt(() => {
          this.need('('); const type = this.type(); this.need(')');
          const n = this.p, prim = PRIM[this.lang].has(type.name) && !type.args.length;
          if (!(n.t === 'id' ? !['is', 'as', 'instanceof', 'switch'].includes(n.v) : ['num', 'str', 'chr', 'tmpl'].includes(n.t) || ['(', '!', '~'].includes(n.v) || (prim && ['-', '+'].includes(n.v)))) this.fail('x');
          return { k: 'cast', type, e: this.unary(), line };
        });
        if (c) return c;
      }
    }
    if (t.t === 'id' && (this.js ? ['await', 'typeof', 'delete', 'void'] : ['stackalloc', 'await']).includes(t.v) && !(t.v !== 'typeof' && this.is('=', 1)) && (this.js || this.lang === 'csharp')) this.fail(`${t.v}`);
    if (t.t === 'id' && t.v === 'throw' && this.lang === 'csharp') { this.i++; return { k: 'throwValue', e: this.unary(), line }; }
    return this.postfix(this.primary());
  }
  args() { const out = []; this.need('('); while (!this.is(')')) {
    if (this.lang === 'csharp' && this.is('ref') && this.at(1).t === 'id') { this.i++; out.push({ k: 'out', ref: this.assignExpr(), line: this.p.line }); } else if (this.lang === 'csharp' && this.eat('out')) { const line = this.p.line; let type = null; if (this.at(1).t === 'id' || this.is('<', 1)) type = this.type(); out.push({ k: 'out', name: this.id(), type, line }); }
    else { if (this.lang === 'csharp' && this.p.t === 'id' && this.is(':', 1)) { const name = this.id(); this.i++; out.push({ k: 'named', name, e: this.assignExpr() }); } else out.push(this.assignExpr()); }
    if (!this.eat(',')) break; } this.need(')'); return out; }
  postfix(e) {
    for (;;) {
      const line = this.p.line;
      if (this.is('.') || this.is('?.')) {
        const maybe = this.p.v === '?.'; this.i++;
        if (maybe && (this.is('[') || this.is('('))) this.fail('?. before [ or (');
        this.eat('#');
        if (!this.js && this.is('<')) { this.i++; do this.type(); while (this.eat(',')); this.closeAngle(); }
        const name = this.id(); e = { k: 'member', o: e, name, maybe, line };
        if (this.is('<')) { const g = this.attempt(() => { this.i++; const a = []; do a.push(this.type()); while (this.eat(',')); this.closeAngle(); if (!this.is('(')) this.fail('x'); return a; }); if (g) e.generics = g; }
        continue;
      }
      if (this.is('[') && !(this.js && line > this.ts[this.i - 1].line)) {
        this.i++; let idx = this.is('..') ? this.unary() : this.expr();
        if (this.lang === 'csharp' && this.eat('..')) idx = { k: 'range', from: idx, to: this.is(']') ? null : this.expr(), line };
        e = { k: 'index', o: e, i: idx, line }; while (this.lang === 'csharp' && this.eat(',')) e = { k: 'index', o: e, i: this.expr(), line }; this.need(']'); continue;
      }
      if (this.is('(')) { e = { k: 'call', f: e, args: this.args(), line }; continue; }
      if (this.js && this.is('!') && !this.is('=', 1) && line === this.ts[this.i - 1].line) { this.i++; e = { k: 'sure', e, line }; continue; }
      if (this.lang === 'csharp' && this.is('!') && ['.', ')', ';', '[', ','].includes(this.at(1).v)) { this.i++; e = { k: 'sure', e, line }; continue; }
      if ((this.is('++') || this.is('--')) && line === this.ts[this.i - 1].line) { const op = this.ts[this.i++].v; e = { k: 'inc', op, pre: false, e, line }; continue; }
      if (this.lang === 'java' && this.is('::')) { this.i++; const name = this.id(); e = { k: 'ref', o: e, name, line }; continue; }
      return e;
    }
  }
  primary() {
    const t = this.p, line = t.line;
    if (t.t === 'num') { this.i++; return { k: 'num', v: t.v, whole: t.whole, suffix: t.suffix, line }; }
    if (t.t === 'str') { this.i++; return { k: 'str', v: t.v, line }; }
    if (t.t === 'chr') { this.i++; return { k: 'chr', v: t.v, line }; }
    if (t.t === 'tmpl') { this.i++; return { k: 'tmpl', line, parts: t.v.map((p) => { if (typeof p === 'string') return p; const q = new Parser(p.code, this.lang, p.line); const e = q.expr(); if (q.p.t !== 'end') q.fail('a format inside a text ({x:…})'); return e; }) }; }
    if (this.eat('(')) { const e = this.expr(); if (this.lang === 'csharp' && this.is(',')) { const items = [e]; while (this.eat(',')) items.push(this.expr()); this.need(')'); return { k: 'tuple', items, line }; } this.need(')'); return { k: 'paren', e, line }; }
    if (this.eat('[')) { const items = []; while (!this.is(']')) { items.push(this.lang === 'csharp' && this.eat('..') ? { k: 'spread', e: this.assignExpr(), line } : this.assignExpr()); if (!this.eat(',')) break; } this.need(']'); return { k: 'list', items, line }; }
    if (this.js && this.is('{')) return this.objectLiteral();
    if (t.t !== 'id') this.fail(`expected a value, but found ${t.v || 'the end'}`);
    if (t.v === 'switch' && this.lang === 'java') {
      const s = this.switchSteps();
      return { k: 'switchValue', subject: s.subject, line, cases: s.cases.map((c) => { if (!c.arrow || c.body.length !== 1 || !['expr', 'throw'].includes(c.body[0].k)) this.fail('a switch used as a value whose cases have steps'); return { values: c.values, value: c.body[0].k === 'throw' ? { k: 'throwValue', e: c.body[0].e, line: c.line } : c.body[0].e, line: c.line }; }) };
    }
    if (t.v === 'nameof' && this.is('(', 1)) { this.i += 2; const e = this.expr(); this.need(')'); return { k: 'str', v: e.v ?? e.name ?? '', line }; }
    if (t.v === 'new') return this.newValue();
    if (t.v === 'function') this.fail('a function written as a value');
    this.i++;
    if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true', line };
    if (t.v === 'null' || (t.v === 'undefined' && this.js)) return { k: 'null', line };
    // int[].class and int.MaxValue: the type by its name
    if (t.v === 'default' && this.lang === 'csharp') this.fail('default');
    return { k: 'name', v: t.v, line };
  }
  /** C#: new (string, int)[] { … } and new (int, int)[n] */
  tupleArray(line) {
    return this.attempt(() => {
      const type = this.type(); if (type.name === '[]' && this.is('{')) return { ...this.braceList(), type, line };
      if (type.name !== '(tuple)' || !this.eat('[')) this.fail('x'); const n = this.expr(); this.need(']'); return { k: 'newArray', type: { name: '[]', args: [type] }, sizes: [n], line };
    });
  }
  objectLiteral() {
    const line = this.p.line, entries = []; this.need('{');
    while (!this.is('}')) {
      if (this.is('...') || this.is('[')) this.fail('an object made from another one, or with a computed key');
      const key = this.p.t === 'str' || this.p.t === 'num' ? this.ts[this.i++].v : this.id();
      if (this.is('(')) this.fail('a method in an object'); entries.push({ key, value: this.eat(':') ? this.assignExpr() : { k: 'name', v: key, line } });
      if (!this.eat(',')) break;
    }
    this.need('}'); return { k: 'object', entries, line };
  }
  newValue() {
    const line = this.p.line; this.need('new');
    if (this.lang === 'csharp' && this.is('[') && this.is(']', 1)) { this.i += 2; return { ...this.braceList(), line }; }
    if (this.lang === 'csharp' && this.is('(')) { const arr = this.tupleArray(line); if (arr) return arr; const args = this.args(); return { k: 'new', type: null, args, init: this.is('{') ? this.initEntries() : null, line }; }
    if (this.lang === 'csharp' && this.is('{')) this.fail('an object without a class');
    let name = this.id(); while (this.is('.') && this.at(1).t === 'id') { this.i++; name = this.id(); }
    const type = { name, args: [] };
    if (this.is('<')) { this.i++; if (!this.is('>')) do type.args.push(this.type()); while (this.eat(',')); this.closeAngle(); }
    if (this.lang === 'csharp' && this.is('?') && this.is('[', 1)) { this.i++; type.nullable = true; }
    if (this.is('[')) {
      const sizes = []; let dims = 0, grid = false;
      while (this.is('[')) { this.i++; if (this.is(']')) { this.i++; dims++; continue; } if (dims > sizes.length) break; sizes.push(this.expr()); while (this.lang === 'csharp' && this.eat(',')) { sizes.push(this.expr()); dims++; grid = true; } this.need(']'); dims++; }
      let t = type; for (let i = 0; i < dims; i++) t = { name: '[]', args: [t] }; if (grid) t.grid = true;
      if (this.is('{')) { const l = this.braceList(); return { ...l, type: t, line }; }
      return { k: 'newArray', type: t, sizes, line };
    }
    const args = this.is('(') ? this.args() : this.lang === 'csharp' || this.js ? [] : this.fail('expected (');
    if (this.is('{') && this.lang === 'java') this.fail('a class written where it is used');
    return { k: 'new', type, args, init: this.lang === 'csharp' && this.is('{') ? this.initEntries() : null, line };
  }
  /** { 1, 2 }, { ["a"] = 1 }, { { "a", 1 } }, and { Name = value } after new T() */
  initEntries() {
    const items = []; this.need('{');
    while (!this.is('}')) {
      if (this.is('{')) items.push({ pair: this.braceList().items }); else if (this.is('[')) { this.i++; const key = this.expr(); this.need(']'); this.need('='); items.push({ pair: [key, this.expr()] }); } else if (this.p.t === 'id' && this.is('=', 1)) { const field = this.id(); this.i++; items.push({ field, value: this.initializer() }); } else items.push({ value: this.expr() });
      if (!this.eat(',')) break;
    }
    this.need('}'); return items;
  }
}
