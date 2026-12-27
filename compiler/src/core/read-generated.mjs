// The code Thunder wrote, read back: transfer.cs ──▶ the steps it takes, as a tree Thunder can compare with the rule.
//
//   if (T.at(F, 7) && T.compare(">", amount, sender)) {      ─▶  If amount is more than sender:
//       F.line = 8; return T.newRecord(Outcome, …);          ─▶    Give an Outcome …
//
// It shares nothing with the parts that write the code (core/target-*.mjs), so a mistake there is not repeated here. It
// knows exactly the shapes Thunder writes for rules: conditions, sums, values set once, calls, and data types. Anything
// else, in the function or around it, is refused with its line. It is never guessed at. Browser-safe.
//
// What the small runtime next to the code does (T.add, Money) is taken to be what its name says; that is tested, not proved.

export const READER_VERSION = 'thunder-generated-1';
export class NotRead extends Error { constructor(message, line = null) { super(message); this.line = line; } }
const no = (message, line) => { throw new NotRead(message, line); };

const TOKEN = /\s+|\/\/[^\n]*|#(?!\[)[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\d[\d_]*n?(?![\w.])|[@$A-Za-z_][\w$]*|=>|->|:=|===|!==|==|!=|<=|>=|&&|\|\||::|\+=|-=|\*\*|\/\/|[-+*/%<>=!?:;,.(){}[\]&|]/y;
/** The text as tokens: { t: text, line }. Comments go, except that Python's `#` and the others' `//` are told apart. */
function tokens(text, python, from = 1) {
  const out = []; let line = from; TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text); if (!m) no(`"${text.slice(at, at + 12).split('\n')[0]}" is not something Thunder writes.`, line);
    const t = m[0];
    if (/^\s/.test(t)) { line += t.split('\n').length - 1; continue; }
    if (python ? t.startsWith('#') : t.startsWith('//')) continue;
    if (!python && t.startsWith('#')) no('This line is not something Thunder writes.', line);
    out.push({ t: t === '::' ? '.' : t.startsWith('@') ? t.slice(1) : t, line });
  }
  return out;
}
const text = (t, line) => { try { if (t[0] === '"' && !t.includes('\\/')) return JSON.parse(t.replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => [...String.fromCodePoint(parseInt(h, 16))].map((c) => c.split('').map((u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')).join(''))); } catch { /* said below */ } return no('This text is written in a way Thunder does not read back.', line); };
const isText = (t) => t?.[0] === '"', isName = (t) => /^[A-Za-z_$][\w$]*$/.test(t ?? ''), isWhole = (t) => /^(?:0|[1-9]\d*)n?$/.test(t ?? '');
const snake = (n) => n.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

class Reader {
  constructor(toks) { this.toks = toks; this.i = 0; this.at = toks[0]?.line ?? null; }
  get t() { return this.toks[this.i]?.t; }
  get line() { return this.toks[this.i]?.line ?? this.toks.at(-1)?.line ?? null; }
  peek(...ts) { return ts.every((x, k) => this.toks[this.i + k]?.t === x); }
  is(...ts) { if (!this.peek(...ts)) return false; this.i += ts.length; return true; }
  want(...ts) { for (const x of ts) if (!this.is(x)) no(`Thunder expected ${x} here, and found ${this.t ?? 'the end'}.`, this.line); }
  name() { const n = this.t; if (!isName(n)) no(`Thunder expected a name here, and found ${n ?? 'the end'}.`, this.line); this.i++; return n; }
  /** A fixed piece of code around every function: `?` stands for any one name, number, or text. */
  fixed(code) { for (const x of code.split(' ')) { if (x === '?') { if (!isName(this.t) && !isWhole(this.t) && !isText(this.t)) no('The code around the rule is not what Thunder writes.', this.line); this.i++; } else if (!this.is(x)) no('The code around the rule is not what Thunder writes.', this.line); } }
  node(k, more) { return { k, line: this.at, ...more }; }
}

const COMPARE = new Set(['==', '!=', '<', '<=', '>', '>=']);

// ── The five languages with braces ──────────────────────────────────────────────────────────────────────────────

const HEAD = {
  typescript: /^export function ([\w$]+)\(([^\n]*)\): \w+ \{ {2}\/\/ thunder:(\d+)$/, csharp: /^ {8}public static object (@?[\w$]+)\(([^\n]*)\) {2}\/\/ thunder:(\d+)$/,
  java: /^ {4}public static Object ([\w$]+)\(([^\n]*)\) \{ {2}\/\/ thunder:(\d+)$/, go: /^func ([\w$]+)\(([^\n]*)\) T\.V \{ {2}\/\/ thunder:(\d+)$/, rust: /^pub fn ([\w$]+)\(([^\n]*)\) -> Value \{ {2}\/\/ thunder:(\d+)$/,
};
const END = { typescript: /^\}$/, csharp: /^ {8}\}$/, java: /^ {4}\}$/, go: /^\}$/, rust: /^\}$/ };
const AROUND = {
  typescript: ['const F = T . enterCall ( FILE , ? , ? ) ; try {', 'return null ; } catch ( e ) { throw T . fail ( e ) ; } finally { T . leave ( ) ; } }'],
  csharp: ['{ var F = T . enterCall ( FILE , ? , ? ) ; try {', 'return null ; } catch ( System . Exception ? ) { throw T . fail ( ? ) ; } finally { T . leave ( ) ; } }'],
  java: ['final T . Frame F = T . enterCall ( FILE , ? , ? ) ; try {', '} catch ( RuntimeException $e ) { throw T . fail ( $e ) ; } finally { T . leave ( ) ; } }'],
  go: ['F := T . EnterCall ( ? , ? , ? ) defer func ( ) { T . Exit ( recover ( ) ) } ( ) _ = F', 'return nil }'],
  rust: ['T . call ( FILE , ? , Some ( ? ) , move || {', 'T . NOTHING } ) }'],
};
const PARAM = { typescript: /^([\w$]+): [\w$[\]]+$/, csharp: /^object @?([\w$]+)$/, java: /^Object ([\w$]+)$/, go: /^([\w$]+) T\.V$/, rust: /^([\w$]+): Value$/ };
// The values a rule sets later, named once at its start: what comes before them, after each one, and at the end.
const DECLARE = { typescript: [['let'], [':', 'any'], [';']], csharp: [['object'], ['=', 'null'], [';']], java: [['Object'], ['=', 'null'], [';']], go: [['var'], [], ['T', '.', 'V']], rust: [['let', 'mut'], [':', 'Value', '=', 'T', '.', 'NOTHING'], [';']] };

class Braces extends Reader {
  constructor(toks, lang, params, records) { super(toks); this.lang = lang; this.records = records; this.names = new Set(params); if (['T', 'F'].some((x) => this.names.has(x))) no('An input is called T or F, which the code uses for something else.'); }
  ends() { const was = this.i; try { this.fixed(AROUND[this.lang][1]); return this.i === this.toks.length; } catch (e) { if (!(e instanceof NotRead)) throw e; return false; } finally { this.i = was; } }
  whole() {
    this.fixed(AROUND[this.lang][0]);
    if (this.lang === 'rust') { const given = [...this.names]; while (this.declared()) { /* the values set later */ } for (const p of given) this.want('let', 'mut', p, '=', p, ';'); }
    const body = this.steps(() => this.ends());
    this.fixed(AROUND[this.lang][1]); if (this.i !== this.toks.length) no('There is more code after the rule.', this.line);
    return body;
  }
  lineMark() { // F.line = 7   (rust: T::set_line(7))
    const was = this.i;
    if (this.lang === 'rust' ? this.is('T', '.', 'set_line', '(') : this.is('F', '.', this.lang === 'go' ? 'Line' : 'line', '=')) { if (isWhole(this.t)) { this.at = Number(this.t); this.i++; if (this.lang === 'rust') this.want(')'); return true; } this.i = was; no('A line mark is not a number.', this.line); }
    return false;
  }
  steps(done) {
    const out = [];
    while (!done()) {
      if (this.i >= this.toks.length || this.t === '}') no('The rule does not end the way Thunder ends it.', this.line);
      if (this.lineMark()) { this.is(';'); continue; }
      if (this.declared()) continue;
      out.push(this.step());
    }
    return out;
  }
  declared() {
    const [head, each, end] = DECLARE[this.lang], was = this.i, names = [];
    if (!this.is(...head)) return false;
    do { const n = this.t; if (!isName(n) || this.names.has(n) || names.includes(n)) { this.i = was; return false; } this.i++; if (!this.is(...each)) { this.i = was; return false; } names.push(n); } while (this.is(','));
    if (!this.is(...end)) { this.i = was; return false; }
    if (this.lang === 'go') { names.forEach((_, k) => this.want(...(k ? [','] : []), '_')); this.want('='); names.forEach((n, k) => this.want(...(k ? [','] : []), n)); }
    for (const n of names) this.names.add(n);
    return true;
  }
  step() {
    const at = this.at, end = () => { if (this.lang !== 'go') this.want(';'); };
    if (this.is('if')) {
      const branches = []; let otherwise = null;
      for (;;) {
        const cond = this.cond(); this.want('{'); branches.push({ cond, line: this.at, body: this.block() });
        if (!this.is('else')) break;
        if (this.is('if')) continue;
        this.want('{'); otherwise = this.block(); break;
      }
      return { k: 'if', line: at, branches, otherwise };
    }
    if (this.is('return')) { const e = this.ex(); end(); return { k: 'give', line: this.at, e }; }
    if (this.is('throw')) { this.want('T', '.', 'Stop', '('); const e = this.ex(); this.want(')'); end(); return { k: 'stop', line: this.at, e }; }
    if (this.is('panic', '(')) { this.want('T', '.', 'Stop', '('); const e = this.ex(); this.want(')', ')'); return { k: 'stop', line: this.at, e }; }
    if (this.is('T', '.', 'stop_with', '(')) { const e = this.ex(); this.want(')', ';'); return { k: 'stop', line: this.at, e }; }
    const n = this.name(); if (!this.names.has(n)) no(`"${n}" is not a value of this rule.`, this.line);
    this.want('='); const e = this.ex(); end();
    return { k: 'set', line: this.at, target: { k: 'name', name: n, text: n }, e };
  }
  block() { const b = this.steps(() => this.peek('}')); this.want('}'); return b; }
  /** A condition, with the line mark each language puts in front of it. */
  cond() {
    if (this.lang === 'go') { if (this.lineMark()) this.want(';'); return this.ex(); }
    if (this.lang === 'rust') { if (this.is('{')) { if (this.lineMark()) this.want(';'); const e = this.ex(); this.want('}'); return e; } return this.ex(); }
    this.want('(');
    if (this.lang !== 'typescript' && this.is('T', '.', 'at', '(', 'F', ',')) { this.at = Number(this.t); this.i++; this.want(')', '&&'); const e = this.notYet(); this.want(')'); return e; }
    const e = this.ex(); this.want(')'); return e;
  }
  ex() {
    const c = this.either();
    if (!this.is('?')) return c;
    const a = this.either(); this.want(':'); const b = this.ex();
    return this.node('when', { cond: c, a, b });
  }
  either() { let l = this.both(); while (this.is('||')) l = this.node('bin', { op: 'or', l, r: this.both() }); return l; }
  both() { let l = this.notYet(); while (this.is('&&')) l = this.node('bin', { op: 'and', l, r: this.notYet() }); return l; }
  notYet() {
    if (this.is('!')) return this.node('not', { e: this.t === '!' ? this.notYet() : this.unit() });
    const e = this.unit(), op = this.t;
    if (['===', '!==', '==', '!='].includes(op)) { this.i++; const neg = op[0] === '!';
      if (this.is('null')) return this.node('isNothing', { e, neg });
      const v = this.is('true') ? true : this.is('false') ? false : no('Values are compared here in a way Thunder does not write.', this.line);
      return this.node('cmp', { op: neg ? '!=' : '==', l: e, r: this.node('bool', { v }) }); }
    return e;
  }
  unit() { let e = this.first(); while (this.lang === 'rust' && this.is('.', 'clone', '(', ')')) { /* the same value */ } return e; }
  first() {
    const t = this.t, L = this.line;
    if (isText(t)) { this.i++; return this.node('str', { parts: [text(t, L)] }); }
    if (isWhole(t) && this.lang === 'typescript' && t.endsWith('n')) { this.i++; return this.node('num', { whole: true, text: t.slice(0, -1) }); }
    if (this.is('true')) return this.node('bool', { v: true });
    if (this.is('false')) return this.node('bool', { v: false });
    if (this.is(this.lang === 'go' ? 'nil' : 'null') || this.is('T', '.', 'NOTHING')) return this.node('nothing');
    if (this.lang === 'java' && this.is('BigInteger', '.')) { const n = { ZERO: '0', ONE: '1', TWO: '2', TEN: '10' }[this.name()]; return n ? this.node('num', { whole: true, text: n }) : no('This number is not read back.', L); }
    if (this.is('(')) {
      if (this.lang === 'csharp' && this.is('object', ')')) return this.unit();
      if (this.lang === 'java' && this.is('Object', ')')) return this.unit();
      if (this.lang === 'rust' && this.is('if')) { const c = this.ex(); this.want('{'); const a = this.ex(); this.want('}', 'else', '{'); const b = this.ex(); this.want('}', ')'); return this.node('when', { cond: c, a, b }); }
      if (this.lang === 'typescript' && this.lineMark()) this.want(',');
      const e = this.ex(); this.want(')'); return e;
    }
    if (this.is('T', '.')) return this.helper(this.name(), L);
    const n = this.name();
    if (this.peek('(') && this.names.has(n)) no(`"${n}" is called here, and it is a value of the rule.`, L);
    if (this.is('(')) { const args = []; while (!this.is(')')) { args.push(this.ex()); if (!this.peek(')')) this.want(','); } return this.node('call', { name: n, py: n, text: n, args }); }
    if (!this.names.has(n)) no(`"${n}" is not a value of this rule.`, L);
    return this.node('name', { name: n, text: n });
  }
  /** A value worked out only when it is needed: () => x, () -> x, func() T.V { return x }, || x */
  later() {
    if (this.is('func')) { this.want('(', ')', 'T', '.', 'V', '{', 'return'); const e = this.ex(); this.want('}'); return e; }
    if (this.lang === 'rust') { this.want('||'); return this.ex(); }
    this.want('(', ')', this.lang === 'java' ? '->' : '=>'); return this.ex();
  }
  helper(name, L) {
    const h = snake(name), rest = () => { this.want(')'); }, arg = () => { const e = this.ex(); if (!this.peek(')')) this.want(','); return e; };
    this.want('(');
    const literal = () => { const t = this.t; if (!isText(t) && !isWhole(t)) no('This number is not read back.', L); this.i++; rest(); return isText(t) ? text(t, L) : t; };
    const bin = (op) => { const l = arg(), r = arg(); rest(); return this.node('bin', { op, l, r }); };
    switch (h) {
      case 'money': case 'm': return this.node('money', { text: literal() });
      case 'dec': case 'd': return this.node('num', { whole: false, text: literal() });
      case 'i': case 'int': case 'int_n': { const t = literal(); const n = this.node('num', { whole: true, text: t.replace('-', '') }); return t.startsWith('-') ? this.node('neg', { e: n }) : n; }
      case 'compare': { const op = text(this.t, L); this.i++; this.want(','); if (!COMPARE.has(op)) no(`Comparing with "${op}" is not read back.`, L); const l = arg(), r = arg(); rest(); return this.node('cmp', { op, l, r }); }
      case 'add': return bin('+'); case 'sub': return bin('-'); case 'mul': return bin('*'); case 'divide': return bin('/');
      case 'int_mod': return bin('mod'); case 'floor_div': return bin('floordiv'); case 'int_div': return bin('div');
      case 'neg': { const e = arg(); rest(); return this.node('neg', { e }); }
      case 'yes_no': case 'b': case 'yes': case 'text': case 'str': case 'py_str': { const e = arg(); rest(); if (['text', 'str', 'py_str'].includes(h) && e.k !== 'str') no('Text made from a value is not read back.', L); return e; }
      case 'is_nothing': { const e = arg(); rest(); return this.node('isNothing', { e, neg: false }); }
      case 'when': { const cond = arg(), a = this.later(); this.want(','); const b = this.later(); rest(); return this.node('when', { cond, a, b }); }
      case 'between': { const lo = arg(), e = arg(), hi = this.later(); rest(); return this.node('between', { lo, e, hi }); }
      case 'round_to': { const e = arg(), places = this.peek(')') ? null : arg(); rest(); return this.node('round', { e, places }); }
      case 'round_down': case 'round_up': { const e = arg(); rest(); return this.node('round', { e, places: null, mode: h.slice(6) }); }
      case 'get_attr': { const obj = arg(), py = text(this.t, L); this.i++; rest(); return this.node('field', { obj, py, name: py }); }
      case 'new_record': return this.record(L);
      default: return no(`T.${name} is not read back yet.`, L);
    }
  }
  record(L) {
    const n = this.name(), py = this.lang === 'rust' ? n.replace(/^kind_/, '') : n, fields = [];
    if (this.lang === 'rust') this.want('(', ')');
    if (!this.records.has(py)) no(`"${py}" is not a data type of this file.`, L);
    const one = (close) => { const f = text(this.t, L); this.i++; this.want(','); fields.push({ name: f, py: f, e: this.ex() }); if (close) this.want(close); };
    if (this.lang === 'typescript') { this.want(',', '['); while (!this.is(']')) { this.want('['); one(']'); this.is(','); } }
    else if (this.lang === 'rust') { this.want(',', 'vec', '!', '['); while (!this.is(']')) { this.want('('); one(')'); this.is(','); } }
    else if (this.lang === 'go') while (this.is(',')) { this.want('T', '.', 'Pair', '{', 'Py', ':'); const f = text(this.t, L); this.i++; this.want(',', 'V', ':'); fields.push({ name: f, py: f, e: this.ex() }); this.want('}'); }
    else while (this.is(',')) one();
    this.want(')');
    return this.node('new', { record: py, py, fields });
  }
}

// ── Python ──────────────────────────────────────────────────────────────────────────────────────────────────────

class Python extends Reader {
  constructor(toks, names, records, at) { super(toks); this.names = names; this.records = records; this.at = at; }
  all() { const e = this.ex(); if (this.i !== this.toks.length) no(`"${this.t}" is not expected here.`, this.line); return e; }
  ex() { const a = this.either(); if (!this.is('if')) return a; const cond = this.either(); this.want('else'); return this.node('when', { cond, a, b: this.ex() }); }
  either() { let l = this.both(); while (this.is('or')) l = this.node('bin', { op: 'or', l, r: this.both() }); return l; }
  both() { let l = this.notYet(); while (this.is('and')) l = this.node('bin', { op: 'and', l, r: this.notYet() }); return l; }
  notYet() { return this.is('not') ? this.node('not', { e: this.notYet() }) : this.compared(); }
  compared() {
    const l = this.sum(), op = this.t;
    if (this.is('is')) { const neg = this.is('not'); if (this.is('None')) return this.node('isNothing', { e: l, neg }); const v = this.is('True') ? true : this.is('False') ? false : no('"is" is used here in a way Thunder does not write.', this.line); return this.node('cmp', { op: neg ? '!=' : '==', l, r: this.node('bool', { v }) }); }
    if (!COMPARE.has(op)) return l;
    this.i++; const r = this.sum();
    if (!COMPARE.has(this.t)) return this.node('cmp', { op, l, r });
    if (op !== '<=' || !this.is('<=')) no('Two comparisons in one are read back only as "from … to …".', this.line);
    const hi = this.sum(); if (COMPARE.has(this.t)) no('Three comparisons in one are not read back.', this.line);
    return this.node('between', { lo: l, e: r, hi });
  }
  sum() { let l = this.product(); while (this.t === '+' || this.t === '-') { const op = this.t; this.i++; l = this.node('bin', { op, l, r: this.product() }); } return l; }
  product() { let l = this.unary(); while (this.t === '*' || this.t === '%') { const op = this.t === '%' ? 'mod' : '*'; this.i++; l = this.node('bin', { op, l, r: this.unary() }); } return l; }
  unary() { return this.is('-') ? this.node('neg', { e: this.unary() }) : this.unit(); }
  unit() { let e = this.first(); while (this.is('.')) { const f = this.name(); if (this.peek('(')) no(`.${f}(…) is not read back yet.`, this.line); e = this.node('field', { obj: e, py: f, name: f }); } return e; }
  first() {
    const t = this.t, L = this.line;
    if (isText(t)) { this.i++; return this.node('str', { parts: [text(t, L)] }); }
    if (isWhole(t)) { this.i++; if (!/^\d+$/.test(t)) no('This number is not read back.', L); return this.node('num', { whole: true, text: t }); }
    if (this.is('True')) return this.node('bool', { v: true });
    if (this.is('False')) return this.node('bool', { v: false });
    if (this.is('None')) return this.node('nothing');
    if (this.is('(')) { const e = this.ex(); this.want(')'); return e; }
    const n = this.name();
    if (!this.is('(')) { if (!this.names.has(n)) no(`"${n}" is not a value of this rule.`, L); return this.node('name', { name: n, text: n }); }
    if (this.names.has(n)) no(`"${n}" is called here, and it is a value of the rule.`, L);
    if (n === 'Money' || n === 'Decimal') { const v = this.t; if (!isText(v)) no('This number is not read back.', L); this.i++; this.want(')'); return this.node(n === 'Money' ? 'money' : 'num', { text: text(v, L), whole: false }); }
    if (this.records.has(n)) { const fields = []; while (!this.is(')')) { const f = this.name(); this.want('='); fields.push({ name: f, py: f, e: this.ex() }); if (!this.peek(')')) this.want(','); } return this.node('new', { record: n, py: n, fields }); }
    const args = []; while (!this.is(')')) { args.push(this.ex()); if (!this.peek(')')) this.want(','); }
    const two = { divide: '/', floor_div: 'floordiv', int_div: 'div' }[n];
    if (two) { if (args.length !== 2) no(`${n} takes two values.`, L); return this.node('bin', { op: two, l: args[0], r: args[1] }); }
    if (n === 'yes_no') return args[0];
    if (n === 'round_to') return this.node('round', { e: args[0], places: args[1] ?? null });
    if (n === 'round_down' || n === 'round_up') return this.node('round', { e: args[0], places: null, mode: n.slice(6) });
    return this.node('call', { name: n, py: n, text: n, args });
  }
}

/** The steps of a Python function: lines, by how far in they are. */
function pythonSteps(rows, names, records) {
  let i = 0;
  const expr = (s, row) => new Python(tokens(s, true, row.line), names, records, row.from).all();
  const block = (deep) => {
    const out = [];
    while (i < rows.length && rows[i].deep === deep) {
      const row = rows[i++], s = row.text; let m;
      if ((m = /^if (.*):$/.exec(s))) {
        const branches = [{ cond: expr(m[1], row), line: row.from, body: inner(deep, row) }]; let otherwise = null;
        while (i < rows.length && rows[i].deep === deep && (m = /^elif (.*):$/.exec(rows[i].text))) { const r = rows[i++]; branches.push({ cond: expr(m[1], r), line: r.from, body: inner(deep, r) }); }
        if (i < rows.length && rows[i].deep === deep && rows[i].text === 'else:') otherwise = inner(deep, rows[i++]);
        out.push({ k: 'if', line: row.from, branches, otherwise });
      } else if (/^raise Stop\(/.test(s) && names.has('Stop')) no('"Stop" is a value of the rule here.', row.line);
      else if ((m = /^return (.*)$/.exec(s))) out.push({ k: 'give', line: row.from, e: expr(m[1], row) });
      else if ((m = /^raise Stop\((.*)\)$/.exec(s))) out.push({ k: 'stop', line: row.from, e: expr(m[1], row) });
      else if ((m = /^([A-Za-z_]\w*) (\+|-)?= (.*)$/.exec(s))) {
        const e = expr(m[3], row); if (m[2] && !names.has(m[1])) no(`"${m[1]}" has no value yet.`, row.line);
        out.push({ k: m[2] ? (m[2] === '+' ? 'increase' : 'decrease') : 'set', line: row.from, target: { k: 'name', name: m[1], text: m[1] }, e }); names.add(m[1]);
      } else no(`"${s.length > 40 ? `${s.slice(0, 40)}…` : s}" is not read back yet.`, row.line);
    }
    if (i < rows.length && rows[i].deep > deep) no('This line is further in than Thunder writes it.', rows[i].line);
    return out;
  };
  const inner = (deep, row) => { if (rows[i]?.deep !== deep + 1) no('There is nothing under this line.', row.line); return block(deep + 1); };
  const out = block(1); if (i !== rows.length) no('This line is not where Thunder writes it.', rows[i].line);
  return out;
}

/**
 * Read the functions of a file Thunder wrote. `records`: the data types of the Thunder file, [{ py, text, fields, rules }].
 * Gives { functions: Map(name → { func } | { problem, line }), types, around }: a function that can't be read says why, and
 * the others can still be used. `around` is every line outside the functions: what was not read. `func` is a tree pathsOf understands.
 */
export function readGenerated(source, language, records = []) {
  source = source.replaceAll('\r\n', '\n');
  // Rust with the "literals" speed-up writes each value once, at the end (`thread_local! { static LIT__0: Value = …; }`),
  // and each use as `LIT__0.with(Value::clone)`: read each use as the value it copies, as if written in place.
  if (language === 'rust') {
    const lits = new Map([...source.matchAll(/^thread_local! \{ static (LIT__\d+): Value = (.*); \}$/gm)].map((m) => [m[1], m[2]]));
    if (lits.size) source = source.replace(/\b(LIT__\d+)\.with\(Value::clone\)/g, (all, n) => (lits.has(n) ? `(${lits.get(n)})` : all));
  }
  const rows = source.split('\n'), around = [...rows], functions = new Map(), known = new Map(records.map((r) => [r.py ?? r.name, r]));
  if (language !== 'python' && !HEAD[language]) no(`Thunder does not read ${language} back.`);
  const add = (name, read) => {
    if (functions.has(name)) { functions.set(name, { problem: `${name} is in the file twice.`, line: null }); return; }
    try { functions.set(name, { func: read() }); } catch (e) { if (!(e instanceof NotRead)) throw e; functions.set(name, { problem: e.message, line: e.line }); }
  };
  for (let i = 0; i < rows.length; i++) {
    const py = language === 'python', m = (py ? /^def (\w+)\(([^)]*)\): {2}# thunder:(\d+)$/ : HEAD[language]).exec(rows[i]); if (!m) continue;
    const name = m[1].replace(/^@/, ''), start = i, given = m[2].trim() ? m[2].split(', ') : []; let end = i + 1;
    if (py) while (end < rows.length && (rows[end] === '' || /^\s/.test(rows[end]))) end++; else while (end < rows.length && !END[language].test(rows[end])) end++;
    add(name, () => {
      const params = given.map((p) => (py ? (/^\w+$/.exec(p) ?? no(`The input ${p} is not read back yet.`, start + 1))[0] : (PARAM[language].exec(p) ?? no(`The input ${p} is not read back yet.`, start + 1))[1]));
      const base = { k: 'func', name, text: name, py: name, line: Number(m[3]), params: params.map((p) => ({ name: p, text: p, py: p })) };
      if (!py) return { ...base, body: new Braces(tokens(rows.slice(start + 1, end + 1).join('\n'), false, start + 2), language, params, known).whole() };
      const at = []; let last = base.line;
      for (let k = start + 1; k < end; k++) {
        if (!rows[k].trim()) continue;
        const r = /^((?: {4})+)(\S.*?)(?: {2}# thunder:(\d+))?$/.exec(rows[k]) ?? no('This line is not written the way Thunder writes it.', k + 1);
        if (r[3]) last = Number(r[3]); at.push({ deep: r[1].length / 4, text: r[2], line: k + 1, from: last });
      }
      return { ...base, body: pythonSteps(at, new Set(params), known) };
    });
    for (let k = start; k < end + (py ? 0 : 1); k++) around[k] = null;
    i = end - (py ? 1 : 0);
  }
  return { functions, types: typesIn(rows, language, records), around: around.filter((x) => x?.trim()) };
}

/** Does each data type in the generated file have the fields the Thunder file says, in order? Map(py → null | why not). */
function typesIn(rows, language, records) {
  const out = new Map();
  for (const r of records) {
    const py = r.py ?? r.name, names = r.fields.map((f) => f.py ?? f.name);
    if (r.rules?.length || r.alts?.length) { out.set(py, `${r.text} ${r.alts?.length ? 'is one of several things' : 'has its own Never rules'}, which is not read back yet.`); continue; }
    let found = null;
    if (language === 'python') { const at = rows.findIndex((x) => new RegExp(`^class ${py}: {2}# thunder:\\d+$`).test(x)); if (at > 0 && /^@dataclass\(kw_only=True\)/.test(rows[at - 1])) { found = []; for (let k = at + 1; rows[k]?.startsWith('    '); k++) found.push(/^ {4}(\w+): [^=]+? {2}# thunder:\d+$/.exec(rows[k])?.[1] ?? '?'); } }
    else {
      const line = rows.filter((x) => new RegExp(`\\b(?:recordKind|Kind|kind)\\(${JSON.stringify(r.text ?? r.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},`).test(x));
      if (line.length === 1) { const each = [...line[0].matchAll(/(?:py: |T\.field\(|new T\.Field\(|Py: |\()"(\w+)"/g)].map((m) => m[1]); found = each.filter((n) => n !== (r.text ?? r.name)); }
    }
    out.set(py, found && found.length === names.length && found.every((n, i) => n === names[i]) ? null : `The data type ${r.text ?? r.name} is not what Thunder writes.`);
  }
  return out;
}
