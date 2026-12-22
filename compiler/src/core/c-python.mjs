// Java, C#, TypeScript, and JavaScript → typed Python text, for the Python translator (from-python.mjs) to print as
// Thunder. Browser-safe. One translator then knows every language's lists, maps, queues, and loops.
//
// Only what means the same is written. What would not becomes a line `__not_read__("why")`, which the translator lists
// as not translated with that reason. What holds only for some inputs (a fixed-size whole number staying in range) is
// handed back as an assumption of its function. Two names carry meanings Python has no sign for:
//     __quot__(a, b)   a / b on whole numbers, toward zero        __rem__(a, b)   its remainder, with a's sign

import { parseC, CParseError } from './c-parse.mjs';

class No extends Error {}
const no = (why) => { throw new No(why); };
const T = (k, o = {}) => ({ k, ...o });
const INT = T('int'), LONG = T('long'), DBL = T('double'), NUM = T('num'), CHR = T('char'), STR = T('text'), YES = T('bool'), ANY = T(null), VOID = T('void');
const list = (of = ANY, o = {}) => T('list', { of, ...o });
const isInt = (t) => ['int', 'long', 'char'].includes(t?.k);
const isNum = (t) => ['int', 'long', 'double', 'decimal', 'num', 'char'].includes(t?.k);
const isRef = (t) => !!t && (t.box || t.opt || !(isNum(t) || t.k === 'bool'));
const LISTS = new Set(['list', 'deque', 'stack', 'queue', 'pq']);
const PY_WORDS = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
  'len', 'range', 'str', 'int', 'list', 'dict', 'set', 'map', 'sum', 'min', 'max', 'abs', 'ord', 'chr', 'print', 'sorted', 'reversed', 'enumerate', 'zip', 'any', 'all', 'float', 'bool', 'tuple', 'heapq', 'math', 'next', 'pow', 'round', 'object', 'type', 'input', 'id', 'hash', 'filter', 'deque', 'self']);
/** maxLen -> max_len, MAX_LEN stays, HTTPCode -> http_code */
const snake = (n) => (/^[A-Z0-9_$]+$/.test(n) ? n : n.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase()).replace(/\$/g, '_');
const q = (s) => JSON.stringify(s).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).replace(/(?:\\ud[89ab][0-9a-f]{2})(?:\\ud[c-f][0-9a-f]{2})/gi, (m) => JSON.parse(`"${m}"`));
const atom = (s) => (/^[\w.]+$/.test(s) || /^"(?:[^"\\]|\\.)*"$/.test(s) || /^[\w.]*(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\[(?:[^[\]]|\[(?:[^[\]]|\[[^[\]]*\])*\])*\])(?:\.\w+|\((?:[^()]|\([^()]*\))*\)|\[(?:[^[\]]|\[[^[\]]*\])*\])*$/.test(s) ? s : `(${s})`);

/** Every part of a tree, in the order it is written. */
function* parts(n) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) yield* parts(x); return; }
  if (n.k && !('of' in n)) yield n;
  for (const [k, v] of Object.entries(n)) if (v && typeof v === 'object' && k !== 'type') yield* parts(v);
}
const some = (n, f) => { for (const x of parts(n)) if (f(x)) return true; return false; };
const strip = (e) => { while (e && (e.k === 'paren' || e.k === 'sure')) e = e.e; return e; };
const named = (e, v) => { e = strip(e); return e?.k === 'name' && (v === undefined || e.v === v); };
const ITEM = ' item'; // (what is being ordered, in an order's own words: no name in a program has a space)
const numOf = (e) => { e = strip(e); return e?.k === 'num' && e.whole ? Number(e.v) : e?.k === 'un' && e.op === '-' && numOf(e.e) !== null ? -numOf(e.e) : null; };
const rootName = (e) => { e = strip(e); while (e && ['member', 'index', 'call'].includes(e.k)) e = strip(e.k === 'call' ? e.f : e.o); return e?.k === 'name' ? e.v : e?.k === 'name' ? e.v : null; };
const same = (a, b) => JSON.stringify(a, (k, v) => (k === 'line' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'line' ? undefined : v));

/**
 * The values given to a library call, noting which of them its mapping looks at. A mapping that answers without
 * looking at one would be reading the call by its name and dropping that value, so the call is refused (Writer.all).
 */
function heard(a) { const read = new Set(); return { read, args: new Proxy(a, { get(t, k, r) { if (typeof k === 'string' && /^\d+$/.test(k)) read.add(Number(k)); return Reflect.get(t, k, r); } }) }; }
const ONE_PART = 'each item taken apart here has at least one part (Core stops for an empty one)';
const BITS = 'numbers whose bits are used stay within 32 bits';
/** What a conversion to a small whole number keeps: [the lowest value, how many values]. (C#'s byte starts at 0; Java's at -128.) */
const NARROW = { java: { byte: [-128, 256], short: [-32768, 65536] }, csharp: { byte: [0, 256], sbyte: [-128, 256], short: [-32768, 65536], ushort: [0, 65536], uint: [0, 4294967296], ulong: [0, 18446744073709551616n] } };
const NTH = ['a', 'a second', 'a third', 'a fourth', 'a fifth'];

const OVER = { java: 'whole numbers stay within Java\'s range for their type (a Java int wraps past 2147483647; Core has no limit)', csharp: 'whole numbers stay within C#\'s range for their type (a C# int wraps past 2147483647; Core has no limit)', typescript: 'numbers stay small enough for JavaScript to hold them exactly (Core has no limit)' };
OVER.javascript = OVER.typescript;
const MUT = new Set(['add', 'addFirst', 'addLast', 'offer', 'offerFirst', 'offerLast', 'push', 'pop', 'poll', 'pollFirst', 'pollLast', 'remove', 'removeFirst', 'removeLast', 'removeIf', 'clear', 'addAll', 'set', 'put', 'insert', 'shift', 'unshift', 'splice', 'delete', 'append', 'setLength', 'deleteCharAt', 'Add', 'Remove', 'RemoveAt', 'Insert', 'Clear', 'Enqueue', 'Dequeue', 'Push', 'Pop', 'AddRange', 'RemoveRange', 'Append', 'fill', 'sort', 'reverse', 'merge', 'computeIfAbsent']);

/**
 * A file as Python: { python, lines: [source line of each Python line], functions: Map(Python line -> { name, line }),
 * assumes: Map(Python line -> [assumption]) }, or { error, line } when it could not be read.
 */
export function cToPython(source, lang) {
  let file;
  try { file = parseC(String(source), lang); } catch (e) { if (!(e instanceof CParseError)) throw e; return { error: e.message, line: e.line }; }
  return new Writer(file, lang, String(source).split('\n')).run();
}

const SAME = 'lists or arrays kept in a set, as keys of a map, or looked for, where the language asks whether they are the same one (Core compares what is in them)';
const HELD = 'a key that is read from an object is in it (JavaScript gives undefined; Core stops)';
const FIXED = 'a list made with List.of or Arrays.asList is not added to or taken from afterwards (Java stops)';
const SORTED = 'a sorted map or set handed on as a plain one (Core would go through it in the order things were added)';
const COMPARED = { OrderBy: 1, OrderByDescending: 1, ThenBy: 1, ThenByDescending: 1, Contains: 1, SequenceEqual: 1, Order: 0, OrderDescending: 0, Distinct: 0, ToHashSet: 0, ToDictionary: 2 };
// JavaScript counts text in UTF-16 units: an emoji is two. These read its places exactly (a character past U+FFFF is two
// units), so "😀A".indexOf("A") is 2 and "😀A".includes("😀", 1) is false. A JavaScript place that falls inside an emoji can
// start or end only the empty text. Added to the program only when it uses them.
const U16 = {
  // (Integer.bitCount of a number that is 0 or more: how many of its binary digits are 1.)
  binary_ones: 'def binary_ones(n):\n    count = 0\n    while n > 0:\n        count += n % 2\n        n = n // 2\n    return count\n',
  // (A JavaScript number is a double: a whole number past 2^53 is the nearest one it can hold, a tie going to the even one.)
  js_value: 'def js_value(n):\n    m = -n if n < 0 else n\n    if m <= 9007199254740992:\n        return n\n    p = 1\n    while m // p >= 9007199254740992:\n        p *= 2\n    q = m // p\n    r = m % p\n    if r * 2 > p or (r * 2 == p and q % 2 == 1):\n        q += 1\n    m = q * p\n    if m >= 2 ** 1024:\n        raise ValueError("JavaScript reads this number as Infinity, which is not a whole number")\n    return -m if n < 0 else m\n',
  js_place: 'def js_place(s, t):\n    p = s.find(t)\n    if p < 0:\n        return -1\n    return sum(2 if ord(c) > 65535 else 1 for c in s[:p])\n',
  js_rest: 'def js_rest(s, k):\n    n = 0\n    i = 0\n    while i < len(s) and n < k:\n        n += 2 if ord(s[i]) > 65535 else 1\n        i += 1\n    return s[i:]\n',
  js_begins: 'def js_begins(s, t, k):\n    n = 0\n    i = 0\n    while i < len(s) and n < k:\n        n += 2 if ord(s[i]) > 65535 else 1\n        i += 1\n    if k > 0 and n > k:\n        return t == ""\n    return s[i:].startswith(t)\n',
  js_finishes: 'def js_finishes(s, t, k):\n    n = 0\n    i = 0\n    while i < len(s) and n < k:\n        n += 2 if ord(s[i]) > 65535 else 1\n        i += 1\n    if k > 0 and n > k:\n        return t == ""\n    return s[:i].endswith(t)\n',
};
class Writer {
  constructor(file, lang, src) {
    this.file = file; this.lang = lang; this.src = src; this.js = lang === 'typescript' || lang === 'javascript'; this.cs = lang === 'csharp';
    this.out = []; this.functions = new Map(); this.assumes = new Map(); this.depth = 0; this.heap = false; this.math = false; this.u16 = new Set();
    this.classes = new Map(); this.top = new Map(); this.values = new Map(); this.taken = new Set();
  }
  emit(text, line = this.line) { this.out.push({ text: '    '.repeat(this.depth) + text, line }); }

  // ── types ──
  t(a) {
    if (!a) return ANY;
    const x = (i) => this.t(a.args[i]), o = a.nullable ? { opt: true } : {};
    const n = a.name;
    if (n === '[]') return list(x(0), { arr: true, ...(a.grid ? { grid: true } : {}), ...o });
    if (n === '(tuple)') return T('tuple', { items: a.args.map((y) => this.t(y)), names: a.names ?? [], ...o });
    if (n === '(function)') return T('func', { params: (a.params ?? []).map((p) => this.t(p.type)), ret: this.t(a.ret), ...o });
    if (!this.js && !this.classes.has(n)) { const f = this.funcType(a); if (f) return { ...f, ...o }; }
    if (n === '(shape)' || n === '(other)') return ANY;
    if (this.js) {
      switch (n) {
        case 'number': return { ...NUM, ...o }; case 'bigint': return { ...LONG, ...o }; case 'string': return { ...STR, ...o }; case 'boolean': return { ...YES, ...o }; case 'void': return VOID;
        case 'Array': case 'ReadonlyArray': case 'Iterable': return list(x(0), o);
        case 'Map': case 'ReadonlyMap': return T('map', { key: x(0), of: x(1), ...o });
        case 'Record': return T('map', { key: x(0), of: x(1), record: true, ...o });
        case 'Set': case 'ReadonlySet': return T('set', { of: x(0), ...o });
        default:
      }
    } else {
      switch (n) {
        case 'int': return { ...INT, ...o }; case 'short': case 'byte': case 'sbyte': case 'uint': case 'ushort': return { ...INT, small: true, ...o }; case 'long': case 'ulong': case 'nint': return { ...LONG, ...o };
        case 'double': case 'float': return { ...DBL, ...o }; case 'decimal': return T('decimal', o); case 'char': return { ...CHR, ...o }; case 'boolean': case 'bool': return { ...YES, ...o };
        case 'void': return VOID; case 'var': return ANY; case 'string': case 'String': case 'CharSequence': return { ...STR, ...o };
        case 'Integer': case 'Short': case 'Byte': return T('int', { box: true, small: n !== 'Integer' }); case 'Long': return T('long', { box: true }); case 'Double': case 'Float': return T('double', { box: true }); case 'Character': return T('char', { box: true }); case 'Boolean': return T('bool', { box: true });
        case 'StringBuilder': case 'StringBuffer': return T('sb');
        case 'Deque': case 'ArrayDeque': return T('deque', { of: x(0), ...o }); case 'Queue': return T(this.cs ? 'queue' : 'deque', { of: x(0), ...o }); case 'Stack': return T('stack', { of: x(0), ...o });
        case 'LinkedList': if (this.cs) return list(x(0), { linked: true, ...o }); return T('deque', { of: x(0), both: true });
        case 'PriorityQueue': return T('pq', { of: x(0), by: this.cs ? x(1) : null, ...o });
        case 'List': case 'ArrayList': case 'Collection': case 'Iterable': case 'IList': case 'IEnumerable': case 'ICollection': case 'IReadOnlyList': case 'IReadOnlyCollection': case 'SequencedCollection': case 'Vector': return list(x(0), o);
        case 'Map': case 'HashMap': case 'LinkedHashMap': case 'Dictionary': case 'IDictionary': case 'IReadOnlyDictionary': case 'Hashtable': return T('map', { key: x(0), of: x(1), hash: n !== 'LinkedHashMap', ...o });
        case 'TreeMap': case 'SortedMap': case 'NavigableMap': case 'SortedDictionary': return T('map', { key: x(0), of: x(1), sorted: true });
        case 'Set': case 'HashSet': case 'LinkedHashSet': case 'ISet': return T('set', { of: x(0), hash: n !== 'LinkedHashSet', ...o });
        case 'TreeSet': case 'SortedSet': case 'NavigableSet': return T('set', { of: x(0), sorted: true });
        case 'Entry': case 'KeyValuePair': return T('tuple', { items: [x(0), x(1)], names: ['Key', 'Value'] });
        default:
      }
    }
    if (this.file.aliases?.has(n)) {
      // (type Less<T> = (a: T, b: T) => boolean: Less<number> has number for each T.)
      const alias = this.file.aliases.get(n), by = new Map((alias.gen ?? []).map((g, i) => [g, a.args[i] ?? { name: 'unknown', args: [] }]));
      const fill = (y) => (Array.isArray(y) ? y.map(fill) : y && typeof y === 'object' ? (by.has(y.name) && Array.isArray(y.args) && !y.args.length ? by.get(y.name) : Object.fromEntries(Object.entries(y).map(([k, v]) => [k, fill(v)]))) : y);
      return this.t(by.size ? { ...fill({ ...alias, gen: undefined }), ...(a.nullable ? { nullable: true } : {}) } : alias);
    }
    if (this.classes.get(n)?.c.kind === 'interface') { const by = [...this.classes.values()].filter((i) => i.c.bases?.includes(n)); if (by.length === 1) return T('rec', { cls: by[0].c.name, ...o }); return ANY; }
    if (this.classes.has(n)) return T('rec', { cls: n, ...(a.args?.length ? { args: a.args.map((y) => this.t(y)) } : {}), ...o });
    if (this.generic0?.has(n)) return { k: undefined, gen: n };
    // A class written in another file: only that it is one is known.
    if (/^[A-Z][a-z]/.test(n) && !this.classes.has(n) && !['Object', 'Function', 'Comparator', 'Iterator', 'Random', 'Symbol'].includes(n) && !a?.args?.length) return { k: undefined, ext: n, ...o };
    return ANY;
  }
  /** A type with what T stands for put in: list of T → list of whole numbers. */
  fill(t, by) {
    if (!t || !by?.size) return t;
    if (t.gen) return by.get(t.gen) ?? t;
    const out = { ...t }; for (const k of ['of', 'key', 'ret', 'by']) if (t[k] && typeof t[k] === 'object') out[k] = this.fill(t[k], by); for (const k of ['items', 'params', 'args']) if (Array.isArray(t[k])) out[k] = t[k].map((x) => this.fill(x, by));
    return out;
  }
  /** What each T stands for, when a value of type `is` is given where `t` is asked. */
  match(t, is, by) {
    if (!t || !is) return by;
    if (t.gen) { if (is.k && is.k !== 'null' && !by.has(t.gen)) by.set(t.gen, is); return by; }
    for (const k of ['of', 'key']) if (t[k] && is[k]) this.match(t[k], is[k], by);
    if (t.k === 'list' && is.k === 'text') return by;
    for (const k of ['items', 'args']) if (Array.isArray(t[k]) && Array.isArray(is[k])) t[k].forEach((x, i) => this.match(x, is[k][i], by));
    return by;
  }
  /** What a class's T is for this object of it. */
  turnOf(t) { const g = this.classes.get(t?.cls)?.c.generics ?? []; return new Map(g.map((n, i) => [n, t.args?.[i]]).filter(([, x]) => x?.k)); }
  /** Func<int, bool>, Predicate<T>, IntBinaryOperator: the types Java and C# have for a function kept as a value. */
  funcType(a) {
    const x = (i) => this.t(a.args[i]), n = a.name, F = (params, ret) => T('func', { params, ret }), N = a.args.length;
    if (this.cs) switch (n) {
      case 'Func': return N ? F(a.args.slice(0, -1).map((y) => this.t(y)), x(N - 1)) : null; case 'Action': return F(a.args.map((y) => this.t(y)), VOID);
      case 'Predicate': return F([x(0)], YES); case 'Comparison': return F([x(0), x(0)], INT); default: return null;
    }
    const p = /^(Int|Long|Double)(?=[A-Z])/.exec(n)?.[1], P = { Int: INT, Long: LONG, Double: DBL }[p], to = /^To(Int|Long|Double)(Bi)?Function$/.exec(n);
    if (to) return F(to[2] ? [x(0), x(1)] : [x(0)], { Int: INT, Long: LONG, Double: DBL }[to[1]]);
    switch (p ? n.slice(p.length) : n) {
      case 'Function': return p ? F([P], x(0)) : N ? F([x(0)], x(1)) : null; case 'BiFunction': return F([x(0), x(1)], x(2));
      case 'UnaryOperator': return F([P ?? x(0)], P ?? x(0)); case 'BinaryOperator': return F([P ?? x(0), P ?? x(0)], P ?? x(0));
      case 'Predicate': return F([P ?? x(0)], YES); case 'BiPredicate': return F([x(0), x(1)], YES);
      case 'Supplier': return F([], P ?? x(0)); case 'Consumer': return F([P ?? x(0)], VOID); case 'BiConsumer': return F([x(0), x(1)], VOID);
      case 'Runnable': return F([], VOID); case 'Comparator': return N ? F([x(0), x(0)], INT) : null;
      default: return null;
    }
  }
  /** The same type as Python writes it, for the Python translator to start from. */
  py(t) {
    switch (t?.k) {
      case 'int': case 'long': return 'int'; case 'num': return 'number'; case 'double': case 'decimal': return 'float'; case 'char': case 'text': return 'str'; case 'bool': return 'bool'; case 'void': return 'None';
      case 'sb': return t.items ? 'list[str]' : 'str'; case 'list': case 'deque': case 'stack': case 'queue': return `list[${this.py(t.of)}]`; case 'set': return `set[${this.py(t.of)}]`; case 'map': return `dict[${this.py(t.key)}, ${this.py(t.of)}]`;
      case 'tuple': return `tuple[${t.items.map((x) => this.py(x)).join(', ')}]`; case 'rec': return this.classes.get(t.cls).py; case 'func': return t.params ? `Callable[[${t.params.map((x) => this.py(x)).join(', ')}], ${this.py(t.ret)}]` : 'object'; default: return 'object';
    }
  }

  // ── the file ──
  run() {
    const all = []; const gather = (cs, inside) => { for (const c of cs) { all.push({ c, inside }); gather(c.classes ?? [], c); } };
    gather(this.file.classes, null);
    this.generic0 = new Set([...all.flatMap(({ c }) => [...(c.generics ?? []), ...c.methods.flatMap((m) => m.generics ?? [])]), ...this.file.functions.flatMap((f) => f.generics ?? [])]);
    for (const { c } of all) this.classes.set(c.name, { c, py: null, fields: new Map(), methods: new Map(), make: null });
    const name = (n) => { let s = snake(n); if (PY_WORDS.has(s)) s += '_'; const base = s; for (let k = 2; this.taken.has(s); k++) s = `${base}_${k}`; this.taken.add(s); return s; };
    for (const info of this.classes.values()) { info.py = info.c.name; this.taken.add(info.py); }
    for (const info of this.classes.values()) this.classShape(info);
    // A value that no function reads belongs to the steps the file runs, in the order they are written.
    const inFns = new Set(); for (const x of parts([this.file.functions.map((f) => [f.body, f.params]), all.map(({ c }) => [c.methods.map((m) => [m.body, m.params]), c.fields, c.params])])) if (x.k === 'name') inFns.add(x.v);
    const steps = [...this.file.values.filter((v) => v.init).map((v) => ({ line: v.line, v, s: { k: 'decl', vars: [{ ...v, target: v.name }], line: v.line } })), ...this.file.other].sort((a, b) => a.line - b.line);
    // public static void main(String[] args): where the program starts, so the file runs it (its inputs are not given).
    const starts = this.js || this.file.other.length ? [] : all.flatMap(({ c }) => c.methods.filter((m) => m.name === (this.cs ? 'Main' : 'main') && m.isStatic && m.body && m.params.length <= 1 && !some(m.body, (x) => x.k === 'name' && x.v === m.params[0]?.name)).map((m) => ({ c, m })));
    if (starts.length === 1) { const { c, m } = starts[0]; m.params = []; steps.push({ line: m.line, s: { k: 'expr', line: m.line, e: { k: 'call', f: { k: 'member', o: { k: 'name', v: c.name, line: m.line }, name: m.name, line: m.line }, args: [], line: m.line } } }); this.file.other = [steps.at(-1).s]; for (const v of this.file.values) inFns.add(v.name); }
    const main = this.file.other.length ? steps.filter((x) => !x.v || !inFns.has(x.v.name)) : [];
    for (const v of this.file.values) if (!main.some((x) => x.v === v)) this.values.set(v.name, { py: name(v.name), t: v.type ? this.t(v.type) : null, v, changes: v.changes, line: v.line });
    for (const [n, info] of this.classes) for (const f of info.c.fields.filter((x) => x.isStatic && info.c.kind !== 'shape')) { const val = { py: name(f.name), t: f.type ? this.t(f.type) : null, v: f, changes: !f.fixed, line: f.line, cls: n }; info.statics.set(f.name, val); }
    const fnList = [];
    const addFn = (m, info) => {
      if (m.body === null && !m.bad) return;
      const isMethod = info && info.isRecord && !m.isStatic;
      const f = { m, info, isMethod, params: m.params.map((p) => { const t = this.t(p.type); return t.k === 'sb' ? { ...t, items: true } : t; }), ret: m.ret ? this.t(m.ret) : ANY, py: null, line: m.line };
      f.py = isMethod ? (() => { let s = snake(m.name); if (PY_WORDS.has(s)) s += '_'; const base = s; for (let k = 2; info.pyNames.has(s); k++) s = `${base}_${k}`; info.pyNames.add(s); return s; })() : name(m.name);
      const home = info ? info.methods : this.top; (home.get(m.name) ?? home.set(m.name, []).get(m.name)).push(f);
      fnList.push(f);
    };
    for (const f of this.file.functions) addFn(f, null);
    for (const info of this.classes.values()) for (const m of info.c.methods) if (!m.ctor) addFn(m, info);
    // Values first, as Python reads them from the top; then the classes, then the functions.
    const body = this.out; this.out = [];
    for (const v of [...this.values.values(), ...[...this.classes.values()].flatMap((i) => [...i.statics.values()])]) this.value0(v);
    for (const info of this.classes.values()) this.klass(info, fnList.filter((f) => f.info === info && f.isMethod));
    for (const f of fnList.filter((x) => !x.isMethod)) this.func(f);
    void body;
    if (main.length) { this.begin({ m: { params: [], body: { k: 'block', body: main.map((x) => x.s) } }, info: null, isMethod: false, ret: VOID, top: true }); for (const x of main) this.step(x.s); if (this.over) this.notes.add(OVER[this.lang]); if (this.notes.size) this.assumes.set(0, [...this.notes]); }
    const head = [...(this.heap ? ['import heapq'] : []), ...(this.math ? ['import math'] : []), ...[...this.u16].sort().flatMap((h) => U16[h].split('\n'))].map((text) => ({ text, line: 1 }));
    const lines = [...head, ...this.out];
    const shift = (m) => new Map([...m].map(([k, v]) => [k + head.length, v]));
    return { steps: main.length > 0, python: lines.map((l) => l.text).join('\n') + '\n', lines: lines.map((l) => l.line), functions: shift(this.functions), assumes: shift(this.assumes), helpers: new Set(this.u16) };
  }
  value0(v) {
    this.line = v.line; this.begin(null);
    try {
      if (!v.v.init) { if (v.changes) no('a value that functions change'); no('a value with nothing in it yet'); }
      const x = this.e(v.v.init, v.t);
      v.t ??= x.t; if (v.t.k === null) v.t = x.t;
      if (this.pre.length) no('this value');
      this.emit(`${v.py} = ${x.s}`);
    } catch (e) { if (!(e instanceof No)) throw e; this.emit(`${v.py} = __not_read__(${q(e.message)})`); v.t ??= ANY; }
  }
  /** What a class holds, and how one is made. */
  classShape(info) {
    const c = info.c; info.statics = new Map(); info.pyNames = new Set(); info.refuse = c.refuse;
    const okBases = new Set(['Comparable', 'IComparable', 'IEquatable', 'Serializable', 'Cloneable']);
    const isOwn = (b) => this.classes.get(b)?.c.kind === 'interface' && !this.classes.get(b).c.methods.some((m) => m.body);
    if ((c.bases ?? []).some((b) => !okBases.has(b) && !isOwn(b))) info.refuse ??= `a class that builds on another one (${c.bases.join(', ')})`;
    if (c.kind === 'interface') { info.isRecord = false; info.refuse = null; return; }
    // (A C# struct is copied when it is given a name, handed on, or kept; Core shares one object. The same as long as none is changed.)
    if (this.cs && c.struct && this.filledIn(c)) info.refuse ??= 'a struct that is changed after it is made, which C# copies each time it is given a name or handed on';
    const own = [...(c.params ?? []).map((p) => ({ name: p.name, type: p.type, init: null, line: p.line, isStatic: false, fromParam: true })), ...c.fields.filter((f) => !f.isStatic || c.kind === 'shape')];
    // C# primary constructor: class Node(int key) { public int Key = key; } keeps the inputs only where a method reads them.
    info.isRecord = own.length > 0 || c.kind === 'record' || c.methods.some((m) => m.ctor);
    const names = new Set();
    const fieldName = (n) => { let s = snake(n.replace(/^_+/, '') || n); if (PY_WORDS.has(s) && !['next', 'id', 'type', 'min', 'max', 'sum', 'map', 'set', 'list', 'len', 'range', 'object', 'hash', 'input'].includes(s)) s += '_'; const b = s; for (let k = 2; names.has(s); k++) s = `${b}_${k}`; names.add(s); info.pyNames.add(s); return s; };
    const initNames = new Set(c.fields.filter((f) => f.init).map((f) => f.name));
    info.list = own.filter((f) => !(f.fromParam && c.kind !== 'record' && c.fields.length && !c.methods.some((m) => some(m.body, (x) => x.k === 'name' && x.v === f.name)))).map((f) => ({ ...f, py: fieldName(f.name) }));
    void initNames;
    for (const f of info.list) info.fields.set(f.name, { py: f.py, type: f.type });
    info.ctors = c.methods.filter((m) => m.ctor);
    // Each constructor only fills fields in from its inputs and fixed values: an object is then written with all its fields.
    const plan = (params, body) => {
      const set = new Map(), ps = new Set(params.map((p) => p.name));
      for (const s of body) {
        if (s.k === 'empty') continue;
        const e = s.k === 'expr' ? s.e : null; if (e?.k !== 'assign' || e.op !== '=') return null;
        const tgt = strip(e.target); const fname = tgt.k === 'member' && named(tgt.o, 'this') ? tgt.name : tgt.k === 'name' && info.fields.has(tgt.v) && !ps.has(tgt.v) ? tgt.v : null;
        if (!fname || !info.fields.has(fname) || set.has(fname)) return null;
        if (some(e.value, (x) => named(x, 'this') || (x.k === 'name' && info.fields.has(x.v) && !ps.has(x.v)) || ['inc', 'assign', 'lambda'].includes(x.k) || (x.k === 'call' && !['Array', 'fill'].includes(x.f?.name ?? x.f?.v)))) return null;
        set.set(fname, e.value);
      }
      return set;
    };
    const primary = c.params ? [{ params: c.params, set: new Map(c.kind === 'record' ? c.params.map((p) => [p.name, { k: 'name', v: p.name, line: p.line }]) : info.list.filter((f) => f.fromParam).map((f) => [f.name, { k: 'name', v: f.name, line: f.line }])) }] : null;
    const plans = primary ?? info.ctors.map((m) => ({ params: m.params, set: plan(m.params, m.body?.body ?? []) }));
    if (!plans.length) plans.push({ params: [], set: new Map() });
    info.plans = plans.every((p) => p.set && p.params.every((x) => [...p.set.values()].filter((v) => some(v, (y) => named(y, x.name))).length <= 1 || true)) ? plans : null;
    if (!info.plans && info.ctors.length > 1) info.refuse ??= 'a class with several constructors that do more than fill in fields';
  }
  /** Does anything outside a constructor change a field with a name this class has? */
  filledIn(c) {
    const names = new Set([...c.fields.map((f) => f.name), ...(c.params ?? []).map((p) => p.name)]), all = (cs) => cs.flatMap((x) => [x, ...all(x.classes ?? [])]);
    const set = (body, own) => some(body, (x) => { if (x.k !== 'assign' && x.k !== 'inc') return false; const t = strip(x.target ?? x.e); return (t?.k === 'member' && names.has(t.name)) || (own && t?.k === 'name' && names.has(t.v)); });
    return all(this.file.classes).some((x) => x.methods.some((m) => !(m.ctor && x === c) && set(m.body, x === c))) || set(this.file.functions.map((f) => f.body), false) || set(this.file.other, false);
  }
  zero(t) {
    switch (t?.k) { case 'int': case 'long': case 'num': return '0'; case 'double': case 'decimal': return '0.0'; case 'bool': return 'False'; case 'char': return no('a character that starts as the zero character'); default: return 'None'; }
  }
  zeroOf(type) { const t = this.t(type); return this.js || isRef(t) ? 'None' : this.zero(t); }
  klass(info, methods) {
    const c = info.c; this.line = c.line;
    if (info.refuse) { this.emit(`__not_read__(${q(info.refuse)})`, c.line); if (!info.isRecord) return; }
    if (!info.isRecord) return;
    this.emit(`class ${info.py}:`); this.depth++;
    const ps = info.plans ? info.list.map((f) => `${f.py}: ${this.py(this.t(f.type))}`) : null;
    this.functions.set(this.out.length + 1, { name: c.name, line: (info.ctors[0] ?? c).line });
    if (ps) {
      this.emit(`def __init__(${['self', ...ps].join(', ')}):`); this.depth++;
      for (const f of info.list) this.emit(`self.${f.py} = ${f.py}`, f.line);
      if (!info.list.length) this.emit('pass');
      this.depth--;
    } else {
      const m = info.ctors[0], f = { m, info, isMethod: true, params: m.params.map((p) => this.t(p.type)), ret: VOID, py: '__init__', line: m.line, ctor: true };
      this.out.length; this.func(f);
    }
    for (const f of methods) this.func(f);
    this.depth--;
  }

  // ── one function ──
  begin(f) {
    this.fn = f; this.pre = []; this.post = []; this.closed = 0; this.scopes = [new Map()]; this.names = new Set(); this.kindsOf = new Map(); this.loops = []; this.over = false; this.notes = new Set();
    this.assumesNow = this.notes;
    if (f === null) { const v = { size: 0 }; void v; }
    this.fnBody = f?.m?.body ?? null;
    this.sign = new Map();
  }
  func(f) {
    const { m } = f; this.line = m.line; this.begin(f);
    const at = this.out.length;
    // (A default worked out from something is given inside: nothing means "not given".)
    const worked = m.params.map((p) => p.dflt && some(p.dflt, (x) => ['name', 'call', 'member', 'index'].includes(x.k)));
    const ps = m.params.map((p, i) => { if (f.params[i].k === 'sb') f.params[i].items = true; const v = this.declare(p.name, f.params[i], p); if (worked[i]) return `${v.py}: ${this.py(f.params[i])} | None = None`; return `${v.py}: ${this.py(f.params[i])}${p.dflt ? ` = ${this.quietly(() => this.e(p.dflt, f.params[i]).s)}` : ''}`; });
    if (f.isMethod && m.property) this.emit('@property');
    const defLine = this.out.length + 1;
    const ret = f.ret.k && f.ret.k !== 'void' ? ` -> ${f.ret.opt || (f.ret.k === 'rec') ? `Optional[${this.py(f.ret)}]` : this.py(f.ret)}` : '';
    this.emit(`def ${f.py}(${[...(f.isMethod ? ['self'] : []), ...ps].join(', ')})${f.ctor ? '' : ret}:`, m.line);
    if (!f.ctor) this.functions.set(defLine, { name: m.name, line: m.line, cls: f.info?.c.name ?? null });
    this.depth++;
    if (m.bad) this.emit(`__not_read__(${q(m.bad)})`, m.badLine ?? m.line);
    else {
      if (f.ctor) for (const x of f.info.list) { this.line = x.line; if (x.fromParam) continue; if (!x.init && this.zeroOf(x.type) === 'None' && this.setFirst(m.body.body, x)) continue; this.emit(`self.${x.py} = ${x.init ? this.quietly(() => this.e(x.init, this.t(x.type)).s) : this.zeroOf(x.type)}`, x.line); }
      m.params.forEach((p, i) => { if (!worked[i]) return; const v = this.look(p.name).py; this.line = p.line ?? m.line; this.emit(`if ${v} is None:`, this.line); this.depth++; this.emit(`${v} = ${this.quietly(() => this.give(p.dflt, f.params[i]))}`, this.line); this.depth--; });
      this.body(m.body.body);
      if (this.out.length === defLine) this.emit('pass');
    }
    this.depth--;
    if (this.over) this.notes.add(OVER[this.lang]);
    if (this.notes.size) this.assumes.set(defLine, [...this.notes]);
    void at;
  }
  /** Does this constructor give the field its value before anything can read it? */
  setFirst(body, x) {
    const field = (e) => { e = strip(e); return (e?.k === 'member' && strip(e.o).v === 'this' && e.name === x.name) || (e?.k === 'name' && e.v === x.name && !this.js); };
    for (const s of body) {
      if (s.k === 'expr' && strip(s.e).k === 'assign' && strip(s.e).op === '=' && field(strip(s.e).target)) return !some(strip(s.e).value, (y) => field(y));
      if (s.k === 'return' || some(s, (y) => field(y) || (y.k === 'call' && (strip(y.f).k === 'name' || strip(strip(y.f).o ?? {}).v === 'this')) || (y.k === 'call' && y.args.some((z) => strip(z).v === 'this')))) return false;
    }
    return false;
  }
  quietly(fn) { try { return fn(); } catch (e) { if (!(e instanceof No)) throw e; return `__not_read__(${q(e.message)})`; } }
  note(text) { this.notes.add(text); }

  // ── names ──
  look(n) { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(n)) return this.scopes[i].get(n); return null; }
  declare(n, t, node) {
    let s = snake(n); if (PY_WORDS.has(s)) s += '_'; const base = s, kind = this.py(t) + (t?.k === 'pq' ? 'pq' : '');
    // The same name in another block is the same Python name when it holds the same kind of value.
    for (let k = 2; this.names.has(s) && this.kindsOf.get(s) !== kind || (this.taken.has(s) && !this.names.has(s)) || this.liveName(s); k++) s = `${base}${k}`;
    this.names.add(s); this.kindsOf.set(s, kind);
    const v = { n, py: s, t, node }; this.scopes.at(-1).set(n, v); return v;
  }
  liveName(s) { for (const sc of this.scopes) for (const v of sc.values()) if (v.py === s) return true; return false; }
  fresh(base) { let s = base; for (let k = 2; this.names.has(s) || this.taken.has(s); k++) s = `${base}${k}`; this.names.add(s); this.kindsOf.set(s, '?'); return s; }
  scoped(fn, loop = false) { const sc = new Map(); sc.loop = loop || this.loops?.length > 0; this.scopes.push(sc); try { return fn(); } finally { this.scopes.pop(); } }

  // ── steps ──
  body(ss) { this.scoped(() => { for (let i = 0; i < ss.length; i++) { i += this.pair(ss, i) ?? (this.step(ss[i]), 0); } }); }
  block(s) { const before = this.out.length; this.depth++; this.body(s.k === 'block' ? s.body : [s]); if (this.out.length === before) this.emit('pass'); this.depth--; }
  /** int[] best = new int[n]; Arrays.fill(best, -1); is one step: best = [-1] * n */
  pair(ss, i) {
    const a = ss[i], b = ss[i + 1];
    if (a.k !== 'decl' || a.vars.length !== 1 || a.vars[0].init?.k !== 'newArray' || a.vars[0].init.sizes.length !== 1 || b?.k !== 'expr') return null;
    const c = b.e; if (!(c.k === 'call' && c.f.k === 'member' && ((named(c.f.o, 'Arrays') && c.f.name === 'fill') || (named(c.f.o, 'Array') && c.f.name === 'Fill')) && c.args.length === 2 && named(c.args[0], a.vars[0].target))) return null;
    const v = strip(c.args[1]); if (!['num', 'name', 'bool', 'chr', 'str', 'un', 'member'].includes(v.k) || named(v, a.vars[0].target)) return null;
    this.line = a.line;
    return this.tried(() => { const t = this.t(a.vars[0].type), n = this.e(a.vars[0].init.sizes[0], INT), x = this.give(v, t.k ? t.of : this.t(a.vars[0].init.type).of); const va = this.declare(a.vars[0].target, t.k ? t : this.t(a.vars[0].init.type)); this.emit(`${va.py} = [${x}] * ${atom(n.s)}`); return 1; }) ?? null;
  }
  tried(fn) { const n = this.out.length, p = this.pre.length; try { return fn(); } catch (e) { if (!(e instanceof No)) throw e; this.out.length = n; this.pre.length = p; return null; } }
  step(s) {
    this.line = s.line; const at = this.out.length, depth = this.depth;
    this.pre = []; this.post = [];
    try { this.step1(s); }
    catch (e) {
      if (!(e instanceof No)) throw e;
      this.out.length = at; this.depth = depth;
      this.emit(`__not_read__(${q(e.message)})`, s.line);
      if (s.k === 'decl') for (const v of s.vars) for (const n of Array.isArray(v.target) ? v.target : [v.target]) if (n && !this.look(n)) this.declare(n, this.t(v.type));
    }
  }
  flushPre() { for (const p of this.pre) this.emit(p); this.pre = []; }
  flushPost() { for (const p of this.post) this.emit(p); this.post = []; }
  simple(fn) { this.canPost = true; let text; try { text = fn(); } finally { this.canPost = false; } this.flushPre(); if (text) for (const x of [].concat(text)) this.emit(x); this.flushPost(); }
  step1(s) {
    this.now = s;
    switch (s.k) {
      case 'empty': return;
      case 'bad': no(s.why);
      case 'block': this.body(s.body); return;
      case 'decl': for (const v of s.vars) { this.now = v; this.simple(() => this.decl(v)); } return;
      case 'expr': this.now = s.e; this.simple(() => this.effect(s.e)); return;
      case 'return': {
        if (!s.e) { this.emit('return'); return; }
        if (this.fn.ctor) no('a constructor that gives something back');
        const back = this.fn.ret; const x = back?.k === 'sb' ? (() => { const y = this.e(s.e, back); if (y.t.items) no('a text built in pieces that has two names'); return y.s; })() : this.give(s.e, back); this.flushPre(); this.emit(`return ${x}`); return;
      }
      case 'if': this.ifStep(s); return;
      case 'while': { this.loopWhile(s.test, s.body, []); return; }
      case 'do': {
        if (some(s.body, (x) => x.k === 'continue')) no('a do loop that skips to its next turn');
        this.emit('while True:'); this.loops.push({ update: [] }); this.depth++; this.scoped(() => { for (const x of s.body.k === 'block' ? s.body.body : [s.body]) this.step(x); this.line = s.line; this.pre = []; const c = this.cond(s.test); this.flushPre(); this.emit(`if not (${c}):`); this.depth++; this.emit('break'); this.depth--; }); this.depth--; this.loops.pop(); return;
      }
      case 'for': this.scoped(() => this.forStep(s), true); return;
      case 'each': this.scoped(() => this.each(s), true); return;
      case 'break': this.emit('break'); return;
      case 'continue': { const up = this.loops.at(-1)?.update ?? []; for (const u of up) this.step(u); this.emit('continue'); return; }
      case 'throw': this.raise(s.e); return;
      case 'switch': this.switchStep(s); return;
      case 'localFunc': this.localFunc(s); return;
      default: no(`a ${s.k} step`);
    }
  }
  raise(e) {
    e = strip(e);
    if (e.k === 'new' && e.args.length <= 2) { const a = e.args.find((x) => ['str', 'tmpl'].includes(strip(x).k) || (strip(x).k === 'bin')); if (!e.args.length || a) { const m = a ? this.e(a, STR) : null; this.flushPre(); this.emit(`raise ValueError(${m ? m.s : q(e.type?.name ?? 'error')})`); return; } }
    no('an error made this way');
  }
  ifStep(s) {
    const c = this.cond(s.test); this.flushPre();
    this.emit(`if ${c}:`); this.block(s.then);
    if (!s.else) return;
    if (s.else.k === 'if') {
      // else if: one chain, unless its test needs steps of its own first.
      const at = this.out.length; this.line = s.else.line; this.now = s.else; this.pre = [];
      const c2 = this.cond(s.else.test);
      if (!this.pre.length) { void c2; this.out.length = at; this.elif(s.else); return; }
    }
    this.emit('else:'); this.block(s.else);
  }
  elif(s) {
    this.line = s.line; this.now = s; const c = this.cond(s.test); if (this.pre.length) { this.pre = []; this.emit('else:'); this.depth++; this.step(s); this.depth--; return; }
    this.emit(`elif ${c}:`); this.block(s.then);
    if (!s.else) return; if (s.else.k === 'if') { this.elif(s.else); return; } this.emit('else:'); this.block(s.else);
  }
  loopWhile(test, body, update) {
    this.now = test; const before = this.pre; this.pre = [];
    const c = test ? this.cond(test) : 'True';
    const pre = this.pre; this.pre = before;
    this.loops.push({ update });
    const rest = () => { this.depth++; const at = this.out.length; this.scoped(() => { if (pre.length) { for (const p of pre) this.emit(p); this.emit(`if not (${c}):`); this.depth++; this.emit('break'); this.depth--; } const ss = body.k === 'block' ? body.body : [body]; this.body(ss); if (!endsAway(ss.at(-1))) for (const u of update) this.step(u); }); if (this.out.length === at) this.emit('pass'); this.depth--; };
    this.emit(pre.length ? 'while True:' : `while ${c}:`); rest(); this.loops.pop();
  }
  /** Is this name given another value (or, for a list, changed) anywhere in these steps? */
  changes(n, body, contents = false) {
    return some(body, (x) => ((x.k === 'assign' || x.k === 'inc') && (named(x.target ?? x.e, n) || (contents && strip(x.target ?? x.e).k === 'member' && rootName(x.target ?? x.e) === n) || (strip(x.target)?.k === 'list' && some(x.target, (y) => named(y, n)))))
      || (contents && x.k === 'call' && x.f.k === 'member' && rootName(x.f.o) === n && MUT.has(x.f.name)) || (contents && x.k === 'call' && !(x.f.k === 'member' && /^(Math|Integer|Character|String|Long|Number|Arrays|System|Console)$/.test(strip(x.f.o)?.v ?? '')) && x.args.some((a) => named(a, n))));
  }
  forStep(s) {
    const d = s.init.length === 1 && s.init[0].k === 'decl' && s.init[0].vars.length === 1 && typeof s.init[0].vars[0].target === 'string' ? s.init[0].vars[0] : null;
    const u = s.update.length === 1 ? strip(s.update[0].e) : null, test = strip(s.test);
    const stepBy = !d || !u ? null : u.k === 'inc' && named(u.e, d.target) ? (u.op === '++' ? 1 : -1) : u.k === 'assign' && named(u.target, d.target) && ['+=', '-='].includes(u.op) && numOf(u.value) > 0 ? (u.op === '+=' ? 1 : -1) * numOf(u.value) : null;
    const t = d ? (d.type && this.t(d.type).k ? this.t(d.type) : this.js && d.init ? this.typeOf(d.init) : d.init ? this.typeOf(d.init) : ANY) : null;
    if (d && d.init && stepBy && ['int', 'long', 'num'].includes(t.k) && test?.k === 'bin' && ['<', '<=', '>', '>=', '!='].includes(test.op) && named(test.l, d.target) && !this.changes(d.target, s.body) && this.steady(test.r, s.body, d.target) && (stepBy > 0 ? ['<', '<='] : ['>', '>=']).includes(test.op)) {
      const a = this.e(d.init, t), b = this.e(test.r, t);
      if (!this.pre.length && !(this.js && (a.frac || b.frac))) {
        const v = this.declare(d.target, t); v.nn = stepBy > 0 ? a.nn : (numOf(test.r) !== null && numOf(test.r) >= (test.op === '>' ? -1 : 0)) || b.nn;
        const end = test.op === '<=' ? `${atom(b.s)} + 1` : test.op === '>=' ? (numOf(test.r) !== null ? String(numOf(test.r) - 1) : `${atom(b.s)} - 1`) : b.s;
        const from = a.s === '0' && stepBy === 1 ? '' : `${a.s}, `;
        this.emit(`for ${v.py} in range(${from}${numOf(test.r) !== null && test.op === '<=' ? numOf(test.r) + 1 : end}${stepBy === 1 ? '' : `, ${stepBy}`}):`);
        this.loops.push({ update: [] }); this.block(s.body); this.loops.pop(); return;
      }
      this.pre = [];
    }
    for (const x of s.init) this.step(x);
    this.line = s.line; this.loopWhile(s.test, s.body, s.update);
  }
  /** The end of a counted loop is worked out once in Python: is it the same on every turn here? */
  steady(e, body, loopVar) {
    for (const x of parts(e)) {
      if (['inc', 'assign', 'lambda', 'new'].includes(x.k)) return false;
      if (x.k === 'name' && (x.v === loopVar || this.changes(x.v, body))) return false;
      if (x.k === 'index' && some(body, (y) => (y.k === 'assign' || y.k === 'inc') && strip(y.target ?? y.e).k === 'index')) return false;
      if (x.k === 'member' && !['length', 'Length', 'Count', 'size', 'MAX_VALUE'].includes(x.name) && some(body, (y) => (y.k === 'assign' || y.k === 'inc') && strip(y.target ?? y.e).k === 'member' && strip(y.target ?? y.e).name === x.name)) return false;
      if (x.k === 'member' && ['length', 'size', 'Count', 'Length'].includes(x.name)) { const r = rootName(x.o); const t = this.typeOf(x.o); if (t.k === 'text' || (t.arr && !this.js)) continue; if (!r || this.changes(r, body, true)) return false; }
      if (x.k === 'call') { const f = x.f; if (f.k === 'member' && ['length', 'size'].includes(f.name)) continue; if (f.k === 'member' && named(f.o, 'Math')) continue; return false; }
    }
    return true;
  }
  each(s) {
    const it = strip(s.iter);
    let targets = Array.isArray(s.target) ? s.target : null, src, et;
    const c = it.k === 'call' && it.f.k === 'member' ? it.f : null;
    const mapOf = (e) => { const t = this.typeOf(e); return t.k === 'map' ? t : null; };
    const pairs = (m, mt) => { const ms = this.e(m, null).s; this.order(mt); return mt.sorted ? `sorted(${ms}.items())` : `${ms}.items()`; };
    if (c && ['entrySet', 'entries'].includes(c.name) && mapOf(c.o)) { const mt = mapOf(c.o); src = pairs(c.o, mt); et = T('tuple', { items: [mt.key, mt.of], names: ['Key', 'Value'] }); }
    else if ((this.cs || this.js) && mapOf(it)) { const mt = mapOf(it); src = pairs(it, mt); et = T('tuple', { items: [mt.key, mt.of], names: ['Key', 'Value'] }); }
    else if (c && c.name === 'entries' && this.js) { const x = this.e(c.o); src = `enumerate(${x.s})`; et = T('tuple', { items: [INT, x.t.of ?? ANY] }); }
    else { const x = this.e(it); src = x.s; et = x.t.k === 'text' ? (this.js ? STR : CHR) : x.t.k === 'map' ? x.t.key : x.t.of ?? ANY; if (x.t.k === 'pq') no('goes through a priority queue in the order it happens to keep'); if (x.t.grid) no('goes through every place of a grid, row after row'); if (!this.js && LISTS.has(x.t.k) && !x.t.arr && this.grows(it, s.body)) no(`adds to or takes from a list while going through it, which ${this.cs ? 'C#' : 'Java'} stops`); if (x.t.k === 'stack' && this.cs) src = `reversed(${src})`; if (x.t.mode === 'stack') src = `reversed(${src})`; if (x.t.sorted) src = `sorted(${src})`; else this.order(x.t); if (this.js && x.t.k === 'text') this.units(); }
    if (s.type && this.t(s.type).k && !(et.k === 'tuple')) et = { ...et, ...this.t(s.type), of: this.t(s.type).of?.k ? this.t(s.type).of : et.of };
    this.flushPre();
    let text, first = null;
    if (targets) {
      const ts = et.k === 'tuple' ? et.items : targets.map(() => et.of ?? ANY);
      const one = (n, t) => (n === null || n === '_' ? this.fresh('unused') : Array.isArray(n) ? n.length === 1 ? no('one value taken out of a list inside another') : `(${n.map((m, i) => one(m, t?.items?.[i] ?? t?.of ?? ANY)).join(', ')})` : this.declare(n, t ?? ANY).py);
      const names = targets.map((n, i) => one(n, ts[i])).join(', ');
      if (targets.length === 1) { if (et.k !== 'tuple') this.note(ONE_PART); const row = this.fresh('row'); text = row; first = `${names} = ${row}[0]`; }
      else if (this.longer(et, rootName(it), targets.length)) { const row = this.fresh('row'); text = row; first = `${names} = ${row}[:${targets.length}]`; }
      else { if (et.k !== 'tuple') this.note('each item taken apart here has exactly as many parts as there are names'); text = names; }
    } else if (et.k === 'tuple' && et.names?.includes('Key') && !some(s.body, (x) => x.k === 'name' && x.v === s.target && !x.keep) === false && this.onlyParts(s.body, s.target)) {
      // for (var e : m.entrySet()): its key and value under names of their own.
      const v = { n: s.target, t: et, py: null }; const k = this.fresh('key'), val = this.fresh('value'); v.parts = [k, val]; this.scopes.at(-1).set(s.target, v); text = `${k}, ${val}`;
    } else { const v = this.declare(s.target, et); text = v.py; }
    this.emit(`for ${text} in ${src}:`);
    if (first) { this.depth++; this.emit(first); this.depth--; }
    this.loops.push({ update: [] }); this.block(s.body); this.loops.pop();
  }
  /** Is this list added to or taken from in the loop that goes through it (and the loop not left right after)? */
  grows(it, body) {
    const it1 = strip(it), hit = (s) => s.k === 'expr' && some(s.e, (x) => x.k === 'call' && x.f.k === 'member' && same(strip(x.f.o), it1) && MUT.has(x.f.name) && !['set', 'sort', 'Sort', 'Reverse'].includes(x.f.name));
    const look = (n) => { if (!n || typeof n !== 'object') return false; if (Array.isArray(n)) return n.some((s, i) => (hit(s ?? {}) ? !['return', 'throw', 'break'].includes(n[i + 1]?.k) : look(s))); return Object.entries(n).some(([k, v]) => (k !== 'e' && v && typeof v === 'object' && !Array.isArray(v) && hit(v)) || look(v)); };
    return look(body);
  }
  onlyParts(body, n) {
    let all = 0, used = 0;
    for (const x of parts(body)) { if (named(x, n) && x.k === 'name') all++; if (x.k === 'member' && strip(x.o)?.k === 'name' && strip(x.o).v === n && ['getKey', 'getValue', 'Key', 'Value'].includes(x.name)) used++; }
    return all === used;
  }
  order(t) { if (t.hash && (t.k === 'map' || t.k === 'set')) this.note(`the order in which a ${this.cs ? (t.k === 'map' ? 'Dictionary' : 'HashSet') : t.k === 'map' ? 'HashMap' : 'HashSet'} gives its items does not matter here (Core keeps the order they were added)`); }
  /** The two ends of a slice in JavaScript: one below 0 counts from the end. */
  ends(a) { for (const y of a) if (numOf(y) === null && !this.nn(y)) this.note(strip(y).k === 'un' && strip(y).op === '-' ? 'what is counted from the end is 1 or more (JavaScript reads -0 as the start)' : 'the ends of a slice are 0 or more (JavaScript counts one below 0 from the end)'); }
  units() { this.note('the text holds no characters that count as two (an emoji, say)'); }
  switchStep(s) {
    const subj = strip(s.subject); let x = this.e(subj); this.flushPre();
    if (!/^[\w.]+$/.test(x.s)) { const n = this.fresh('value'); this.emit(`${n} = ${x.s}`); x = { ...x, s: n }; }
    const cs = s.cases.map((c, i) => {
      let b = c.body; if (b.length === 1 && b[0].k === 'block') b = b[0].body;
      const last = b.at(-1);
      if (last?.k === 'break') b = b.slice(0, -1); else if (!c.arrow && i < s.cases.length - 1 && !endsAway(last)) no('a case that goes on into the next one');
      if (breaks(b)) no('a case that leaves the switch partway');
      return { ...c, body: b };
    });
    const dflt = cs.find((c) => !c.values), rest = cs.filter((c) => c.values);
    if (dflt && dflt !== cs.at(-1)) { if (!endsAway(dflt.body.at(-1)) && !dflt.arrow) void 0; }
    rest.forEach((c, i) => { this.emit(`${i ? 'elif' : 'if'} ${c.values.map((v) => `${x.s} == ${this.e(v, x.t).s}`).join(' or ')}:`, c.line); this.block({ k: 'block', body: c.body }); });
    if (dflt?.body.length) { if (!rest.length) { this.body(dflt.body); return; } this.emit('else:', dflt.line); this.block({ k: 'block', body: dflt.body }); }
  }
  // ── functions as values ──
  /** Does this function read a name that is made again on each turn of a loop? (Each turn's function has its own there.) */
  readsTurn(n, params) {
    const own = new Set(params); const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(walk); return; } if (x.k === 'decl') for (const y of x.vars) [].concat(y.target).flat(9).forEach((z) => own.add(z)); if (x.k === 'each') [].concat(x.target).flat(9).forEach((z) => own.add(z)); if (x.k === 'lambda') for (const p of x.params) [].concat(p.parts ?? p.name).flat(9).forEach((z) => own.add(z)); for (const [k, y] of Object.entries(x)) if (k !== 'type' && y && typeof y === 'object') walk(y); };
    walk(n);
    const at = (v) => { for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(v)) return this.scopes[i]; return null; };
    return some(n, (x) => x.k === 'name' && !own.has(x.v) && !!at(x.v)?.loop);
  }
  /** (a, b) => a < b, x -> { … }, Foo::bar where a value is wanted: a function of its own, given by its name. */
  little(e, want) {
    want = want?.k === 'func' ? want : null;
    if (e.k === 'ref') {
      const o = strip(e.o), ps = want?.params ?? no('a function given by its name (::) whose inputs Thunder cannot tell');
      const names = ps.map((_, i) => `x${i + 1}`), args = names.map((v) => ({ k: 'name', v, line: e.line }));
      const info = o.k === 'name' && !this.look(o.v) ? this.classes.get(o.v) : null, m = info?.methods.get(e.name)?.[0];
      const call = e.name === 'new' ? { k: 'new', type: { name: o.v, args: [] }, args, init: null, line: e.line }
        : (info && m && !m.isMethod) || (o.k === 'name' && o.v === 'this') || (o.k === 'name' && this.look(o.v)) || (o.k === 'name' && ['Math', 'Integer', 'String', 'Character', 'Long', 'Double'].includes(o.v) && !['length', 'isEmpty', 'toLowerCase', 'toUpperCase', 'trim', 'intValue', 'compareTo', 'equals'].includes(e.name)) ? { k: 'call', f: o.v === 'this' ? { k: 'name', v: e.name, line: e.line } : { k: 'member', o, name: e.name, line: e.line }, args, line: e.line }
        : o.k === 'member' && o.name === 'out' && named(o.o, 'System') ? { k: 'call', f: { k: 'member', o, name: e.name, line: e.line }, args, line: e.line }
        : { k: 'call', f: { k: 'member', o: args[0] ?? no('a function given by its name (::)'), name: e.name, line: e.line }, args: args.slice(1), line: e.line };
      e = { k: 'lambda', params: names.map((name) => ({ name, type: null })), ret: null, body: call, line: e.line };
    }
    if (e.params.some((p) => p.rest || p.dflt)) no('a small function with an input that may be left out');
    const types = e.params.map((p, i) => (p.type ? this.t(p.type) : null) ?? want?.params?.[i] ?? ANY).map((t, i) => (t.k ? t : want?.params?.[i] ?? t));
    const ret = e.ret ? this.t(e.ret) : want?.ret ?? ANY, type = T('func', { params: types, ret });
    if (this.peeking) return { s: 'None', t: type };
    if (this.readsTurn(e.body, e.params.map((p) => p.name))) no('a small function that reads a value made again on each turn of a loop (each turn has its own here; Core shares one)');
    const block = e.body.k === 'block', split = [];
    const params = e.params.map((p, i) => { if (!p.parts) return p.name === '_' ? { ...p, name: `unused${i || ''}` } : p; const name = `pair${i || ''}`; split.push({ k: 'decl', line: e.line, vars: [{ target: p.parts, type: null, init: { k: 'name', v: name, line: e.line }, line: e.line }] }); return { name, type: null }; });
    const steps = [...split, ...(block ? e.body.body : [ret.k === 'void' ? { k: 'expr', e: e.body, line: e.line } : { k: 'return', e: e.body, line: e.line }])];
    const was = [this.out, this.depth, this.line, this.now, this.functions, this.hint]; let lines, f;
    this.out = []; this.depth = 0; this.functions = new Map(); this.hint = null;
    try { f = this.localFunc({ fn: { k: 'method', name: `${was[5] ? `${snake(was[5]).replace(/^(?:is|has)_/, '')}_` : ''}rule`, params, ret: e.ret, body: { k: 'block', body: steps, line: e.line }, line: e.line } }, { params: types, ret, hidden: true }); lines = this.out; } finally { [this.out, this.depth, this.line, this.now, this.functions, this.hint] = was; }
    const bad = lines.map((l) => /__not_read__\("((?:[^"\\]|\\.)*)"\)/.exec(l.text)?.[1]).find(Boolean); if (bad) no(JSON.parse(`"${bad}"`));
    const one = lines.length === 2 && /^\s+return (.+)$/.exec(lines[1].text), head = /^def \w+\((.*?)\)(?: -> .*)?:$/.exec(lines[0].text);
    if (one && head) return { s: `(lambda${f.names.length ? ` ${f.names.join(', ')}` : ''}: ${one[1]})`, t: type };
    this.pre.push(...lines.map((l) => l.text));
    return { s: f.py, t: type };
  }
  /** A function written with a name, as a value. */
  asValue(f, n) {
    if (f.m.params.some((p) => p.dflt || p.rest)) no(`the function ${n} given as a value, while it has an input that may be left out`);
    if (f.local && f.m.body && this.readsTurn(f.m.body, f.m.params.map((p) => p.name))) no('a small function that reads a value made again on each turn of a loop (each turn has its own here; Core shares one)');
    return { s: f.py, t: T('func', { params: f.params, ret: f.ret }) };
  }
  /** check(x), less.test(a, b), this.less(a, b): calls the function a value holds. */
  callHeld(s, t, args) {
    if (args.some((a) => ['spread', 'out', 'named'].includes(a.k))) no('inputs given this way');
    if (t.params && this.js && args.length > t.params.length) no('a call with more inputs than the function has');
    return { s: `${s}(${args.map((a, i) => this.give(a, t.params?.[i])).join(', ')})`, t: t.ret ?? ANY };
  }

  localFunc(s, given = null) {
    const m = s.fn; if (!m.body) no('a function without steps');
    const f = { m, params: given?.params ?? m.params.map((p) => this.t(p.type)), ret: given?.ret ?? (m.ret ? this.t(m.ret) : ANY), py: null, line: m.line, local: true };
    if (given?.hidden) f.py = this.fresh(m.name); else { const v = this.declare(m.name, T('func', { f, params: f.params, ret: f.ret })); f.py = v.py; v.f = f; }
    const was = [this.fn, this.loops, this.pre, this.post, this.canPost]; this.fn = { ...f, info: was[0]?.info, isMethod: was[0]?.isMethod }; this.loops = []; this.pre = []; this.post = []; this.canPost = false;
    this.scopes.push(new Map());
    f.names = [];
    const ps = m.params.map((p, i) => { const v = this.declare(p.name, f.params[i]).py; f.names.push(v); return `${v}: ${this.py(f.params[i])}${p.dflt ? ` = ${this.e(p.dflt, f.params[i]).s}` : ''}`; });
    this.emit(`def ${f.py}(${ps.join(', ')})${f.ret.k && f.ret.k !== 'void' ? ` -> ${f.ret.opt || f.ret.k === 'rec' ? `Optional[${this.py(f.ret)}]` : this.py(f.ret)}` : ''}:`);
    this.functions.set(this.out.length, { name: m.name, line: m.line });
    this.depth++;
    const inner = new Set(m.params.map((p) => p.name)); for (const x of parts(m.body)) if (x.k === undefined) void x;
    const declared = new Set(inner); (function walk(n) { if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { n.forEach(walk); return; } if (n.k === 'decl') for (const y of n.vars) for (const z of [].concat(y.target)) declared.add(z); if (n.k === 'each') for (const z of [].concat(n.target)) declared.add(z); for (const [k, y] of Object.entries(n)) if (k !== 'type' && y && typeof y === 'object') walk(y); })(m.body);
    const outer = new Set();
    for (const x of parts(m.body)) if (x.k === 'assign' || x.k === 'inc') { const ts = strip(x.target ?? x.e).k === 'list' ? strip(x.target).items : [x.target ?? x.e]; for (const t of ts) { const n = strip(t)?.k === 'name' ? strip(t).v : null; const o = n && this.look(n); if (o && !inner.has(n) && o.py) { if (declared.has(n)) continue; outer.add(o.py); } } }
    for (const x of parts(m.body)) if (x.k === 'call' && x.f.k === 'member' && ['append', 'reverse', 'setLength', 'deleteCharAt', 'insert', 'Append', 'Clear', 'Insert', 'Remove'].includes(x.f.name)) { const n = rootName(x.f.o), o = n && this.look(n); if (o?.t?.k === 'sb' && !o.t.items && !declared.has(n)) outer.add(o.py); }
    if (outer.size) this.emit(`nonlocal ${[...outer].join(', ')}`);
    const at = this.out.length;
    this.body(m.body.body);
    if (this.out.length === at) this.emit('pass');
    this.depth--; this.scopes.pop();
    [this.fn, this.loops, this.pre, this.post, this.canPost] = was;
    return f;
  }

  /** JavaScript lets [a, b] take the first two of something longer: is it longer, as far as the code shows? */
  longer(t, root, n) {
    if (!this.js) return false;
    if (t.k === 'tuple') return t.items.length > n;
    return !!root && some(this.fnBody, (x) => { const on = x.k === 'each' ? x.target ?? x.targets : x.k === 'decl' ? null : undefined; if (on === undefined) return false;
      const pairs = x.k === 'each' ? [[x.targets ?? x.target, x.it ?? x.iter ?? x.e]] : (x.vars ?? []).map((v) => [v.target, v.init]);
      return pairs.some(([names, from]) => Array.isArray(names) && names.length > n && from && rootName(from) === root); });
  }
  decl(v) {
    if (Array.isArray(v.target)) {
      if (!v.init) no('names without values');
      const x = this.e(v.init); const ts = v.types ? v.types.map((t) => this.t(t)) : x.t.k === 'tuple' ? x.t.items : v.target.map(() => x.t.of ?? ANY);
      const cut = this.longer(x.t, rootName(v.init), v.target.length) ? `[:${v.target.length}]` : '';
      if (x.t.k !== 'tuple' && !cut) this.note('what is taken apart has exactly as many parts as there are names');
      if (v.target.length === 1) { this.note('positions are inside the list (JavaScript gives undefined outside it; Core stops)'); const n = v.target[0]; return `${n === null || n === '_' ? this.fresh('unused') : this.declare(n, ts[0]?.k ? ts[0] : x.t.items?.[0] ?? ANY).py} = ${atom(x.s)}[0]`; }
      return `${v.target.map((n, i) => (n === null || n === '_' ? this.fresh('unused') : this.declare(n, ts[i]?.k ? ts[i] : x.t.items?.[i] ?? ANY).py)).join(', ')} = ${cut ? atom(x.s) : x.s}${cut}`;
    }
    let t = v.type ? this.t(v.type) : ANY;
    if (!v.init) { if (this.js && !v.type) t = ANY; this.declare(v.target, this.refine(t, v.target, null)); return null; }
    const init = strip(v.init);
    if (!t.k) t = this.typeOf(init);
    t = this.refine(t, v.target, init);
    if (!this.js) this.waits(init, v);
    this.giving = true; let s; try { s = this.give(v.init, t); } finally { this.giving = false; }
    const d = this.declare(v.target, t); if (!this.js && init.k === 'call' && init.f.k === 'member' && t.k === 'text' && this.typeOf(init.f.o).k === 'map' && init.f.name === 'get') d.t = { ...t, may: true };
    if (this.js && t.k === 'num') d.frac = this.typeOf(init).frac;
    return `${d.py} = ${s}`;
  }
  /** var q = xs.Where(…): worked out each time it is gone through, so nothing it reads may change here. */
  waits(init, v) {
    const LAZY = this.cs ? /^(?:Where|Select|SelectMany|OrderBy|OrderByDescending|ThenBy|ThenByDescending|Order|Take|Skip|Concat|Append|Prepend|Distinct|Reverse)$/ : /^(?:stream|filter|map|mapToInt|mapToObj|sorted|limit|skip|boxed|distinct)$/;
    if (init.k !== 'call' || init.f.k !== 'member' || !LAZY.test(init.f.name) || (!this.cs && !some(init, (x) => x.k === 'call' && x.f.k === 'member' && x.f.name === 'stream'))) return;
    const t = this.typeOf(init); if (!LISTS.has(t.k)) return;
    const own = new Set(); for (const x of parts(init)) if (x.k === 'lambda') for (const p of x.params) own.add(p.name);
    for (const x of parts(init)) if (x.k === 'name' && !own.has(x.v) && x.v !== v.target && this.look(x.v) && (this.changes(x.v, this.fnBody, true) || some(this.fnBody, (y) => ['assign', 'inc'].includes(y.k) && strip(y.target ?? y.e).k === 'index' && rootName(y.target ?? y.e) === x.v))) no(`a ${this.cs ? 'query' : 'stream'} kept under a name while ${x.v} changes (it is worked out when it is used, not when it is written)`);
  }
  /** What is known about a queue from how it is made and used: a stack only, or ordered by a key. */
  refine(t, n, init) {
    const made = init && ['map', 'set', 'list'].includes(t.k) ? this.typeOf(init) : null;
    if (made?.sorted && !t.sorted) { if (made.k !== t.k || this.changes(n, this.fnBody)) no(SORTED); t = { ...t, sorted: true, hash: false }; }
    if (made?.fixed) t = { ...t, fixed: made.fixed };
    const uses = () => { const out = new Set(); for (const x of parts(this.fnBody)) { if (x.k === 'call' && x.f.k === 'member' && named(x.f.o, n)) out.add(x.f.name); if (x.k === 'each' && named(x.iter, n)) out.add('(each)'); if (x.k === 'call' && x.args.some((a) => named(a, n))) out.add('(given)'); if (x.k === 'new' && x.args.some((a) => named(a, n))) out.add('(given)'); } return out; };
    if (t.k === 'deque' && !this.js) { const u = uses(); if ([...u].every((m) => ['push', 'pop', 'peek', 'isEmpty', 'size', 'clear', 'contains'].includes(m)) && u.has('push')) return { ...t, mode: 'stack' }; }
    if (t.k === 'pq') { const it = init?.k === 'new' ? { ...(init.type?.args?.length ? this.t(init.type) : {}) } : {}; const r = { ...t, ...(it.of?.k ? { of: it.of } : {}) }; r.how = this.pqOrder(r, init); return r; }
    if (t.k === 'sb') { const u = uses(); if (u.has('(given)') && some(this.fnBody, (x) => x.k === 'call' && x.args.some((a) => named(a, n)) && !(x.f.k === 'member' && ['append', 'add', 'println'].includes(x.f.name)))) return { ...t, items: true }; }
    return t;
  }

  // ── a step that does something ──
  effect(e) {
    e = strip(e);
    if (e.k === 'assign') return this.assign(e);
    if (e.k === 'inc') { const t = this.e(e.e); if (t.t.k === 'char') no('a character counted up'); if (t.t.small || (!this.js && isInt(t.t))) this.over = true; return `${this.place(e.e)} ${e.op[0]}= 1`; }
    if (e.k === 'call') { const r = this.call(e, true); if (r.steps) return r.steps; return r.s; }
    if (e.k === 'cond') no('a choice (? :) written as a step');
    if (e.k === 'bin' && e.op === '&&') { const c = this.cond(e.l); this.flushPre(); this.emit(`if ${c}:`); this.depth++; const x = this.effect(e.r); this.flushPre(); for (const y of [].concat(x)) this.emit(y); this.depth--; return null; }
    if (e.k === 'member' && e.maybe) no('?. written as a step');
    return no('a value that is worked out and not used');
  }
  place(t, value = null) {
    t = strip(t);
    if (t.k === 'name') { const v = this.look(t.v); if (v) { if (!v.py) no('an entry changed while going through a map'); return v.py; } const f = this.fieldHere(t.v); if (f) return `self.${f.py}`; const s = this.staticHere(t.v); if (s) return no(`changes ${t.v}, a value every function shares`); return no(`changes ${t.v}, which is not a name Thunder knows here`); }
    if (t.k === 'index') { const o = this.e(t.o); if (o.t.k === 'text') no('a letter of a text set in place'); if (o.t.k === 'sb') no('a letter of a text set in place'); if (this.js && LISTS.has(o.t.k)) this.note('positions are inside the list (JavaScript gives undefined outside it; Core stops)'); if (value && some(t.o, (x) => x.k === 'call' && this.mutates(x)) && this.calls(value)) no('a place and a value that both change something'); const k = this.key(t.i, o); return `${atom(o.s)}[${value ? this.ahead(t.i, value, k) : k}]`; }
    if (t.k === 'member') { if (this.cs && this.typeOf(t.o).k === 'tuple') no('a part of a tuple changed in place (C# copies a tuple when it is given a name)'); return this.member(t).s; }
    return no('this place to keep a value');
  }
  /** Is this a text builder that already has a name, not one that was just made? */
  alias(e) { e = strip(e); if (e.k === 'call') return e.f.k === 'member' && this.typeOf(e.f.o).k === 'sb' && this.alias(e.f.o); return ['name', 'member', 'index', 'cond'].includes(e.k); }
  /** The position in a list, or the key of a map. */
  key(i, o) {
    i = strip(i);
    if (i.k === 'fromEnd') { const n = numOf(i.e); if (n) return `-${n}`; return `len(${o.s}) - ${atom(this.int(i.e))}`; }
    if (o.t.k === 'map') return this.give(i, o.t.key);
    const x = this.e(i, INT); if (x.t.k === 'text') no('a field chosen by its name'); if (x.frac) this.note('positions are whole numbers');
    if (this.js && (!x.nn || i.k !== 'name')) this.note('positions are inside the list (JavaScript gives undefined outside it; Core stops)');
    return this.asInt(x);
  }
  int(e) { return this.asInt(this.e(e, INT)); }
  asInt(x) { return x.t.k === 'char' ? this.ord(x.s) : x.s; }
  ord(s) { return /^chr\(([^()]|\([^()]*\))*\)$/.test(s) ? s.slice(4, -1) : `ord(${s})`; }
  assign(e) {
    const tg = strip(e.target);
    if (tg.k === 'list' || tg.k === 'tuple') {
      const v = strip(e.value); if (e.op !== '=') no('this step');
      const ps = tg.items.map((x) => this.place(x));
      if (['list', 'tuple'].includes(v.k) && v.items.length === ps.length && !v.items.some((x) => x.k === 'spread')) return `${ps.join(', ')} = ${v.items.map((x, i) => this.give(x, this.typeOf(tg.items[i]))).join(', ')}`;
      const x = this.e(v); return ps.length === 1 ? `${ps[0]} = ${atom(x.s)}[0]` : `${ps.join(', ')} = ${x.s}`;
    }
    // StringBuilder and friends are text here.
    if (tg.k === 'member' && tg.name === 'length' && this.js) no('a list made shorter by setting its length');
    const p = this.place(tg, e.op === '=' ? e.value : null), t = this.typeOf(tg);
    if (e.op === '=') { const v = strip(e.value); if (v.k === 'assign' && v.op === '=') { const inner = this.assign(v); this.pre.push(...[].concat(inner)); return `${p} = ${this.place(v.target)}`; } return `${p} = ${this.give(e.value, t)}`; }
    if (['??=', '&&=', '||='].includes(e.op)) { if (e.op !== '??=') no(e.op); return [`if ${p} is None:`, `    ${p} = ${this.give(e.value, t)}`]; }
    const op = e.op.slice(0, -1);
    if (t.k === 'text') { if (op !== '+') no(`${e.op} on text`); return `${p} += ${this.text(e.value)}`; }
    const v = this.e(e.value, t);
    if (t.k === 'char') { if (!['+', '-'].includes(op)) no(`${e.op} on a character`); return `${p} = chr(ord(${p}) ${op} ${atom(this.asInt(v))})`; }
    if (t.k === 'bool' && ['|', '&', '^'].includes(op)) { if (op === '^') return `${p} = ${p} != ${atom(v.s)}`; if (/\(/.test(v.s) && this.calls(e.value)) { const n = this.fresh('also'); this.pre.push(`${n} = ${v.s}`); return `${p} = ${p} ${op === '|' ? 'or' : 'and'} ${n}`; } return `${p} = ${p} ${op === '|' ? 'or' : 'and'} ${atom(v.s)}`; }
    const r = this.asInt(v);
    if (!this.js && isInt(t) && ['double', 'decimal'].includes(v.t.k)) no('a decimal added into a whole number, which drops what is after the point');
    switch (op) {
      case '/': if (!this.js && isInt(t) && isInt(v.t)) return `${p} = __quot__(${p}, ${r})`; return `${p} /= ${atom(r)}`;
      case '%': return `${p} = ${this.rem({ s: p, t, nn: this.nn(tg) }, { ...v, s: r, nn: this.nn(e.value), n: numOf(e.value) })}`;
      case '+': case '-': case '*': if (numOf(e.value) === null || op === '*' || !this.js) this.over ||= isInt(t) || t.k === 'num'; return `${p} ${op}= ${r}`;
      case '<<': this.over = true; return `${p} <<= ${r}`;
      case '>>': case '&': case '|': case '^': return `${p} ${op}= ${r}`;
      case '>>>': this.note(`${snake(rootName(tg) ?? 'the number')} is 0 or more when its bits are moved right (>>>)`); return `${p} >>= ${r}`;
      case '**': return `${p} **= ${r}`;
      default: return no(`${e.op}`);
    }
  }
  /** a[st.pop()] = st.pop(): Java, C#, and JavaScript work out the place first, Core the value. */
  ahead(place, value, text) {
    if (this.peeking || /^-?\d+$/.test(text)) return text;
    const moves = (x) => x.k === 'inc' || x.k === 'assign' || (x.k === 'call' && this.mutates(x));
    if (!some(value, moves)) return text;
    const work = some(place, (x) => ['call', 'index', 'member'].includes(x.k)), set = some(place, (x) => x.k === 'name' && some(value, (y) => ['inc', 'assign'].includes(y.k) && named(y.target ?? y.e, x.v)));
    if (!work && !set) return text;
    const n = this.fresh('place'); this.pre.push(`${n} = ${text}`); return n;
  }
  /** Can this call change something that others see? */
  mutates(x, busy = new Set()) {
    const f = strip(x.f), name = f.k === 'name' ? f.v : f.name;
    const own = [...(this.top.get(name) ?? []), ...[...this.classes.values()].flatMap((c) => c.methods.get(name) ?? [])];
    if (!own.length) return f.k === 'name' ? !!this.look(name) : MUT.has(name) || /^(?:print|println|WriteLine|Write|log)$/.test(name);
    if (busy.has(name)) return false; busy.add(name);
    return own.some((g) => some(g.m.body, (y) => ((y.k === 'assign' || y.k === 'inc') && strip(y.target ?? y.e)?.k !== 'name') || ((y.k === 'assign' || y.k === 'inc') && this.staticName(strip(y.target ?? y.e)?.v)) || (y.k === 'call' && this.mutates(y, busy))));
  }
  staticName(n) { return this.values.has(n) || [...this.classes.values()].some((c) => c.statics?.has(n) || c.fields?.has(n)); }
  calls(e) { return some(e, (x) => ['call', 'assign', 'inc', 'new'].includes(x.k)); }

  // ── values ──
  /** A value given to something of type t: a character into a whole number is its code, a missing entry is nothing. */
  give(e, t) {
    const s0 = strip(e);
    if (t && isRef(t) && s0.k === 'call' && s0.f.k === 'member') { const g = this.maybeMissing(s0); if (g) return g; }
    const x = this.e(e, t);
    if (!t?.k) return x.s;
    if (x.t.sorted && !t.sorted && ['map', 'set', 'list'].includes(t.k)) no(SORTED);
    if (this.cs && x.t.k === 'stack' && t.k === 'list') return `list(reversed(${x.s}))`;
    if (x.t.fixed && !t.fixed && t.k === 'list' && !this.giving) this.note(FIXED);
    // (One builder with two names, or one that another function adds to, is one text in Java and C#.)
    if (t.k === 'sb' && x.t.k === 'sb' && !!t.items !== !!x.t.items) no('a text built in pieces that has two names');
    if (t.k === 'sb' && x.t.k === 'sb' && !t.items && this.alias(e)) no('a text built in pieces that has two names');
    if (isInt(t) && t.k !== 'char' && x.t.k === 'char') return this.ord(x.s);
    if (t.k === 'char' && ['int', 'long'].includes(x.t.k)) return numOf(e) !== null ? `chr(${x.s})` : `chr(${x.s})`;
    if (t.k === 'text' && x.t.k === 'char') return x.s;
    if (!this.js && ['int', 'long'].includes(t.k) && ['double', 'decimal'].includes(x.t.k)) no('a decimal where a whole number is kept');
    return x.s;
  }
  /** counts[w] where w may not be a key of the object: what is used then instead. */
  missing(at, dflt) { const o = this.e(at.o); return { s: `${atom(o.s)}.get(${this.key(at.i, o)}, ${dflt})`, t: { ...o.t.of, opt: false } }; }
  /** map.get(key), queue.poll(), and queue.peek() may give null: written so it can be told. */
  maybeMissing(c) {
    const o = strip(c.f.o), t = this.typeOf(o), m = c.f.name;
    if (t.k === 'map' && m === 'get' && c.args.length === 1) return `${atom(this.e(o).s)}.get(${this.give(c.args[0], t.key)})`;
    return null;
  }
  cond(e) {
    const s = strip(e);
    if (s.k === 'bin' && (s.op === '&&' || s.op === '||')) {
      const l = this.cond(s.l), before = this.pre, post = this.post; this.pre = []; this.post = [];
      const was = this.canPost; this.canPost = false; const r = this.cond(s.r); this.canPost = was;
      const extra = this.pre; this.pre = before; this.post = post;
      if (extra.length) { const b = this.fresh(s.op === '&&' ? 'both' : 'either'); this.pre.push(`${b} = ${l}`, `if ${s.op === '&&' ? b : `not ${b}`}:`, ...extra.map((x) => `    ${x}`), `    ${b} = ${r}`); return b; }
      return `${this.group(l, s.op, s.l)} ${s.op === '&&' ? 'and' : 'or'} ${this.group(r, s.op, s.r)}`;
    }
    if (s.k === 'un' && s.op === '!') { const c = this.cond(s.e); return `not ${atom(c)}`; }
    if (this.js && s.k === 'index') { const m = this.typeOf(s.o); if (m.k === 'map' && m.record && !m.of.opt && ['bool', 'num', 'text'].includes(m.of.k)) { const g = this.missing(s, { bool: 'False', num: '0', text: '""' }[m.of.k]); return m.of.k === 'bool' ? g.s : this.truthy(g); } if (m.k === 'map' && m.record) { const x = this.e(s.o); return `${atom(x.s)}.get(${this.key(s.i, x)}) is not None`; } }
    const x = this.e(s, YES);
    if (this.js && x.t.k !== 'bool') return this.truthy(x);
    return x.s;
  }
  group(text, op, e) { const s = strip(e); return s.k === 'bin' && ['&&', '||'].includes(s.op) && s.op !== op ? `(${text})` : /^not |^\(|lambda| if /.test(text) ? `(${text})` : text; }
  truthy(x) {
    switch (x.t.k) {
      case 'num': case 'int': return x.t.opt ? no('a number that may be missing, used as yes or no') : `${atom(x.s)} != 0`;
      case 'text': return x.t.opt ? no('text that may be missing, used as yes or no') : `${atom(x.s)} != ""`;
      case 'rec': case 'list': case 'map': case 'set': case 'tuple': return `${atom(x.s)} is not None`;
      default: return x.t.opt ? `${atom(x.s)} is not None` : no('a value of a kind Thunder cannot tell, used as yes or no');
    }
  }
  /** Integer.compare, String.Compare: the language's own order, not a comparator that was given (by.compare). */
  ownOrder(o) { o = strip(o); return o.k === 'name' && !this.look(o.v) && /^(?:Integer|Long|Double|Float|Short|Byte|Character|Boolean|String|string)$/.test(o.v); }
  nn(e) { return this.nonneg(e, new Set()); }
  nonneg(e, busy) {
    e = strip(e);
    switch (e.k) {
      case 'num': return true; case 'chr': return true;
      case 'bin': if (['+', '*', '/', '>>', '|', '<<'].includes(e.op)) return this.nonneg(e.l, busy) && this.nonneg(e.r, busy); if (e.op === '%') return this.nonneg(e.l, busy); if (e.op === '&') return this.nonneg(e.l, busy) || this.nonneg(e.r, busy); return false;
      case 'cond': return this.nonneg(e.then, busy) && this.nonneg(e.else, busy);
      case 'cast': return this.t(e.type).k !== 'double' ? this.nonneg(e.e, busy) : this.nonneg(e.e, busy);
      case 'member': return ['length', 'Length', 'Count', 'size'].includes(e.name) || (e.name === 'MAX_VALUE' || e.name === 'MaxValue');
      case 'call': { const f = e.f; if (f.k !== 'member') return false; if (['length', 'size', 'Count', 'charCodeAt', 'bitCount'].includes(f.name)) return true; if (named(f.o, 'Math') && ['max'].includes(f.name)) return e.args.some((a) => this.nonneg(a, busy)); if (named(f.o, 'Math') && ['min', 'floor', 'ceil', 'trunc'].includes(f.name)) return e.args.every((a) => this.nonneg(a, busy)); if (named(f.o, 'Math') && ['abs', 'Abs', 'sqrt', 'floorMod'].includes(f.name)) return true; return f.name === 'charAt'; }
      case 'index': return this.typeOf(e.o).k === 'text';
      case 'name': {
        const v = this.look(e.v); if (!v) return false; if (v.t?.k === 'char') return true; if (v.nn) return true; if (busy.has(v)) return true; if (!this.fnBody || !v.py || this.fn?.m?.params.some((p) => p.name === e.v)) return false;
        busy.add(v); let seen = 0;
        for (const x of parts(this.fnBody)) {
          const bad = () => { busy.delete(v); return false; };
          if (x.target === e.v && x.init) { seen++; if (!this.nonneg(x.init, busy)) return bad(); }
          if (x.k === 'decl') for (const y of x.vars) { if (y.target === e.v) { if (y.init) { seen++; if (!this.nonneg(y.init, busy)) return bad(); } } else if (Array.isArray(y.target) && y.target.includes(e.v)) return bad(); }
          if (x.k === 'each' && [].concat(x.target).flat().includes(e.v)) return bad();
          if (x.k === 'inc' && named(x.e, e.v) && x.op === '--') return bad();
          if (x.k === 'assign' && named(x.target, e.v) && !(['=', '+=', '*=', '/=', '>>=', '%=', '<<=', '|='].includes(x.op) && (x.op === '%=' || this.nonneg(x.value, busy)))) return bad();
          if (x.k === 'assign' && ['list', 'tuple'].includes(strip(x.target).k) && some(x.target, (y) => named(y, e.v))) return bad();
          if (x.k === 'lambda' && x.params.some((p) => p.name === e.v)) return bad();
        }
        busy.delete(v); return seen > 0;
      }
      default: return false;
    }
  }
  typeOf(e) { const keep = [this.pre, this.post, this.over, this.notes, this.canPost, this.peeking, this.names, this.kindsOf]; this.pre = []; this.post = []; this.notes = new Set(); this.peeking = true; this.names = new Set(this.names); this.kindsOf = new Map(this.kindsOf); try { return this.e(e).t ?? ANY; } catch (x) { if (!(x instanceof No)) throw x; return ANY; } finally { [this.pre, this.post, this.over, this.notes, this.canPost, this.peeking, this.names, this.kindsOf] = keep; } }

  e(e, want = null) {
    switch (e.k) {
      case 'paren': { const x = this.e(e.e, want); return x; }
      case 'raw': return e.x;
      case 'isA': {
        const x = this.e(e.l), ty = this.t(e.type); if (!x.t.opt || !(e.type === null || ty.k === x.t.k)) no('a test of what kind a value is (is)');
        if (!e.name) return { s: `${atom(x.s)} is${e.neg ? '' : ' not'} None`, t: YES };
        if (this.peeking) return { s: 'True', t: YES };
        const was = this.scopes; const v = this.declare(e.name, { ...x.t, opt: false }); void was; this.pre.push(`${v.py} = ${x.s}`); return { s: `${v.py} is${e.neg ? '' : ' not'} None`, t: YES };
      }
      case 'sure': { const was = this.surely; this.surely = strip(e.e).k === 'call'; let x; try { x = this.e(e.e, want); } finally { this.surely = was; } return { ...x, t: { ...x.t, opt: false } }; }
      case 'num': { const whole = e.whole; return { s: e.suffix === 'f' || e.suffix === 'd' || e.suffix === 'm' ? (/[.e]/i.test(e.v) ? e.v : `${e.v}.0`) : e.v, t: this.js ? (e.suffix === 'n' ? LONG : { ...NUM, frac: !whole }) : e.suffix === 'm' ? T('decimal') : !whole ? DBL : e.suffix.includes('l') ? LONG : INT, nn: true, frac: !whole }; }
      case 'str': return { s: q(e.v), t: STR };
      case 'chr': return { s: e.v === '\0' ? 'chr(0)' : q(e.v), t: CHR };
      case 'bool': return { s: e.v ? 'True' : 'False', t: YES };
      case 'null': return { s: 'None', t: T('null') };
      case 'tmpl': return { s: e.parts.length ? e.parts.map((p) => (typeof p === 'string' ? q(p) : this.text(p))).map(atom).join(' + ') : '""', t: STR };
      case 'name': return this.name(e);
      case 'member': return this.member(e);
      case 'index': return this.index(e);
      case 'call': { const r = this.call(e, false); if (r.steps) no('a step used as a value'); return r; }
      case 'new': return this.make(e, want);
      case 'newArray': return this.newArray(e);
      case 'list': {
        const t = e.type ? this.t(e.type) : want;
        if (t?.k === 'tuple') { return { s: `(${e.items.map((x, i) => this.give(x, t.items[i])).join(', ')}${e.items.length === 1 ? ',' : ''})`, t }; }
        let of = t?.of; const xs = e.items.map((x) => { if (x.k === 'spread') { const y = this.e(x.e); of ??= y.t.of; return `*${atom(y.t.k === 'map' ? `${y.s}.items()` : y.s)}`; } const y = this.e(x, of ?? null); of ??= y.t; return of?.k ? this.give(x, of) : y.s; });
        if (e.items.some((x) => x.k === 'spread')) { const ps = []; let run = []; e.items.forEach((x, i) => { if (x.k === 'spread') { if (run.length) ps.push(`[${run.join(', ')}]`); run = []; ps.push(`list(${xs[i].slice(1)})`); } else run.push(xs[i]); }); if (run.length) ps.push(`[${run.join(', ')}]`); return { s: ps.length > 1 ? ps.join(' + ') : ps[0], t: t?.k === 'set' ? list(of ?? ANY) : t ?? list(of ?? ANY) }; }
        return { s: `[${xs.join(', ')}]`, t: LISTS.has(t?.k) ? t : list(of ?? ANY, { arr: !!e.braces }) };
      }
      case 'tuple': return { s: `(${e.items.map((x, i) => this.give(x, want?.items?.[i])).join(', ')})`, t: want?.k === 'tuple' ? want : T('tuple', { items: e.items.map((x) => this.typeOf(x)), names: e.items.map((x) => (strip(x).k === 'name' ? strip(x).v : strip(x).k === 'member' ? strip(x).name : null)) }) };
      case 'object': return this.object(e, want);
      case 'cond': {
        const thrown = strip(e.else).k === 'throwValue' ? strip(e.else) : strip(e.then).k === 'throwValue' ? strip(e.then) : null;
        if (thrown) { if (this.peeking) return this.e(thrown === strip(e.else) ? e.then : e.else, want); const c0 = this.cond(e.test), other = thrown === strip(e.else); const out = this.out, d = this.depth, pre = this.pre; this.out = []; this.depth = 0; this.pre = []; this.raise(thrown.e); const ls = this.out.map((o) => o.text); this.out = out; this.depth = d; this.pre = pre; this.pre.push(`if ${other ? `not (${c0})` : c0}:`, ...ls.map((x) => `    ${x}`)); return this.e(other ? e.then : e.else, want); }
        const c = this.cond(e.test), side = (x) => { const keep = [this.pre, this.post, this.canPost, this.now]; this.pre = []; this.post = []; this.canPost = true; this.now = x; try { return { v: this.e(x, want), pre: this.pre, post: this.post }; } finally { [this.pre, this.post, this.canPost, this.now] = keep; } };
        const A = side(e.then), B = side(e.else), a = A.v, b = B.v, moves = !this.peeking && (A.pre.length || A.post.length || B.pre.length || B.post.length);
        if (!this.js && (a.t.k === 'char') !== (b.t.k === 'char') && isInt(a.t) && isInt(b.t) && numOf(a.t.k === 'char' ? e.else : e.then) !== null) no('a choice between a character and a number');
        const t = a.t.k === 'null' ? { ...b.t, opt: true } : b.t.k === 'null' ? { ...a.t, opt: true } : a.t.k === 'char' && isInt(b.t) && b.t.k !== 'char' ? b.t : b.t.k === 'char' && isInt(a.t) && a.t.k !== 'char' ? a.t : a.t.k === 'int' && b.t.k === 'double' ? b.t : a.t.k ? a.t : b.t;
        const fix = (x) => (x.t.k === 'char' && isInt(t) && t.k !== 'char' ? this.ord(x.s) : x.s);
        if (moves) {
          // out[k++] = a[i] <= b[j] ? a[i++] : b[j++]: each side as steps of its own.
          for (const x of parts(e)) if ((x.k === 'inc' || x.k === 'assign') && strip(x.e ?? x.target)?.k === 'name') { const n = strip(x.e ?? x.target).v; if (this.count(this.now, n) > this.count(e, n)) no(`${n} is counted inside a value that also reads it`); }
          const v = this.fresh('picked'), ind = (xs) => xs.map((x) => `    ${x}`);
          this.pre.push(`if ${c}:`, ...ind([...A.pre, `${v} = ${fix(a)}`, ...A.post]), 'else:', ...ind([...B.pre, `${v} = ${fix(b)}`, ...B.post]));
          return { s: v, t, nn: a.nn && b.nn, frac: a.frac || b.frac };
        }
        return { s: `${atom(fix(a))} if ${c} else ${atom(fix(b))}`, t, nn: a.nn && b.nn, frac: a.frac || b.frac };
      }
      case 'switchValue': return this.switchValue(e, want);
      case 'un': return this.un(e);
      case 'bin': return this.bin(e);
      case 'inc': return this.inc(e);
      case 'assign': {
        // while ((x = next()) != null): given first, then read.
        if (this.peeking) return { s: '0', t: this.typeOf(e.target) };
        const n = strip(e.target).k === 'name' ? strip(e.target).v : null;
        if (n && this.count(this.now, n) > 1 && !this.firstUse(this.now, e, n)) no(`${n} is set inside a value that also reads it`);
        const st = [].concat(this.assign(e)); this.pre.push(...st); return { s: this.place(e.target), t: this.typeOf(e.target) };
      }
      case 'cast': return this.cast(e);
      case 'range': case 'fromEnd': return no('this range');
      case 'lambda': case 'ref': return this.little(e, want);
      case 'throwValue': return no('an error raised inside a value');
      default: return no(`${e.k}`);
    }
  }
  count(n, v) { let c = 0; for (const x of parts(n)) if (x.k === 'name' && x.v === v) c++; return c; }
  firstUse(all, inc, v) { for (const x of parts(all)) { if (x === inc) return true; if (x.k === 'name' && x.v === v) return false; } return false; }
  inc(e) {
    const p = this.peeking ? this.e(e.e).s : this.place(e.e), t = this.typeOf(e.e), nn = this.nn(e.e);
    if (t.k === 'char') no('a character counted up');
    if (this.peeking) return { s: p, t };
    const n = strip(e.e).k === 'name' ? strip(e.e).v : null, uses = n ? this.count(this.now, n) : 2;
    if (t.small || (!this.js && isInt(t))) this.over = true; const line = `${p} ${e.op[0]}= 1`;
    if (e.pre) { if (uses > 1 && !this.firstUse(this.now, e, n)) no(`${n ?? 'a value'} is counted inside a value that also reads it`); if (!n && this.calls(e.e)) no('a count kept somewhere worked out by a call'); this.pre.push(line); return { s: p, t, nn }; }
    if (this.canPost && uses === 1 && !this.pre.length) { this.post.push(line); return { s: p, t, nn }; }
    if (uses > 1 && n && !this.firstUse(this.now, e, n)) no(`${n} is counted inside a value that also reads it`);
    if (!n && this.calls(e.e)) no('a count kept somewhere worked out by a call');
    const tmp = this.fresh(n ? `${snake(n)}_now` : 'now'); this.pre.push(`${tmp} = ${p}`, line); return { s: tmp, t, nn };
  }
  fieldHere(n) { const i = this.fn?.info; return i?.isRecord && this.fn.isMethod ? i.fields.get(n) ?? null : null; }
  staticHere(n) { const i = this.fn?.info; for (let c = i; c; c = null) if (c.statics.has(n)) return c.statics.get(n); for (const c of this.classes.values()) if (c.statics.has(n) && this.insideOf(c, i)) return c.statics.get(n); return this.values.get(n) ?? null; }
  insideOf(outer, inner) { const has = (c) => (c.classes ?? []).some((x) => x === inner?.c || has(x)); return has(outer.c); }
  name(e) {
    const v = this.look(e.v);
    if (v) { if (v.f) return this.asValue(v.f, e.v); if (v.parts) no('a map entry kept whole'); return { s: v.py, t: v.t, nn: this.peeking ? false : isNum(v.t) && this.nn(e), frac: v.frac }; }
    if (e.v === 'this') { if (!this.fn.isMethod) no('this'); return { s: 'self', t: T('rec', { cls: this.fn.info.c.name }) }; }
    const f = this.fieldHere(e.v); if (f) return { s: `self.${f.py}`, t: this.fieldType(this.fn.info, e.v) };
    const s = this.staticHere(e.v); if (s) return { s: s.py, t: s.t ?? (s.v.init ? this.typeOf(s.v.init) : ANY) };
    const own = this.fn?.info?.methods.get(e.v); if (own?.[0].m.property) return this.own(own[0], own[0].isMethod ? 'self' : null, [], true);
    if (this.js && e.v === 'Infinity') return { s: 'float("inf")', t: NUM, nn: true };
    if (this.js && e.v === 'NaN') no('NaN');
    if (this.top.has(e.v) && this.top.get(e.v).length === 1) return this.asValue(this.top.get(e.v)[0], e.v);
    if (own?.length === 1 && !own[0].isMethod && !own[0].m.property) return this.asValue(own[0], e.v);
    return no(`${e.v}, which is not a name Thunder knows here`);
  }
  fieldType(info, n) { const f = info.fields.get(n); if (f.t) return f.t; let t = f.type ? this.t(f.type) : ANY; const src = info.list.find((x) => x.name === n); if (!t.k && src?.init) t = this.typeOf(src.init); if (['map', 'set', 'list'].includes(t.k) && !t.sorted && [src?.init, ...info.ctors.flatMap((m) => [...parts(m.body)]).filter((x) => x.k === 'assign' && (strip(x.target).name === n || named(x.target, n))).map((x) => x.value)].some((x) => x && strip(x).k === 'new' && this.t(strip(x).type ?? { name: '', args: [] })?.sorted)) t = { ...t, sorted: true, hash: false }; if (t.k === 'pq') { const init = src?.init ?? info.ctors.flatMap((m) => [...parts(m.body)]).find((x) => x.k === 'assign' && (strip(x.target).name === n || named(x.target, n)))?.value; t = { ...t, how: this.pqOrder(t, strip(init)) }; } if (t.k === 'deque') { const u = new Set(); for (const m of info.c.methods) for (const x of parts(m.body)) if (x.k === 'call' && x.f.k === 'member' && (named(x.f.o, n) || (strip(x.f.o).k === 'member' && strip(x.f.o).name === n))) u.add(x.f.name); if (u.has('push') && [...u].every((m) => ['push', 'pop', 'peek', 'isEmpty', 'size', 'clear'].includes(m))) t = { ...t, mode: 'stack' }; } f.t = t; return t; }

  // ── operators ──
  un(e) {
    if (e.op === '!') return { s: this.cond(e), t: YES };
    const x = this.e(e.e);
    if (e.op === '-') { if (this.js && x.t.k !== 'num' && x.t.k !== 'long') no('- on this value'); if (!this.js && isInt(x.t) && numOf(e.e) === null) this.over = true; return { s: `-${atom(this.asInt(x))}`, t: x.t.k === 'char' ? INT : x.t, frac: x.frac }; }
    if (e.op === '+') { if (!isNum(x.t)) no('+ used to make a number of a text'); return { ...x, s: this.asInt(x), t: x.t.k === 'char' ? INT : x.t }; }
    if (this.js && x.t.k === 'num') {
      this.note(BITS);
      // (~~x drops what is after the point, as x | 0 does; ~ looks at the whole part only.)
      if (strip(e.e).k === 'un' && strip(e.e).op === '~') return this.toWhole(strip(e.e).e);
      if (numOf(e.e) === null && !x.whole && this.decimal(e.e)) return { s: `-${atom(this.toWhole(e.e).s)} - 1`, t: NUM };
      if (numOf(e.e) === null) this.note('numbers whose bits are used are whole numbers');
    }
    return { s: `~${atom(this.asInt(x))}`, t: x.t.k === 'char' ? INT : x.t };
  }
  bin(e) {
    const { op } = e;
    if (op === '&&' || op === '||') { if (this.js) { const a = this.typeOf(e.l), b = this.typeOf(e.r); if (a.k !== 'bool' || b.k !== 'bool') { if (op === '||' && a.k === 'num' && numOf(e.r) === 0 && !a.opt) { const at = strip(e.l), g = at.k === 'index' && this.typeOf(at.o).k === 'map' ? this.missing(at, '0') : null; if (g) return g; if (at.k === 'index') this.note('positions are inside the list (JavaScript gives undefined outside it; Core stops)'); return this.e(e.l); } if (!this.asking) no(`${op} used to choose a value`); } } return { s: this.cond(e), t: YES }; }
    if (op === '??') return this.orElse(e);
    if (['==', '!='].includes(op) && !(numOf(e.r) === 0 && strip(e.l).k === 'call' && strip(e.l).f.k === 'member' && /^(compareTo|CompareTo|CompareOrdinal|compare)$/.test(strip(e.l).f.name))) return this.equal(e);
    const cmp = strip(e.l);
    if (['<', '>', '<=', '>=', '==', '!='].includes(op) && numOf(e.r) === 0 && cmp.k === 'call' && cmp.f.k === 'member') {
      const two = ['compareTo', 'CompareTo'].includes(cmp.f.name) && cmp.args.length === 1 ? [cmp.f.o, cmp.args[0]] : ['CompareOrdinal', 'compare', 'Compare'].includes(cmp.f.name) && cmp.args.length === 2 && this.ownOrder(cmp.f.o) && !(this.cs && cmp.f.name === 'Compare') ? cmp.args : null;
      if (two) { const a = this.e(two[0]), b = this.e(two[1]); if (isNum(a.t) && isNum(b.t)) return { s: `${atom(this.asInt(a))} ${op} ${atom(this.asInt(b))}`, t: YES }; if (a.t.k === 'text' && b.t.k === 'text') { if (this.cs && cmp.f.name === 'CompareTo') no('an order of text by the reader\'s language (CompareTo)'); this.units(); return { s: `${atom(a.s)} ${op} ${atom(b.s)}`, t: YES }; } if (!a.t.k && !b.t.k) return { s: `${atom(a.s)} ${op} ${atom(b.s)}`, t: YES }; }
      if (cmp.f.name === 'CompareOrdinal' && cmp.args.length === 5 && (op === '==' || op === '!=')) { const [t1, i, t2, j, l1] = cmp.args, c = atom(this.int(l1)), part = (tx, at) => { const p = this.int(at); return `${atom(this.e(tx).s)}[${p}:${atom(p)} + ${c}]`; }; this.note('both parts that are compared are there'); return { s: `${part(t1, i)} ${op} ${part(t2, j)}`, t: YES }; }
    }
    const l = this.e(e.l), r = this.e(e.r);
    if (op === '+' && (l.t.k === 'text' || r.t.k === 'text' || (this.cs && false))) { const a = strip(e.l); if (a.k === 'bin' && a.op === '+' && l.t.k === 'text') return { s: `${l.s} + ${atom(this.text(e.r))}`, t: STR }; return { s: `${atom(this.text(e.l))} + ${atom(this.text(e.r))}`, t: STR }; }
    if (['<', '>', '<=', '>='].includes(op)) {
      if (l.t.k === 'text' && r.t.k === 'text') { if (!this.js) no('< on text'); this.units(); return { s: `${atom(l.s)} ${op} ${atom(r.s)}`, t: YES }; }
      if (l.t.k === 'char' && r.t.k === 'char') return { s: `${atom(l.s)} ${op} ${atom(r.s)}`, t: YES };
      if (!this.number(l, e.l) || !this.number(r, e.r)) no(`${op} on values Thunder cannot tell are numbers`);
      return { s: `${atom(this.asInt(l))} ${op} ${atom(this.asInt(r))}`, t: YES };
    }
    if (l.t.k === 'bool' && r.t.k === 'bool' && ['&', '|', '^'].includes(op)) { if (this.calls(e.r)) no(`${op} on yes/no values, which works out both sides`); return op === '^' ? { s: `${atom(l.s)} != ${atom(r.s)}`, t: YES } : { s: `${atom(l.s)} ${op === '&' ? 'and' : 'or'} ${atom(r.s)}`, t: YES }; }
    if ((op === '+' && !isNum(l.t) && !isNum(r.t)) || !this.number(l, e.l) || !this.number(r, e.r)) no(op === '+' ? '+ on values Thunder cannot tell are numbers or text' : `${op} on values Thunder cannot tell are numbers`);
    if (op === '%' && (!l.t.k || !r.t.k)) this.note(`${this.saidAs(!l.t.k ? e.l : e.r)} is a whole number`);
    // (A bit sign in JavaScript looks at the whole part of each side.)
    const bit = (x, e0) => (this.js && ['&', '|', '^', '<<', '>>', '>>>'].includes(op) && !x.whole && !(op === '|' && numOf(e.r) === 0) && this.decimal(e0) ? this.toWhole(e0).s : this.asInt(x));
    const a = bit(l, e.l), b = bit(r, e.r), dbl = ['double', 'decimal'].find((k) => l.t.k === k || r.t.k === k);
    const t = this.js ? (l.t.k === 'long' ? LONG : NUM) : dbl ? T(dbl) : l.t.k === 'long' || r.t.k === 'long' ? LONG : INT;
    const nn = this.peeking ? false : this.nn(e), frac = l.frac || r.frac;
    // (a + 2000000000 wraps in a Java or C# int just as a + b does; in JavaScript a written number changes nothing.)
    if (['+', '-', '*'].includes(op) && !dbl && (this.js ? (numOf(e.l) === null && numOf(e.r) === null) || op === '*' : (numOf(e.l) === null || numOf(e.r) === null) && !(op === '-' && numOf(e.r) >= 0 && numOf(e.r) !== null && /^len\([^()]*\)$/.test(this.asInt(l))))) this.over = true; // (a count less a written number cannot leave the range)
    switch (op) {
      case '+': case '-': case '*': { const keep = (x, s0, right) => { const s = strip(s0); return s.k === 'bin' && !(s0.k === 'paren' && right) && (op === '*' ? s.op === '*' && !right : ['+', '-', '*'].includes(s.op) && !right) && /^[^?]*$/.test(x) && isNum(this.typeOf(s)) ? x : atom(x); }; return { s: `${keep(a, e.l, false)} ${op} ${keep(b, e.r, true)}`, t, nn, frac }; }
      case '/': if ((this.js || dbl) && !numOf(e.r) && !(strip(e.r).k === 'num' && Number(strip(e.r).v))) this.note(`nothing is divided by zero (${this.js ? 'JavaScript' : this.cs ? 'C#' : 'Java'} gives Infinity; Core stops)`); if (this.js && l.t.k !== 'long') return { s: `${atom(a)} / ${atom(b)}`, t: { ...NUM, frac: true }, nn, frac: true }; if (dbl) return { s: `${atom(a)} / ${atom(b)}`, t, nn }; return { s: `__quot__(${a}, ${b})`, t, nn };
      case '%': if (frac || dbl) no('the remainder of a decimal'); if (this.js) this.note('numbers around % are whole'); return { s: this.rem({ ...l, s: a, nn: this.peeking || this.nn(e.l) }, { ...r, s: b, nn: this.nn(e.r), n: numOf(e.r) }), t, nn };
      case '<<': this.places(e.r, l.t); if (this.js && l.t.k === 'num') this.note(BITS); this.over = true; return { s: `${atom(a)} << ${atom(b)}`, t, nn };
      case '>>': this.places(e.r, l.t); if (this.js && l.t.k === 'num') this.note(BITS); if (this.js && l.t.k === 'num' && numOf(e.r) === 0) return { ...this.toWhole(e.l), nn }; return { s: `${atom(a)} >> ${atom(b)}`, t, nn };
      case '>>>': this.places(e.r, l.t); if (this.js && l.t.k === 'num') this.note(BITS); if (numOf(e.l) < 0) no('>>> of a number below 0'); if (!this.nn(e.l)) this.note('a number is 0 or more when its bits are moved right with >>>'); return { s: `${atom(a)} >> ${atom(b)}`, t, nn };
      // (x | 0 drops what is after the point, as Math.trunc does.)
      case '&': case '|': case '^': if (this.js && l.t.k === 'num') { if (op === '|' && numOf(e.r) === 0) { this.note(BITS); return { ...this.toWhole(e.l), nn }; } this.note(BITS); } return { s: `${atom(a)} ${op} ${atom(b)}`, t, nn };
      case '**': this.over = true; return { s: `${/^-/.test(a) ? `(${a})` : atom(a)} ** ${atom(b)}`, t, nn };
      default: return no(`${op}`);
    }
  }
  rem(l, r) {
    // (mod has the sign of what is after it, and % the sign of what is before it.)
    if (l.nn && !r.nn && typeof r.n === 'number' && r.n < 0) l = { ...l, nn: false };
    if (l.nn && !r.nn) this.note(`what is after % is more than 0: ${r.s}`);
    return l.nn ? `${atom(l.s)} % ${atom(r.s)}` : `__rem__(${l.s}, ${r.s})`;
  }
  orElse(e) {
    const l = strip(e.l);
    if (this.js && l.k === 'index' && this.typeOf(l.o).record && !this.typeOf(l.o).of?.opt) { if (this.calls(e.r) && strip(e.r).k !== 'new') no('a value worked out only when one is missing'); return this.missing(l, this.give(e.r, this.typeOf(l.o).of)); }
    if (l.k === 'call' && l.f.k === 'member' && l.f.name === 'get') { const t = this.typeOf(l.f.o); if (t.k === 'map') { const d = this.give(e.r, t.of); if (this.calls(e.r) && strip(e.r).k !== 'new') no('a value worked out only when one is missing'); return { s: `${atom(this.e(l.f.o).s)}.get(${this.give(l.args[0], t.key)}, ${d})`, t: { ...t.of, opt: false } }; } }
    if (l.k === 'call' && l.f.k === 'member' && ['pop', 'shift'].includes(l.f.name) && !l.args.length && this.typeOf(l.f.o).k === 'list') { const o = this.e(l.f.o), y = this.e(e.r, o.t.of); return { s: `${o.s}.${l.f.name === 'pop' ? 'pop' : 'popleft'}() if len(${o.s}) > 0 else ${atom(y.s)}`, t: { ...(o.t.of?.k ? o.t.of : y.t), opt: false } }; }
    if (l.k === 'member' && l.maybe) { const o = this.e(l.o); if (!/^[\w.]+$/.test(o.s)) { if (this.peeking) return this.e({ ...l, maybe: false }); const w = this.fresh('found'); this.pre.push(`${w} = ${o.s}`); const v = { n: w, py: w, t: { ...o.t, opt: false } }; this.scopes.at(-1).set(w, v); const got = this.member({ ...l, maybe: false, o: { k: 'name', v: w, line: l.line } }); if (!got.t.opt) return { s: `${atom(this.e(e.r, got.t).s)} if ${w} is None else ${got.s}`, t: got.t }; no('?. of a field that may itself be missing'); } }
    const x = this.e(e.l), y = this.e(e.r, x.t); if (!/^[\w.]+$/.test(x.s)) no('?? after something worked out');
    return { s: `${atom(y.s)} if ${x.s} is None else ${x.s}`, t: { ...(x.t.k ? x.t : y.t), opt: false } };
  }
  equal(e) {
    const ne = e.op === '!=', L = strip(e.l), R = strip(e.r);
    if (L.k === 'null' || R.k === 'null') {
      const o = L.k === 'null' ? R : L, x = this.nullable(o);
      if (x.missing) return { s: `${x.key} ${ne ? 'in' : 'not in'} ${x.map}`, t: YES };
      if (this.js && x.t.k && x.t.k !== 'null' && !x.t.opt && !/\.get\(/.test(x.s)) this.note(`${this.saidAs(o)} is always there, as its type says (JavaScript gives undefined past the end of a list; Core stops)`);
      if (this.js && e.strict && !x.t.k && !x.t.ext && !x.t.opt) this.note(`${this.saidAs(o)} is never ${[L, R].some((y) => y.k === 'null' && y.v === 'undefined') ? 'null where it is compared with undefined' : 'undefined where it is compared with null'} (Core has one empty value)`);
      return { s: `${atom(x.s)} is${ne ? ' not' : ''} None`, t: YES };
    }
    const l = this.e(e.l), r = this.e(e.r), a = l.t, b = r.t, sign = ne ? '!=' : '==';
    if (this.js && !e.strict && a.k !== b.k) no('== between different kinds (it changes one into the other)');
    if (isNum(a) && isNum(b)) {
      if (a.k === 'char' && b.k === 'char') return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES };
      if (a.box && b.box && this.lang === 'java') no('== between two boxed numbers (Integer), which asks whether they are the same object');
      if (this.js && [L, R].some((y) => (y.k === 'bin' && ['+', '-', '*', '/'].includes(y.op)) || (y.k === 'num' && !Number.isInteger(Number(y.v)))) && a.k !== 'long') this.note(`decimal numbers are exact here (28 digits), so a long decimal can differ from ${this.lang === 'typescript' ? 'TypeScript' : 'JavaScript'}'s in its last digits, and a test like 0.1 + 0.2 == 0.3 can come out the other way`);
      return { s: `${atom(this.asInt(l))} ${sign} ${atom(this.asInt(r))}`, t: YES };
    }
    if (a.k === 'bool' && b.k === 'bool') return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES };
    if (a.k === 'text' && b.k === 'text') { if (this.lang === 'java') no('== between texts, which asks whether they are the same object (equals compares them)'); return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES }; }
    if (a.k === 'rec' && b.k === 'rec' && !(this.cs && this.classes.get(a.cls).c.kind === 'record')) return { s: `${atom(l.s)} is${ne ? ' not' : ''} ${atom(r.s)}`, t: YES };
    if (a.k === 'tuple' && b.k === 'tuple' && this.cs) return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES };
    if ((LISTS.has(a.k) || a.k === 'map' || a.k === 'set') && a.k === b.k) return { s: `${atom(l.s)} is${ne ? ' not' : ''} ${atom(r.s)}`, t: YES };
    if ((!a.k || !b.k) && (!a.k ? this.soft(e.l) : true) && (!b.k ? this.soft(e.r) : true) && (!this.js || e.strict)) {
      if (isNum(a) || isNum(b) || a.k === 'text' || b.k === 'text') { if (this.lang === 'java' && (a.k === 'text' || b.k === 'text')) no('== between texts, which asks whether they are the same object (equals compares them)'); return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES }; }
      if (this.js && !a.k && !b.k && !a.ext && !b.ext) { this.note(`${this.saidAs(e.l)} and ${this.saidAs(e.r)} are numbers, text, or yes/no (=== on lists and objects asks whether they are the same one)`); return { s: `${atom(l.s)} ${sign} ${atom(r.s)}`, t: YES }; }
    }
    return no(`${e.op} on values of a kind Thunder cannot tell`);
  }
  /** A value that is asked whether it is null. */
  nullable(o) {
    if (o.k === 'call' && o.f.k === 'member') { const t = this.typeOf(o.f.o); if (t.k === 'map' && o.f.name === 'get' && o.args.length === 1 && !t.of.opt) return { missing: true, key: atom(this.give(o.args[0], t.key)), map: atom(this.e(o.f.o).s) }; const g = this.maybeMissing(o); if (g) return { s: g }; if (['deque', 'queue', 'pq'].includes(t.k) && ['peek', 'peekFirst', 'peekLast', 'poll', 'pollFirst'].includes(o.f.name)) no(`asks whether ${o.f.name}() gave null`); }
    if (o.k === 'assign' && strip(o.value).k === 'call' && ['poll', 'pollFirst', 'peek'].includes(strip(o.value).f.name)) no('takes from a queue until it gives null');
    if (o.k === 'index' && this.js) { const t = this.typeOf(o.o); if (t.k === 'map' && t.record && !t.of?.opt) { const m = this.e(o.o); return { missing: true, key: atom(this.key(o.i, m)), map: atom(m.s) }; } if (!t.of?.opt && t.k !== 'map') no('asks whether a place in a list is undefined'); }
    return this.e(o);
  }
  /** A value as the text the language writes when it joins it to other text. */
  text(e) {
    const x = this.e(e); if (x.t.opt && isNum(x.t) && !x.t.box) this.note(`${this.saidAs(e)} is there when it is written as text (${this.js ? 'JavaScript writes undefined' : this.cs ? 'C# writes nothing at all' : 'Java writes null'})`);
    switch (x.t.k) {
      case 'text': case 'char': if (x.t.opt) no('text that may be missing, joined to other text'); if (x.t.may) this.note(`${this.saidAs(e)} is there when it is written as text (Java writes null; Core stops)`); return x.s;
      case 'int': case 'long': return `str(${x.s})`;
      case 'num': if (x.frac || x.t.frac) no('a decimal number written as text'); this.note('numbers written as text are whole'); return `str(${x.s})`;
      case 'bool': return this.cs ? `("True" if ${x.s} else "False")` : `("true" if ${x.s} else "false")`;
      case 'sb': return this.sbText(x);
      default: return no(`${['double', 'decimal'].includes(x.t.k) ? 'a decimal number' : 'a value of this kind'} written as text`);
    }
  }
  /** BigInteger.TWO.pow(64), BigInteger.Pow(2, 64), BigInteger.valueOf(n): whole numbers without a limit, as every whole number is in Core. */
  bigger(e) {
    const isBig = (x) => { const s = strip(x); return named(s, 'BigInteger') || (s.k === 'member' && s.name === 'BigInteger' && /^(?:java\.math|System\.Numerics)$/.test(`${strip(s.o).o?.v}.${strip(s.o).name}`)); };
    const { o, name } = e.f, at = strip(o), BIG = T('long', { big: true });
    if (isBig(o) && name === 'Pow' && e.args.length === 2) { const [x, y] = e.args.map((a) => atom(this.int(a))); return { s: `${/^-/.test(x) ? `(${x})` : x} ** ${y}`, t: BIG }; }
    if (isBig(o) && name === 'valueOf' && e.args.length === 1) return { s: this.int(e.args[0]), t: BIG };
    const one = at.k === 'member' && isBig(at.o) && { ZERO: '0', ONE: '1', TWO: '2', TEN: '10' }[at.name];
    return one && name === 'pow' && e.args.length === 1 ? { s: `${one} ** ${atom(this.int(e.args[0]))}`, t: BIG } : null;
  }
  /** What is printed, as one text with its values in it: name + " is " + age, `${name} is ${age}`. Null when a value needs the longer way. */
  sentence(e) {
    const text = (x) => { const s = strip(x); return ['str', 'tmpl'].includes(s.k) || (s.k === 'bin' && s.op === '+' ? text(s.l) || text(s.r) : this.typeOf(s).k === 'text'); };
    const parts = [], add = (x) => {
      const s = strip(x);
      if (s.k === 'tmpl') { for (const p of s.parts) if (typeof p === 'string') parts.push(p); else add(p); return; }
      if (s.k === 'str') { parts.push(s.v); return; }
      if (s.k === 'bin' && s.op === '+' && text(s)) { add(s.l); add(s.r); return; }
      parts.push(s);
    };
    add(e); if (parts.length < 2 || !parts.some((p) => typeof p !== 'string') || parts.some((p) => typeof p === 'string' && /[\\\n\r\t]/.test(p))) return null;
    const was = this.pre.length; let own = false, out = '';
    for (const p of parts) {
      if (typeof p === 'string') { out += q(p).slice(1, -1).replace(/[{}]/g, '$&$&'); continue; }
      const x = this.e(p); if (x.t.may) this.note(`${this.saidAs(p)} is there when it is written as text (Java writes null; Core stops)`); if (!['text', 'char', 'int', 'long', 'num', 'double', 'decimal', 'bool'].includes(x.t.k) || x.t.opt || /["\\{}]/.test(x.s)) { this.pre.length = was; return null; }
      if (['num', 'double', 'decimal', 'bool'].includes(x.t.k)) own = true; out += `{${x.s}}`;
    }
    if (own) this.note('what is printed is written Thunder\'s way (yes and no, 4 and not 4.0)');
    return `f"${out}"`;
  }
  sbText(x) { return x.t.items ? `"".join(${x.s})` : x.s; }
  cast(e) {
    const t = this.t(e.type), x = this.e(e.e, t);
    if (e.soft || !t.k) return { ...x, t: t.k ? t : x.t };
    // (byte) 200 is -56 in Java: a conversion to a smaller whole number keeps only what fits, so that is worked out.
    const fit = NARROW[this.lang]?.[e.type?.name];
    if (fit && isNum(x.t)) {
      const [low, size] = fit, k = numOf(e.e), y = x.t.k === 'char' ? this.ord(x.s) : x.t.k === 'double' || x.t.k === 'decimal' ? `int(${x.s})` : this.asInt(x);
      if (k !== null && k >= low && k < Number(low) + Number(size)) return { s: y, t, nn: k >= 0 };
      return { s: low ? `(${atom(y)} + ${-low}) % ${size} - ${-low}` : `${atom(y)} % ${size}`, t, nn: !low };
    }
    if (t.k === 'int' || t.k === 'long') { if (x.t.k === 'char') return { s: this.ord(x.s), t, nn: true }; if (x.t.k === 'double' || x.t.k === 'decimal') return /^(math\.floor|-\(\(-)/.test(x.s) || x.whole ? { s: x.s, t, nn: x.nn } : { s: `int(${x.s})`, t, nn: x.nn }; if (t.k === 'int' && x.t.k === 'long') this.over = true; return { s: x.s, t: { ...t, box: false }, nn: x.nn }; }
    if (t.k === 'char') { if (x.t.k !== 'char' && !(numOf(e.e) !== null && numOf(e.e) >= 0 && numOf(e.e) < 55296)) this.note('a number made into a character is one character\'s number (0 to 65535, and not half of a pair)'); return x.t.k === 'char' ? x : { s: `chr(${x.s})`, t: CHR }; }
    if (t.k === 'double' || t.k === 'decimal') return { s: this.asInt(x), t, nn: x.nn };
    if (t.k === x.t.k || isRef(t)) return { ...x, t };
    return no('this conversion');
  }
  switchValue(e, want) {
    const x = this.e(e.subject); if (!/^[\w.[\]]+$/.test(x.s)) no('a switch on something worked out');
    const d = e.cases.find((c) => !c.values); if (!d) no('a switch value without a default');
    let t = null; const v = (c) => { const y = this.e(c.value, want); t ??= y.t; return y.s; };
    let s = atom(v(d)); for (const c of e.cases.filter((y) => y.values).reverse()) s = `(${atom(v(c))} if ${c.values.map((y) => `${x.s} == ${this.e(y, x.t).s}`).join(' or ')} else ${s})`;
    return { s, t };
  }

  // ── fields, positions, making things ──
  member(e) {
    const o = strip(e.o);
    if (o.k === 'name' && !this.look(o.v) && !this.fieldHere(o.v)) { const r = this.fixed(o.v, e.name); if (r) return r; }
    if (o.k === 'name') { const v = this.look(o.v); if (v?.parts) { const i = ['Key'].includes(e.name) ? 0 : e.name === 'Value' ? 1 : no(`.${e.name} of a map entry`); return { s: v.parts[i], t: v.t.items[i] }; } }
    const x = this.e(e.o), t = x.t;
    if (e.maybe) { if (!/^[\w.]+$/.test(x.s)) no('?. after something worked out'); const y = this.member({ ...e, maybe: false, o: e.o }); return { s: `None if ${x.s} is None else ${y.s}`, t: { ...y.t, opt: true } }; }
    if (t.k === 'rec') {
      const info = this.classes.get(t.cls), f = info.fields.get(e.name);
      if (f) return { s: `${atom(x.s)}.${f.py}`, t: this.fieldType(info, e.name) };
      const m = info.methods.get(e.name); if (m?.[0].m.property) return this.own(m[0], x.s, [], true);
      const st = info.statics.get(e.name); if (st) return { s: st.py, t: st.t ?? ANY };
      no(`.${e.name}, which its class here does not have`);
    }
    const n = e.name;
    if (['length', 'Length', 'size', 'Count'].includes(n)) {
      if (t.k === 'text') { this.units(); return { s: `len(${x.s})`, t: this.js ? NUM : INT, nn: true }; }
      if (t.k === 'sb') return { s: `len(${x.s})`, t: INT, nn: true };
      if (t.grid) { this.note('the grid has at least one row'); return { s: `len(${x.s}) * len(${atom(x.s)}[0])`, t: INT, nn: true }; }
      if (LISTS.has(t.k) || t.k === 'map' || t.k === 'set' || t.k === 'tuple') return { s: `len(${x.s})`, t: this.js ? NUM : INT, nn: true };
    }
    if (t.k === 'tuple') { const i = /^Item(\d)$/.test(n) ? Number(n[4]) - 1 : (t.names ?? []).findIndex((y) => y === n); if (i >= 0 && t.items[i]) return { s: `${atom(x.s)}[${i}]`, t: t.items[i] }; }
    if (t.linked && (n === 'First' || n === 'Last')) return { s: `${atom(x.s)}[${n === 'First' ? 0 : -1}]`, t: { ...t.of, node: true } };
    if (n === 'Value' && t.node) return { s: x.s, t: { ...t, node: false } };
    if (n === 'Value' && t.opt) return { s: x.s, t: { ...t, opt: false } }; if (n === 'HasValue') return { s: `${atom(x.s)} is not None`, t: YES };
    if (t.k === 'map' && t.record) return { s: `${atom(x.s)}[${q(n)}]`, t: t.of };
    if (t.k === 'map' && n === 'Keys') return { s: x.s, t: T('set', { of: t.key, hash: t.hash, sorted: t.sorted, view: true }) };
    if (t.k === 'map' && n === 'Values') { this.order(t); return { s: this.valuesOf(x), t: list(t.of) }; }
    if (!t.k && ['length', 'Length', 'Count'].includes(n) && this.js) { this.note(`${this.saidAs(e.o)} is a list or text`); return { s: `len(${x.s})`, t: NUM, nn: true }; }
    if (!t.k && (this.js || t.ext) && !['Value', 'HasValue', 'Keys', 'Values', 'First', 'Last', 'Length', 'Count', 'prototype'].includes(n)) return { s: `${atom(x.s)}.${snake(n)}`, t: ANY };
    return no(`.${n} of a value ${t.k ? 'of this kind' : 'Thunder cannot tell the kind of'}`);
  }
  saidAs(e) { const o = strip(e); return o.k === 'name' ? o.v : o.k === 'member' ? `${this.saidAs(o.o)}.${o.name}` : 'a value here'; }
  /** Is this a number, or something whose kind is not written that is read as one (and said so)? */
  number(x, e) { if (isNum(x.t)) return true; if (x.t.k || !this.soft(e)) return false; this.note(`${this.saidAs(e)} is a number`); return true; }
  /** Values whose kind the source does not say: a name or a field, not something worked out. */
  soft(e) { const o = strip(e); if (o.k === 'index') return this.soft(o.o); if (o.k === 'name') return this.js; return o.k === 'member' && strip(o.o).k !== 'this' && !this.typeOf(o).k && (this.js || this.soft2(o.o)); }
  soft2(e) { const t = this.typeOf(e); return !t.k && !!t.ext || (strip(e).k === 'member' && this.soft2(strip(e).o)); }
  /** Math.PI, Integer.MAX_VALUE, Color.RED, Solution.LIMIT */
  fixed(o, n) {
    const big = { Integer: ['2147483647', '-2147483648', INT], int: ['2147483647', '-2147483648', INT], Int32: ['2147483647', '-2147483648', INT], Long: ['9223372036854775807', '-9223372036854775808', LONG], long: ['9223372036854775807', '-9223372036854775808', LONG] }[o];
    if (big && !this.js) { if (/^(MAX_VALUE|MaxValue)$/.test(n)) return { s: big[0], t: big[2], nn: true }; if (/^(MIN_VALUE|MinValue)$/.test(n)) return { s: big[1], t: big[2] }; }
    if (this.js && o === 'Number') { if (n === 'MAX_SAFE_INTEGER') return { s: '9007199254740991', t: NUM, nn: true }; if (n === 'MIN_SAFE_INTEGER') return { s: '-9007199254740991', t: NUM }; if (n === 'POSITIVE_INFINITY') return { s: 'float("inf")', t: NUM, nn: true }; if (n === 'NEGATIVE_INFINITY') return { s: '-float("inf")', t: NUM }; no(`Number.${n}`); }
    if (['Double', 'double'].includes(o)) { if (/^(POSITIVE_INFINITY|PositiveInfinity)$/.test(n)) return { s: 'float("inf")', t: DBL, nn: true }; if (/^(NEGATIVE_INFINITY|NegativeInfinity)$/.test(n)) return { s: '-float("inf")', t: DBL }; no(`${o}.${n}`); }
    if (o === 'this') return null;
    const info = this.classes.get(o); if (info) { const s = info.statics.get(n); if (s) return { s: s.py, t: s.t ?? ANY }; const m = info.methods.get(n); if (m?.[0].m.property && !m[0].isMethod) return this.own(m[0], null, [], true); no(`${o}.${n}`); }
    if (/^(Math|Arrays|System|Console|Collections|Character|String|Objects|Number|Array|Object|JSON|Comparator|Integer|Long|Double|Enumerable)$/.test(o)) no(`${o}.${n}`);
    return null;
  }
  index(e) {
    const x = this.e(e.o), i = strip(e.i), t = x.t;
    if (i.k === 'range') {
      if (t.k !== 'text' && !LISTS.has(t.k)) no('a range of this'); if (this.cs) this.note('the part that is asked for is there (C# stops if it is not)'); const end = (y) => (y.k === 'fromEnd' ? `-${atom(this.int(y.e))}` : this.int(y));
      return { s: `${atom(x.s)}[${i.from ? end(strip(i.from)) : ''}:${i.to ? end(strip(i.to)) : ''}]`, t };
    }
    if (t.k === 'text') { if (this.js) this.units(); return { s: `${atom(x.s)}[${this.key(e.i, x)}]`, t: this.js ? STR : CHR }; }
    if (t.k === 'sb') { return { s: `${atom(x.s)}[${this.key(e.i, x)}]`, t: CHR }; }
    if (t.k === 'map') { if (this.js && t.record) this.note(HELD); if (this.js && t.record) return { s: `${atom(x.s)}[${this.key(e.i, x)}]`, t: t.of }; return { s: `${atom(x.s)}[${this.key(e.i, x)}]`, t: t.of }; }
    if (t.k === 'tuple') { const n = numOf(e.i); if (n === null && t.items.every((y) => y.k && y.k === t.items[0].k)) return { s: `${atom(x.s)}[${this.key(e.i, { ...x, t: list(t.items[0]) })}]`, t: t.items[0] }; if (n === null || !t.items[n]) no('a position in a fixed group that is not a plain number'); return { s: `${atom(x.s)}[${n}]`, t: t.items[n] }; }
    if (LISTS.has(t.k)) return { s: `${atom(x.s)}[${this.key(e.i, x)}]`, t: t.of ?? ANY };
    if (this.js && !t.k && !t.ext && isNum(this.typeOf(e.i))) { this.note(`${this.saidAs(e.o)} is a list`); return { s: `${atom(x.s)}[${this.key(e.i, { ...x, t: list(ANY) })}]`, t: ANY }; }
    return no('a position in a value Thunder cannot tell is a list');
  }
  newArray(e) {
    const t = this.t(e.type); const fill = (t1, i) => {
      if (i < e.sizes.length) { const n = this.int(e.sizes[i]); const inner = fill(t1.of, i + 1); if (i === e.sizes.length - 1) return `[${inner}] * ${atom(n)}`; return `[${inner} for _ in range(${n})]`; }
      if (this.cs && t1.k === 'rec' && this.classes.get(t1.cls)?.c.struct) no('an array of structs, which C# fills with one each');
      return isRef(t1) ? 'None' : t1.k === 'char' ? 'chr(0)' : this.zero(t1);
    };
    if (e.sizes.some((s) => numOf(s) === 0)) return { s: '[]', t };
    return { s: fill(t, 0), t };
  }
  object(e, want) {
    if (want?.k === 'map' || (!e.entries.length && want?.k === 'map')) return { s: `{${e.entries.map((x) => `${q(x.key)}: ${this.give(x.value, want.of)}`).join(', ')}}`, t: want };
    let cls = want?.k === 'rec' ? want.cls : null;
    if (!cls) { const keys = e.entries.map((x) => x.key).sort().join(); const fit = [...this.classes].filter(([, i]) => i.c.kind === 'shape' && i.list.map((f) => f.name).sort().join() === keys); if (fit.length === 1) cls = fit[0][0]; }
    if (!cls) { const ts = e.entries.map((x) => this.typeOf(x.value)); if (this.js && ts.length && ts.every((y) => y.k && y.k === ts[0].k)) return { s: `{${e.entries.map((x) => `${q(x.key)}: ${this.e(x.value).s}`).join(', ')}}`, t: T('map', { key: STR, of: ts[0], record: true }) }; no('an object without a named shape'); }
    const info = this.classes.get(cls); const by = new Map(e.entries.map((x) => [x.key, x.value]));
    for (const k of by.keys()) if (!info.fields.has(k)) no(`${k} is not a field of ${cls}`);
    return { s: `${info.py}(${info.list.map((f) => (by.has(f.name) ? this.give(by.get(f.name), this.fieldType(info, f.name)) : 'None')).join(', ')})`, t: T('rec', { cls }) };
  }
  make(e, want) {
    let t = e.type ? this.t(e.type) : want;
    if (e.type && !e.type.args?.length && want?.k && want.k === t.k) t = { ...want, sorted: t.sorted ?? want.sorted, hash: t.hash };
    if (e.type && ['List', 'ArrayList', 'HashSet', 'TreeSet', 'ArrayDeque', 'LinkedList'].includes(e.type.name) && !t.of?.k && want?.of) t = { ...t, of: want.of };
    if (!t?.k) no(`new ${e.type?.name ?? '()'}, which Thunder does not know`);
    const a = e.args, pairs = e.init?.filter((x) => x.pair), one = a.length === 1 ? this.typeOf(a[0]) : null;
    if ((t.k === 'set' && this.byItself(t.of)) || (t.k === 'map' && this.byItself(t.key))) no(SAME);
    if (t.sorted && (t.k === 'set' ? t.of : t.key)?.k === 'rec') no('a sorted map or set of objects in an order of their own');
    if (e.init?.length && a.length && !isNum(one) && t.k !== 'list' && t.k !== 'rec') no('a collection made from another one and more items');
    if (t.k === 'map') {
      if (pairs?.length) return { s: `{${pairs.map(({ pair }) => `${this.give(pair[0], t.key)}: ${this.give(pair[1], t.of)}`).join(', ')}}`, t };
      if (!a.length || isNum(one)) return { s: '{}', t };
      if (one?.k === 'map') return { s: `dict(${this.e(a[0]).s})`, t: { ...one, ...t, key: t.key?.k ? t.key : one.key, of: t.of?.k ? t.of : one.of } };
      const l = strip(a[0]); if (this.js && l.k === 'list') { if (!l.items.length) return { s: '{}', t }; if (l.items.every((x) => strip(x).k === 'list' && strip(x).items.length === 2)) return { s: `{${l.items.map((x) => `${this.give(strip(x).items[0], t.key)}: ${this.give(strip(x).items[1], t.of)}`).join(', ')}}`, t: { ...t, key: t.key?.k ? t.key : this.typeOf(strip(l.items[0]).items[0]), of: t.of?.k ? t.of : this.typeOf(strip(l.items[0]).items[1]) } }; }
      if (this.js && l.k === 'call' && l.f.k === 'member' && l.f.name === 'map' && l.args[0]?.k === 'lambda') { const r = this.over1(l.f.o, l.args[0], (b) => { b = strip(b); if (b.k === 'cast') b = strip(b.e); if (b.k !== 'list' || b.items.length !== 2) no('a map made this way'); const k = this.e(b.items[0], t.key), v = this.e(b.items[1], t.of); return { s: `${k.s}: ${v.s}`, t: [k.t, v.t] }; }); return { s: `{${r.s} ${r.loop}}`, t: { ...t, key: t.key?.k ? t.key : r.t[0], of: t.of?.k ? t.of : r.t[1] } }; }
      return no('a map made this way');
    }
    // new TreeSet<>(by), new PriorityQueue<>(10, by): an order or a comparer that is given is never left out.
    if (!this.js && ['set', 'pq'].includes(t.k)) for (const x of a) { const s = strip(x), y = this.typeOf(x); if (!isNum(y) && !['list', 'set', 'map', 'deque', 'stack', 'queue', 'pq', 'text'].includes(y.k) && !(t.k === 'pq' && ['lambda', 'ref', 'call'].includes(s.k))) no('an order or a comparer given by its name'); }
    if (!this.js && t.k === 'set' && a.length > 1) no('a set made with a comparer');
    if (t.k === 'set') { if (e.init?.length) return { s: `{${e.init.map((x) => this.give(x.value, t.of)).join(', ')}}`, t }; if (!a.length || isNum(one)) return { s: 'set()', t }; const x = this.e(a[0], this.js && strip(a[0]).k === 'list' ? list(t.of) : null); return { s: x.s === '[]' ? 'set()' : `set(${x.t.k === 'map' ? `${x.s}.items()` : x.s})`, t: { ...t, of: t.of?.k ? t.of : x.t.k === 'text' ? STR : x.t.of ?? ANY } }; }
    if (t.k === 'pq') { if (e.init?.length) no('a priority queue that starts with items'); if (one && !isNum(one) && one.k && strip(a[0]).k !== 'lambda') { const x = this.e(a[0]); if (x.t.k === 'list' && !(t.how ?? want?.how)?.keys) { this.heap = true; const n = this.fresh('heap'); this.pre.push(`${n} = list(${x.s})`, `heapq.heapify(${n})`); return { s: n, t: { ...t, how: t.how ?? want?.how ?? { natural: true } } }; } no('a priority queue made from another one'); } if (a.length && !isNum(one) && !(want?.how ?? t.how)) { if (!one.k) this.e(a[0]); no('a priority queue whose order or first items Thunder cannot follow from here'); } return { s: '[]', t: { ...t, how: want?.how ?? t.how } }; }
    if (LISTS.has(t.k)) {
      if (this.js && e.type?.name === 'Array') { if (a.length !== 1 || !isNum(one)) no('new Array of this'); return { s: `[None] * ${atom(this.int(a[0]))}`, t: { ...t, of: t.of?.k ? t.of : want?.of ?? ANY } }; }
      if (e.init?.length) { const more = `[${e.init.map((x) => this.give(x.value ?? { k: 'list', items: x.pair, line: e.line }, t.of)).join(', ')}]`; if (!a.length || isNum(one)) return { s: more, t }; if (one.k !== 'list') no('a collection made from another one and more items'); return { s: `${atom(this.e(a[0]).s)} + ${more}`, t }; }
      if (!a.length || isNum(one)) return { s: '[]', t };
      const x = this.e(a[0]); if (x.t.k === 'pq') no('the items of a priority queue in the order it happens to keep'); if (x.t.k === 'stack' && this.cs) return { s: `list(reversed(${x.s}))`, t: { ...t, of: x.t.of } }; this.order(x.t);
      return { s: x.t.sorted ? `sorted(${x.s})` : `list(${x.s})`, t: { ...t, of: t.of?.k ? t.of : x.t.k === 'map' ? x.t.key : x.t.of ?? ANY } };
    }
    if (t.k === 'sb') { const x = a.length && !isNum(one) ? this.text(a[0]) : '""'; const items = want?.items; if (items) return { s: x === '""' ? '[]' : `list(${x})`, t: { ...t, items } }; return { s: x, t }; }
    if (t.k === 'text') { if (one?.k === 'list' && a.length === 1 && one.of?.k === 'char') return { s: `"".join(${this.e(a[0]).s})`, t: STR }; if (a.length === 2 && this.typeOf(a[0]).k === 'char') return { s: `${atom(this.e(a[0]).s)} * ${atom(this.int(a[1]))}`, t: STR }; return no('a text made this way'); }
    if (t.k === 'rec') {
      const info = this.classes.get(t.cls); if (info.refuse) no(`makes a ${t.cls}, which Thunder could not read: ${info.refuse}`);
      const sets = new Map((e.init ?? []).filter((x) => x.field).map((x) => [x.field, x.value]));
      if (!info.plans) { if (sets.size) no('an object made and then filled in'); const m = info.ctors[0]; if (a.length !== m.params.length && !(a.length < m.params.length && m.params.slice(a.length).every((p) => p.dflt))) no('a constructor called with fewer inputs'); return { s: `${info.py}(${a.map((x, i) => this.give(x, this.t(m.params[i].type))).join(', ')})`, t: { ...t, opt: false } }; }
      const plan = info.plans.find((p) => p.params.length === a.length) ?? info.plans.find((p) => p.params.length > a.length && p.params.slice(a.length).every((x) => x.dflt)); if (!plan) no(`no constructor of ${t.cls} takes ${a.length} inputs`);
      if (info.plans.filter((p) => p.params.length === a.length).length > 1) no('two constructors with the same number of inputs');
      const given = new Map(plan.params.map((p, i) => [p.name, a[i] ?? p.dflt]));
      const by = this.turnOf(t); if (info.c.generics?.length) { plan.params.forEach((p, i) => { if (a[i] && p.type && !['lambda', 'ref'].includes(strip(a[i]).k)) this.match(this.t(p.type), this.typeOf(a[i]), by); }); if (by.size) t = { ...t, args: info.c.generics.map((g) => by.get(g) ?? ANY) }; }
      const hinted = (x, ft, n) => { const was = this.hint; this.hint = n; try { return this.give(x, ft); } finally { this.hint = was; } };
      const vals = info.list.map((f) => {
        const ft = this.fill(this.fieldType(info, f.name), by);
        if (sets.has(f.name)) return this.give(sets.get(f.name), ft);
        if (plan.set.has(f.name)) { const v = strip(plan.set.get(f.name)); if (v.k === 'name' && given.has(v.v)) return hinted(given.get(v.v), ft, v.v); if (some(v, (x) => x.k === 'name' && given.has(x.v))) { const put = (n) => (Array.isArray(n) ? n.map(put) : n && typeof n === 'object' ? (n.k === 'name' && given.has(n.v) ? { k: 'paren', e: given.get(n.v), line: n.line } : Object.fromEntries(Object.entries(n).map(([k, y]) => [k, put(y)]))) : n); if ([...given.values()].some((x) => this.calls(x))) no('a constructor that uses an input worked out by a call'); return this.give(put(v), ft); } return this.give(v, ft); }
        if (f.init) { if (some(f.init, (x) => x.k === 'name' && given.has(x.v))) { const v = strip(f.init); if (v.k === 'name') return this.give(given.get(v.v), ft); no('a field worked out from an input'); } return this.e(f.init, ft).s; }
        return this.zeroOf(f.type);
      });
      for (const [n] of given) void n;
      return { s: `${info.py}(${vals.join(', ')})`, t: { ...t, opt: false } };
    }
    return no(`new ${e.type?.name}`);
  }

  // ── calls ──
  own(f, self, args, property = false, by = new Map()) {
    const ps = f.m.params, many = ps.at(-1)?.rest;
    if (many && !(args.length === ps.length && (args.at(-1).k === 'spread' || ['list', 'null'].includes(this.typeOf(args.at(-1)).k)))) args = [...args.slice(0, ps.length - 1), { k: 'list', items: args.slice(ps.length - 1), line: this.line }];
    else if (many && args.at(-1).k === 'spread') args = [...args.slice(0, -1), args.at(-1).e];
    if (args.some((a) => a.k === 'named')) {
      const by = new Map(args.filter((a) => a.k === 'named').map((a) => [a.name, a.e])), first = args.filter((a) => a.k !== 'named');
      if (args.findIndex((a) => a.k === 'named') < first.length || [...by.values()].some((e) => this.calls(e))) no('inputs given by name after work that has an order');
      args = ps.map((p, i) => first[i] ?? by.get(p.name) ?? p.dflt); if (args.some((a) => !a)) no('a call with a missing input');
    }
    if (!property && args.length !== f.m.params.length && !f.m.params.slice(args.length).every((p) => p.dflt)) no('a call with a different number of inputs');
    if (args.some((a) => a.k === 'spread' || a.k === 'out')) no('inputs given this way');
    if (f.m.generics?.length) { by = new Map(by); args.forEach((a, i) => { if (!['lambda', 'ref'].includes(strip(a).k)) this.match(f.params[i], this.typeOf(a), by); }); }
    const given = args.map((a, i) => { const was = this.hint; this.hint = f.m.params[i]?.name; try { return this.give(a, this.fill(f.params[i], by)); } finally { this.hint = was; } });
    const t = this.fill(f.ret, by);
    if (property) return { s: `${atom(self ?? 'self')}.${f.py}`, t };
    return { s: self !== null ? `${atom(self)}.${f.py}(${given.join(', ')})` : `${f.py}(${given.join(', ')})`, t };
  }
  pick(fs, n) { const fit = fs.length === 1 && fs[0].m.params.at(-1)?.rest && n >= fs[0].m.params.length - 1 ? fs : fs.filter((f) => f.m.params.length === n || (f.m.params.length > n && f.m.params.slice(n).every((p) => p.dflt))); if (fit.length !== 1) no(fit.length ? 'a call to one of several functions with the same name and number of inputs' : 'a call with a different number of inputs'); return fit[0]; }
  /**
   * A library call through its mapping, with every value it was given read. Each mapping says which counts and kinds
   * of values it takes by reading them; one it never read has no meaning in what was written, so nothing is written.
   */
  all(m, a, mapping) {
    if (!a.length) return mapping(a);
    const h = heard(a), r = mapping(h.args); if (!r || this.peeking) return r;
    const i = a.findIndex((_, j) => !h.read.has(j)); if (i >= 0) no(`${m}() with ${NTH[i] ?? 'one more'} value, which Thunder does not read`);
    return r;
  }
  call(e, asStep) {
    const big = this.js || e.f.k !== 'member' ? null : this.bigger(e); if (big) return big;
    // (xs.OrderBy(x => x, comparer), xs.Contains(b, comparer): the comparer would change the answer.)
    if (this.cs && some(e, (x) => x.k === 'call' && x.f.k === 'member' && Object.hasOwn(COMPARED, x.f.name) && x.args.length > COMPARED[x.f.name] && !((y) => y.k === 'member' && ((y.name === 'Ordinal' && named(y.o, 'StringComparer')) || named(y.o, 'StringComparison')))(strip(x.args.at(-1))))) no('a comparer given to a step over a list');
    const f = strip(e.f), a = e.args;
    if (f.k === 'name') {
      const v = this.look(f.v); if (v?.f) return this.own(v.f, null, a); if (v?.t?.k === 'func') return this.callHeld(v.py, v.t, a);
      { const h = this.fieldHere(f.v); const ft = h && this.fieldType(this.fn.info, f.v); if (ft?.k === 'func') return this.callHeld(`self.${h.py}`, ft, a); const sv = !v && this.staticHere(f.v), st = sv && (sv.t ?? (sv.v.init ? this.typeOf(sv.v.init) : ANY)); if (st?.k === 'func') return this.callHeld(sv.py, st, a); }
      const own = this.fn?.info?.methods.get(f.v); if (own) { const m = this.pick(own, a.length); return this.own(m, m.isMethod ? (this.fn.isMethod ? 'self' : no('calls a method without its object')) : null, a); }
      for (const c of this.classes.values()) if (c.methods.has(f.v) && this.insideOf(c, this.fn?.info)) { const m = this.pick(c.methods.get(f.v), a.length); if (!m.isMethod) return this.own(m, null, a); }
      const top = this.top.get(f.v); if (top) return this.own(this.pick(top, a.length), null, a);
      if (this.js) { if (f.v === 'parseInt' && (a.length === 1 || a.length === 2)) { if (a.length === 2 && numOf(a[1]) !== 10) no(numOf(a[1]) === null ? 'parseInt with a base that is worked out (Core reads text as a number in base 10 only)' : `parseInt with base ${numOf(a[1])} (Core reads text as a number in base 10 only)`); if (this.typeOf(a[0]).k !== 'text') no('parseInt of a number'); this.note('text read as a number holds only digits'); this.u16.add('js_value'); return { s: `js_value(int(${this.e(a[0]).s}))`, t: NUM }; } if (f.v === 'Number' && a.length === 1) { const x = this.e(a[0]); if (x.t.k === 'num') return x; if (x.t.k === 'long') return { ...x, t: NUM }; if (x.t.k === 'text') { this.note('text read as a number holds only digits'); this.u16.add('js_value'); return { s: `js_value(int(${x.s}))`, t: NUM }; } if (x.t.k === 'bool') return { s: `1 if ${x.s} else 0`, t: NUM }; } if (f.v === 'String' && a.length === 1) return { s: this.text(a[0]), t: STR }; if (f.v === 'BigInt' && a.length === 1) return { ...this.e(a[0]), t: LONG }; }
      if (f.v === 'ReferenceEquals') return this.library('object', f.v, a, false);
      return no(`calls ${f.v}(), which Thunder does not know`);
    }
    if (f.k !== 'member') { const x = this.e(f); if (x.t.k !== 'func') no('calls a function that was worked out'); return this.callHeld(x.s, x.t, a); }
    const o = strip(f.o), m = f.name;
    if (f.maybe) {
      if (!asStep || this.peeking) no('?. before a call');
      const w = this.fresh('found'), y = this.e(f.o); const v = { n: w, py: w, t: { ...y.t, opt: false } }; this.scopes.at(-1).set(w, v);
      const r = this.call({ ...e, f: { ...f, maybe: false, o: { k: 'name', v: w, line: f.line } } }, true); const ls = r?.steps ?? (r ? [r.s] : no('?. before a call'));
      return { steps: [`${w} = ${y.s}`, `if ${w} is not None:`, ...ls.map((l) => `    ${l}`)] };
    }
    if (o.k === 'name' && !this.look(o.v) && !this.fieldHere(o.v) && !this.staticHere(o.v) && !(this.cs && m === 'Invoke' && this.top.has(o.v))) {
      const info = this.classes.get(o.v); if (info) { const ms = info.methods.get(m); if (!ms) no(`${o.v}.${m}()`); const x = this.pick(ms, a.length); if (x.isMethod) no('a method called without its object'); return this.own(x, null, a); }
      if (o.v === 'this' || o.v === 'super') { const ms = this.fn.info?.methods.get(m); if (ms && o.v === 'this') { const x = this.pick(ms, a.length); return this.own(x, x.isMethod ? 'self' : null, a); } if (o.v === 'super') no('super'); }
      else { const r = this.all(`${o.v}.${m}`, a, (b) => this.library(o.v, m, b, asStep)); if (r) return r; return no(`calls ${o.v}.${m}(), which Thunder does not know`); }
    }
    if (o.k === 'member' && strip(o.o)?.k === 'name' && strip(o.o).v === 'System' && ['out', 'err'].includes(o.name)) return this.print(m, a, o.name);
    // new Solution().f(x): a class that holds nothing.
    if (o.k === 'new' && o.type && this.classes.has(o.type.name) && !this.classes.get(o.type.name).isRecord) { const ms = this.classes.get(o.type.name).methods.get(m); if (ms) return this.own(this.pick(ms, a.length), null, a); }
    if (o.k === 'name') { const v = this.look(o.v); if (v?.parts) { const i = m === 'getKey' ? 0 : m === 'getValue' ? 1 : no(`${m}() of a map entry`); return { s: v.parts[i], t: v.t.items[i] }; } }
    const x = this.e(f.o);
    const t = x.t;
    if (t.k === 'func' && (this.cs ? m === 'Invoke' : !this.js && /^(?:apply|test|get|accept|run|compare|apply(?:As)?(?:Int|Long|Double)|getAs(?:Int|Long|Double|Boolean))$/.test(m))) return this.callHeld(x.s, t, a);
    if (t.k === 'rec') {
      const info = this.classes.get(t.cls), ms = info.methods.get(m);
      if (!ms && info.fields.has(m)) { const ft = this.fieldType(info, m); if (ft.k === 'func') return this.callHeld(`${atom(x.s)}.${info.fields.get(m).py}`, ft, a); }
      if (!ms) { if (info.c.kind === 'record' && !a.length && info.fields.has(m)) return { s: `${atom(x.s)}.${info.fields.get(m).py}`, t: this.fieldType(info, m) }; no(`calls ${m}(), which is not a method written in ${t.cls} here`); }
      const y = this.pick(ms, a.length); if (!y.isMethod) return this.own(y, null, a); return this.own(y, x.s, a, false, this.turnOf(t));
    }
    const r = this.all(`.${m}`, a, (b) => this.method(x, t, m, b, asStep, f));
    return r ?? no(`calls .${m}() on ${t.k ? 'this kind of value' : 'a value Thunder cannot tell the kind of'}`);
  }
  print(m, a, to) {
    if (to !== 'out') no('a message printed as an error'); if (m !== 'println' && m !== 'WriteLine' && m !== 'log') no(`${m}(), which does not end the line`);
    if (!a.length) return { steps: ['print("")'] };
    if (a.length > 1 && !this.js) no('a printed line with a format');
    const one = (e) => { const s0 = strip(e); this.saying = s0.k === 'call' && s0.f.k === 'member' && named(s0.f.o, 'Arrays'); const x = this.e(e); this.saying = false; if (['text', 'char', 'int', 'long'].includes(x.t.k) || (this.lang === 'java' && x.t.k === 'list' && !x.t.arr && ['int', 'long', 'char', 'text'].includes(x.t.of?.k))) return x.s; if (x.t.k === 'sb') return this.sbText(x); if (this.cs && (LISTS.has(x.t.k) || ['map', 'set'].includes(x.t.k))) no('a list printed whole, which C# writes as the name of its type'); if (x.t.k === 'rec' && !this.js) no('an object printed whole'); this.note('what is printed is written Thunder\'s way (yes, nothing, [1, 2])'); return x.s; };
    if (a.length > 1) return { steps: [`print(${a.map(one).join(', ')})`] };
    const said = this.sentence(a[0]); if (said) return { steps: [`print(${said})`] };
    return { steps: [`print(${one(a[0])})`] };
  }

  /** xs.map(x => …): the loop over xs with the function's input as its name, and what fn makes of the body. */
  over1(o, lam, fn, given = null) {
    const x = given ?? this.e(o); lam = strip(lam);
    let et = x.t.k === 'text' ? (this.js ? STR : CHR) : x.t.k === 'map' ? T('tuple', { items: [x.t.key, x.t.of], names: ['Key', 'Value'] }) : x.t.of ?? ANY;
    const src = x.t.k === 'map' ? `${x.s}.items()` : x.s;
    if (lam.k === 'ref') lam = this.refLambda(lam, et);
    if (lam.k === 'name') { const f = this.look(lam.v)?.f ?? this.top.get(lam.v)?.[0]; if (!f) no('a function given as a value'); lam = { k: 'lambda', params: [{ name: 'x' }], body: { k: 'call', f: lam, args: [{ k: 'name', v: 'x' }] } }; }
    if (lam.k === 'lambda' && lam.params[0]?.parts) {
      const ps = lam.params[0].parts, items = et.k === 'tuple' ? et.items : ps.map(() => et.of ?? ANY); if (lam.params.length > 1 || lam.body.k === 'block') no('a function given as a value that has steps of its own');
      if (ps.length === 1 && et.k !== 'tuple') this.note(ONE_PART);
      if (ps.length === 1) return this.scoped(() => { const row = this.fresh('row'); if (ps[0]) this.scopes.at(-1).set(ps[0], { n: ps[0], py: `${row}[0]`, t: items[0] ?? ANY }); const n = this.pre.length, b = fn(lam.body); if (this.pre.length > n) no('a change made inside a list that is being made'); return { ...b, v: null, loop: `for ${row} in ${src}` }; });
      if (et.k !== 'tuple') this.note('each item taken apart here has exactly as many parts as there are names');
      else if (this.js && items.length !== ps.length) this.note(`each item taken apart here has exactly ${ps.length} values (Core stops for more)`);
      return this.scoped(() => { const v = ps.map((p, i) => (p ? this.declare(p, items[i] ?? ANY).py : this.fresh('unused'))).join(', '); const n = this.pre.length, b = fn(lam.body); if (this.pre.length > n) no('a change made inside a list that is being made'); return { ...b, v: null, loop: `for ${v} in ${src}` }; });
    }
    if (lam.k !== 'lambda' || lam.params.length > 2 || lam.body.k === 'block') no('a function given as a value that has steps of its own');
    return this.scoped(() => {
      if (lam.params[0]?.type && !et.k) et = this.t(lam.params[0].type);
      const two = lam.params.length === 2, i = two ? this.declare(lam.params[1].name, this.js ? NUM : INT) : null; if (i) i.nn = true;
      const v = lam.params[0] ? this.declare(lam.params[0].name === '_' ? 'unused' : lam.params[0].name, et) : { py: this.fresh('unused') };
      const n = this.pre.length, b = fn(lam.body); if (this.pre.length > n) no('a change made inside a list that is being made');
      return { ...b, v: v.py, loop: two ? `for ${i.py}, ${v.py} in enumerate(${src})` : `for ${v.py} in ${src}` };
    });
  }
  refLambda(r, et) {
    const o = strip(r.o), x = { k: 'name', v: 'x', line: r.line }, p = [{ name: 'x', type: null }];
    if (o.k === 'name' && ['Integer', 'Long', 'Character', 'Double'].includes(o.v) && ['intValue', 'valueOf', 'longValue', 'doubleValue', 'charValue'].includes(r.name)) return { k: 'lambda', params: p, body: x };
    if (o.k === 'name' && this.classes.has(o.v)) { const i = this.classes.get(o.v), m = i.methods.get(r.name)?.[0]; return { k: 'lambda', params: p, body: m && !m.isMethod ? { k: 'call', f: { k: 'member', o, name: r.name }, args: [x] } : { k: 'call', f: { k: 'member', o: x, name: r.name }, args: [] } }; }
    if (o.k === 'name' && o.v === 'this') return { k: 'lambda', params: p, body: { k: 'call', f: { k: 'name', v: r.name }, args: [x] } };
    if (o.k === 'name' && ['String', 'List', 'Set', 'Map'].includes(o.v) && ['length', 'size', 'isEmpty', 'toLowerCase', 'toUpperCase', 'trim'].includes(r.name)) return { k: 'lambda', params: p, body: { k: 'call', f: { k: 'member', o: x, name: r.name }, args: [] } };
    if (o.k === 'name' && ['String', 'Math', 'Integer'].includes(o.v)) return { k: 'lambda', params: p, body: { k: 'call', f: { k: 'member', o, name: r.name }, args: [x] } };
    void et; return no('a function given by its name (::)');
  }
  /** How a comparison of a and b orders items: [{ e, desc }], each a value worked out from one item called x. */
  orderOf(c, et) {
    c = strip(c); const swap = (e, from, to) => JSON.parse(JSON.stringify(e), (k, v) => (v && v.k === 'name' && v.v === from ? { ...v, v: to } : v));
    const X = { k: 'name', v: ITEM };
    if (c.k === 'call' && c.f.k === 'member') {
      const o = strip(c.f.o), m = c.f.name;
      if (named(o, 'Comparator') && /^comparing(Int|Long|Double)?$/.test(m)) { const r = this.lamBody(c.args[0], et); const more = c.args[1] ? this.orderOf(c.args[1], null) : null; return [{ e: r, desc: more ? more[0].desc : false }]; }
      if ((named(o, 'Comparator') && m === 'naturalOrder') ) return [{ e: X, desc: false }];
      if ((named(o, 'Comparator') && m === 'reverseOrder') || (named(o, 'Collections') && m === 'reverseOrder' && !c.args.length)) return [{ e: X, desc: true }];
      if (named(o, 'Collections') && m === 'reverseOrder') return this.orderOf(c.args[0], et).map((p) => ({ ...p, desc: !p.desc }));
      if (named(o, 'Entry') || (o.k === 'member' && o.name === 'Entry')) { const i = m === 'comparingByKey' ? 0 : m === 'comparingByValue' ? 1 : no('this order'); const more = c.args[0] ? this.orderOf(c.args[0], null) : null; return [{ e: { k: 'entryPart', i }, desc: more ? more[0].desc : false }]; }
      if (/^thenComparing(Int|Long|Double)?$/.test(m)) { const a0 = strip(c.args[0]); const next = a0.k === 'lambda' && a0.params.length === 2 || a0.k === 'call' ? this.orderOf(a0, et) : [{ e: this.lamBody(a0, et), desc: c.args[1] ? this.orderOf(c.args[1], null)[0].desc : false }]; return [...this.orderOf(o, et), ...next]; }
      if (m === 'reversed') return this.orderOf(o, et).map((p) => ({ ...p, desc: !p.desc }));
      if (named(o, 'Comparer') || m === 'Create') return this.orderOf(c.args[0], et);
    }
    if (c.k === 'ref') { const o = strip(c.o); if (['Integer', 'Long', 'Double', 'Character'].includes(o.v) && c.name === 'compare') return [{ e: X, desc: false }]; if (['Integer', 'String', 'Long'].includes(o.v) && c.name === 'compareTo') return [{ e: X, desc: false }]; no('an order given by its name (::)'); }
    // An order with a name: const byRatio = (i, j) => …, or Comparator<Part> byValue = …
    if (c.k === 'name' && this.look(c.v)?.order) return this.orderOf(this.look(c.v).order, et);
    if (c.k === 'name') { const f = this.look(c.v)?.f ?? this.free?.get?.(c.v)?.[0]; const b = f?.m?.body?.body; if (b?.length === 1 && b[0].k === 'return' && b[0].e && f.m.params.length === 2) c = { k: 'lambda', params: f.m.params, body: b[0].e, line: c.line }; }
    if (c.k !== 'lambda' || c.params.length !== 2) no('an order Thunder could not read');
    const [a, b] = c.params.map((p) => p.name);
    const one = (l, r) => {
      const la = some(l, (x) => named(x, a) && x.k === 'name'), lb = some(l, (x) => named(x, b) && x.k === 'name');
      if (la === lb) no('an order Thunder could not read'); const mine = la ? a : b, other = la ? b : a;
      if (!same(swap(l, mine, other), r)) no('an order that compares two different things');
      if (some(l, (x) => ['inc', 'assign'].includes(x.k))) no('an order that changes something'); return { e: swap(l, mine, ITEM), desc: !la };
    };
    const read = (e) => {
      e = strip(e);
      if (e.k === 'bin' && e.op === '-') return [one(e.l, e.r)];
      if (e.k === 'un' && e.op === '-') return read(e.e).map((p) => ({ ...p, desc: !p.desc }));
      if (e.k === 'bin' && e.op === '||' && this.js) return [...read(e.l), ...read(e.r)];
      if (e.k === 'call' && e.f.k === 'member' && ['compare', 'Compare'].includes(e.f.name) && e.args.length === 2 && this.ownOrder(e.f.o)) return [one(e.args[0], e.args[1])];
      if (e.k === 'call' && e.f.k === 'member' && ['compareTo', 'CompareTo'].includes(e.f.name) && e.args.length === 1) return [one(e.f.o, e.args[0])];
      if (e.k === 'call' && e.f.k === 'member' && e.f.name === 'localeCompare') no('an order of text by the reader\'s language (localeCompare)');
      if (e.k === 'cond') {
        const t = unlike(strip(e.test)), [eq, ne] = t.k === 'bin' && t.op === '!=' ? [e.else, e.then] : t.k === 'bin' && t.op === '==' ? [e.then, e.else] : [null, null];
        // compare(a, b) != 0 ? compare(a, b) : …
        if (eq && numOf(t.r) === 0 && same(strip(t.l), strip(ne))) return [...read(ne), ...(numOf(eq) === 0 ? [] : read(eq))];
        if (eq) { const first = read(ne); if (first.length !== 1) no('an order Thunder could not read'); const p = one(t.l, t.r); if (!same(p.e, first[0].e)) no('an order Thunder could not read'); return [...first, ...(numOf(eq) === 0 ? [] : read(eq))]; }
        // a < b ? -1 : a > b ? 1 : 0
        if (t.k === 'bin' && ['<', '>'].includes(t.op) && Math.abs(numOf(e.then)) === 1) { const p = one(t.l, t.r); const up = (t.op === '<') === (numOf(e.then) < 0); const r2 = strip(e.else); const rest = r2.k === 'cond' && strip(r2.test).k === 'bin' && ['<', '>'].includes(strip(r2.test).op) && Math.abs(numOf(r2.then)) === 1 && same(one(strip(r2.test).l, strip(r2.test).r).e, p.e) && numOf(r2.then) === -numOf(e.then) ? (numOf(r2.else) === 0 ? [] : read(r2.else)) : no('an order Thunder could not read'); return [{ e: p.e, desc: up ? p.desc : !p.desc }, ...rest]; }
      }
      return no('an order Thunder could not read');
    };
    if (c.body.k === 'block') {
      let ss = c.body.body.filter((s) => s.k !== 'empty'), out = null;
      // int c = compare(…); if (c != 0) return c; …
      while (ss[0]?.k === 'decl' && ss[0].vars.length === 1 && ss[0].vars[0].init && typeof ss[0].vars[0].target === 'string') { const { target, init } = ss[0].vars[0]; const put = (n) => (Array.isArray(n) ? n.map(put) : n && typeof n === 'object' ? (n.k === 'name' && n.v === target ? { k: 'paren', e: init, line: n.line } : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, put(v)]))) : n); if (some(ss.slice(1), (x) => ['assign', 'inc'].includes(x.k))) no('an order that changes something'); ss = put(ss.slice(1)); }
      for (const s of [...ss].reverse()) { if (s.k === 'return' && !out) out = { e: s.e }; else if (s.k === 'if' && !s.else && out) { const r = s.then.k === 'block' ? s.then.body[0] : s.then; if (r?.k !== 'return' || (s.then.k === 'block' && s.then.body.length > 1)) no('an order with steps of its own'); out = { e: { k: 'cond', test: s.test, then: r.e, else: out.e } }; } else no('an order with steps of its own'); }
      return read(out?.e ?? no('an order with steps of its own'));
    }
    return read(c.body);
  }
  lamBody(l, et) { l = strip(l); if (l.k === 'ref') l = this.refLambda(l, et); if (l.k !== 'lambda' || l.params.length !== 1 || l.body.k === 'block') no('an order Thunder could not read'); const n = l.params[0].name; return JSON.parse(JSON.stringify(l.body), (k, v) => (v && v.k === 'name' && v.v === n ? { ...v, v: ITEM } : v)); }
  /** Each part of an order as Python text worked out from the item written as `s`. */
  orderText(ps, et, s) {
    return ps.map((p) => this.scoped(() => {
      const v = { n: ITEM, py: s, t: et }; this.scopes.at(-1).set(ITEM, v);
      if (p.e.k === 'entryPart') { const t = et.items?.[p.e.i] ?? ANY; return { s: `${s}[${p.e.i}]`, t, desc: p.desc }; }
      const x = this.e(p.e); if (!['int', 'long', 'num', 'double', 'char', 'text', 'decimal', 'bool'].includes(x.t.k)) no('an order by a value of a kind Thunder cannot tell'); return { s: x.s, t: x.t, desc: p.desc };
    }));
  }
  /** The order a class gives its objects: compareTo(o) read as an order of two. */
  ownWay(et) {
    const info = this.classes.get(et.cls), m = (info.methods.get('compareTo') ?? info.methods.get('CompareTo'))?.[0]?.m;
    if (!m?.body || m.params.length !== 1) no('a list of objects sorted without an order');
    const me = ' me', ps = new Set([m.params[0].name]), put = (n) => (Array.isArray(n) ? n.map(put) : n && typeof n === 'object' ? (n.k === 'name' && n.v === 'this' ? { ...n, v: me } : n.k === 'name' && info.fields.has(n.v) && !ps.has(n.v) ? { k: 'member', o: { k: 'name', v: me, line: n.line }, name: n.v, maybe: false, line: n.line } : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, k === 'type' ? v : put(v)]))) : n);
    return { k: 'lambda', params: [{ name: me }, m.params[0]], body: put(m.body), line: m.line };
  }
  andOrder(cmp, et) { const o = this.sortArgs(cmp, et); return o ? `, ${o}` : ''; }
  sortArgs(cmp, et, named0 = 'x') {
    if ((!cmp || strip(cmp).k === 'null') && et?.k === 'rec') cmp = this.ownWay(et); if (!cmp) return '';
    const ps = this.orderOf(cmp, et), n = this.names.has(named0) ? this.fresh('item') : named0, xs = this.orderText(ps, et, n);
    const allDown = xs.every((x) => x.desc);
    const key = allDown || xs.every((x) => !x.desc) ? xs.map((x) => x.s) : xs.map((x) => (x.desc ? (isNum(x.t) && x.t.k !== 'char' ? `-${atom(x.s)}` : no('an order that goes up by one thing and down by text')) : x.s));
    const k = key.length === 1 ? key[0] : `(${key.join(', ')})`;
    return `${k === n ? '' : `key=lambda ${n}: ${k}`}${allDown ? `${k === n ? '' : ', '}reverse=True` : ''}`;
  }
  /** How a priority queue keeps its items: as they are, turned negative, or with what they are ordered by in front. */
  pqOrder(t, init) {
    if (this.cs) { if (init?.k === 'new' && init.args.some((a) => ['call', 'lambda'].includes(strip(a).k))) { const ps = this.orderOf(init.args.find((a) => ['call', 'lambda'].includes(strip(a).k)), t.by); return { cs: true, neg: ps.length === 1 && ps[0].desc, refuse: ps.length > 1 ? 'a priority queue with an order of its own' : null }; } return { cs: true }; }
    if (init?.k !== 'new') return { natural: true, guess: true };
    const cmp = init.args.find((a) => { const s = strip(a); return ['lambda', 'ref'].includes(s.k) || (s.k === 'call' && !isNum(this.typeOf(s))); });
    if (!cmp && init.args.some((a) => { const y = this.typeOf(a); return !isNum(y) && !['list', 'set', 'pq', 'deque', 'stack', 'queue'].includes(y.k); })) return { refuse: 'an order or a comparer given by its name' };
    if (!cmp) { if (t.of?.k === 'rec') return { refuse: 'a priority queue of objects ordered by their own compareTo' }; return { natural: true }; }
    try {
      const ps = this.orderOf(cmp, t.of);
      const isX = (p) => p.e.k === 'name' && p.e.v === ITEM;
      if (ps.length === 1 && isX(ps[0])) return ps[0].desc ? (['int', 'long', 'double'].includes(t.of?.k) ? { neg: true } : { refuse: 'a priority queue that gives the largest text first' }) : { natural: true };
      // a[0], then a[1]: the same order the lists themselves have.
      if (LISTS.has(t.of?.k) && ps.every((p, i) => !p.desc && p.e.k === 'index' && named(p.e.o, ITEM) && numOf(p.e.i) === i)) return { natural: true, ties: ps.length };
      return { keys: ps };
    } catch (e) { if (!(e instanceof No)) throw e; return { refuse: e.message }; }
  }
  pq(x, t, m, a, asStep) {
    const h = t.how ?? { natural: true }; if (h.refuse) no(h.refuse); this.heap = true;
    const ties = () => { if (h.ties || h.keys || h.cs) this.note('items that come out equal in the queue\'s order may come out in any order'); };
    const size = () => ({ s: `len(${x.s})`, t: INT, nn: true });
    const of = t.of?.k ? t.of : ANY;
    const num = (v) => (h.neg ? { s: `-${atom(v)}`, t: of } : { s: v, t: of });
    if (h.cs) {
      if (m === 'Enqueue') { ties(); const p = this.give(a[1], t.by); return { steps: [`heapq.heappush(${x.s}, (${h.neg ? `-${atom(p)}` : p}, ${this.give(a[0], of)}))`] }; }
      if (m === 'Dequeue') return { s: `heapq.heappop(${x.s})[1]`, t: of }; if (m === 'Peek') return { s: `${atom(x.s)}[0][1]`, t: of }; if (m === 'Clear') return { steps: [`${x.s}.clear()`] };
      if ((m === 'TryDequeue' || m === 'TryPeek') && a.length === 2) return this.tryTake(x, t, a, null, ([v, p]) => { const e0 = this.fresh('entry'); return [`    ${e0} = ${m === 'TryPeek' ? `${atom(x.s)}[0]` : `heapq.heappop(${x.s})`}`, `    ${p.py} = ${h.neg ? `-${e0}[0]` : `${e0}[0]`}`, `    ${v.py} = ${e0}[1]`]; });
      if (m === 'EnqueueDequeue' || m === 'DequeueEnqueue') no(m);
      return null;
    }
    switch (m) {
      case 'add': case 'offer': {
        if (!asStep) return null;
        if (!h.keys) { if (of.k === 'rec') no('a priority queue of objects ordered by their own compareTo'); ties(); const v = this.give(a[0], of); return { steps: [`heapq.heappush(${x.s}, ${h.neg ? `-${atom(v)}` : v})`] }; }
        if (of.k === 'rec') no('a priority queue of objects in an order of its own');
        ties(); let v = this.give(a[0], of); if (!/^\w+$/.test(v)) { const n = this.fresh('item'); this.pre.push(`${n} = ${v}`); v = n; }
        const ks = this.orderText(h.keys, of, v).map((k) => (k.desc ? (isNum(k.t) && k.t.k !== 'char' ? `-${atom(k.s)}` : no('a priority queue that gives the largest text first')) : k.s));
        return { steps: [`heapq.heappush(${x.s}, (${ks.join(', ')}, ${v}))`] };
      }
      case 'poll': case 'remove': if (a.length) return null; if (m === 'poll') this.note('a queue is not empty when an item is taken from it or looked at (Java gives null; Core stops)'); if (!asStep || true) { if (asStep) return { steps: [`heapq.heappop(${x.s})`] }; return h.keys ? { s: `heapq.heappop(${x.s})[${h.keys.length}]`, t: of } : num(`heapq.heappop(${x.s})`); }
      case 'peek': case 'element': return h.keys ? { s: `${atom(x.s)}[0][${h.keys.length}]`, t: of } : num(`${atom(x.s)}[0]`);
      case 'size': return size(); case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES }; case 'clear': return { steps: [`${x.s}.clear()`] };
      default: return null;
    }
  }

  /** Math.max(a, b), Arrays.sort(xs), Integer.parseInt(t): functions that belong to a name. */
  library(o, m, a, asStep) {
    const g = (i, t) => this.give(a[i], t), n = a.length, x = (i) => this.e(a[i]), bump = (...ts) => (this.js ? { ...NUM, frac: ts.some((t) => t.frac) } : ts.some((t) => t.k === 'double') ? DBL : ts.some((t) => t.k === 'decimal') ? T('decimal') : ts.some((t) => t.k === 'long') ? LONG : INT);
    switch (o) {
      case 'object': if (m === 'ReferenceEquals') return { s: `${x(0).s} is ${x(1).s}`, t: YES }; return null;
      case 'Math': case 'MathF': {
        const M = m[0].toLowerCase() + m.slice(1);
        if (['max', 'min'].includes(M)) {
          if (this.js && n === 1 && a[0].k === 'spread') { const y = this.e(a[0].e); this.note('the list is not empty when its largest or smallest is asked'); return { s: `${M}(${y.s})`, t: { ...NUM } }; }
          if (this.js && a.some((y) => y.k === 'spread')) { const s = a.map((y) => (y.k === 'spread' ? atom(`list(${this.e(y.e).s})`) : `[${this.e(y).s}]`)).join(' + '); return { s: `${M}(${s})`, t: NUM }; }
          const xs = a.map((y) => this.e(y)); if (!xs.every((y) => isNum(y.t))) no(`Math.${m} of values Thunder cannot tell are numbers`); if (!n) no(`Math.${m} of no values`); if (n === 1) return { ...xs[0], s: this.asInt(xs[0]) }; return { s: `${M}(${xs.map((y) => this.asInt(y)).join(', ')})`, t: bump(...xs.map((y) => y.t)), nn: M === 'max' ? xs.some((y) => y.nn) : xs.every((y) => y.nn), frac: xs.some((y) => y.frac) };
        }
        if (M === 'abs') { const y = x(0); if (!this.js && isInt(y.t)) this.over = true; return { s: `abs(${this.asInt(y)})`, t: y.t.k === 'char' ? INT : y.t, nn: true, frac: y.frac }; }
        const d = strip(a[0]), div = d?.k === 'bin' && d.op === '/' ? d : null;
        if (M === 'floor' || (M === 'trunc' || M === 'truncate')) { const y = x(0); if (M === 'floor') { if (div && !this.decimal(div.l) && !this.decimal(div.r)) return { s: `${atom(this.int(div.l))} // ${atom(this.int(div.r))}`, t: this.js ? NUM : DBL, whole: true, nn: y.nn }; this.math = true; return { s: `math.floor(${y.s})`, t: this.js ? NUM : DBL, whole: true, nn: y.nn }; } if (div && this.js && !this.decimal(div.l) && !this.decimal(div.r)) return { s: `__quot__(${this.int(div.l)}, ${this.int(div.r)})`, t: NUM, nn: y.nn }; return { s: `int(${y.s})`, t: this.js ? NUM : DBL, whole: true, nn: y.nn }; }
        if (M === 'ceil' || M === 'ceiling') { const y = x(0); if (div) return { s: `-((-${atom(this.int(div.l))}) // ${atom(this.int(div.r))})`, t: this.js ? NUM : DBL, whole: true, nn: y.nn }; this.math = true; return { s: `math.ceil(${y.s})`, t: this.js ? NUM : DBL, whole: true }; }
        if (M === 'pow') { const l = x(0), r = x(1); this.over = true; return { s: `${atom(l.s)} ** ${atom(r.s)}`, t: this.js ? NUM : DBL, whole: isInt(l.t) && isInt(r.t), nn: l.nn }; }
        if (M === 'floorMod') return { s: `${atom(this.int(a[0]))} % ${atom(this.int(a[1]))}`, t: bump(x(0).t, x(1).t) }; if (M === 'floorDiv') return { s: `${atom(this.int(a[0]))} // ${atom(this.int(a[1]))}`, t: bump(x(0).t, x(1).t) };
        if (['addExact', 'multiplyExact', 'subtractExact'].includes(M)) { this.over = true; return { s: `${atom(this.int(a[0]))} ${{ addExact: '+', multiplyExact: '*', subtractExact: '-' }[M]} ${atom(this.int(a[1]))}`, t: bump(x(0).t, x(1).t) }; }
        if (M === 'round' && !this.cs) { const y = x(0); if (isInt(y.t)) return y; this.math = true; return { s: `math.floor(${y.s} + 0.5)`, t: this.js ? NUM : LONG, whole: true, nn: y.nn }; }
        if (M === 'sign') no('Math.sign'); return no(`Math.${m}, which Core does not have`);
      }
      case 'Integer': case 'Long': case 'int': case 'long': case 'Int32': case 'Convert':
        if (/^(parseInt|parseLong|Parse|ToInt32)$/.test(m) && n === 1) { const y = x(0); if (y.t.k !== 'text') return null; return { s: `int(${y.s})`, t: o === 'Long' || o === 'long' ? LONG : INT }; }
        if (m === 'valueOf' && n === 1) { const y = x(0); return y.t.k === 'text' ? { s: `int(${y.s})`, t: INT } : { ...y, t: { ...y.t, box: true } }; }
        if (m === 'toString' && n === 1) return { s: this.text(a[0]), t: STR };
        if (['max', 'min'].includes(m)) return this.library('Math', m, a); if (m === 'sum') { this.over = true; return { s: `${atom(this.int(a[0]))} + ${atom(this.int(a[1]))}`, t: INT }; }
        if (m === 'bitCount') { if (n !== 1 || !this.nn(a[0])) no('a count of the bits of a number that can be below 0'); if (/\bbinary_?ones\b/i.test(this.src)) no('a count of the bits of a number, in code that has its own binaryOnes'); this.u16.add('binary_ones'); return { s: `binary_ones(${this.int(a[0])})`, t: INT, nn: true }; } if (m === 'compare' && n === 2 && !this.calls(a[0]) && !this.calls(a[1])) { const l = atom(this.int(a[0])), r = atom(this.int(a[1])); return { s: `-1 if ${l} < ${r} else (1 if ${l} > ${r} else 0)`, t: INT }; } if (m === 'compare' || m === 'signum') no(`${o}.${m} outside an order`); return null;
      case 'Character': case 'char': {
        const M = m[0].toLowerCase() + m.slice(1), y = x(0); if (['valueOf', 'toString'].includes(M)) return { s: y.s, t: M === 'toString' ? STR : CHR };
        if (y.t.k !== 'char') no(`${o}.${m} of a number`);
        if (M === 'isDigit' || M === 'isAsciiDigit') return { s: `${atom(y.s)}.isdigit()`, t: YES }; if (['isLetter', 'isAlphabetic', 'isAsciiLetter'].includes(M)) return { s: `${atom(y.s)}.isalpha()`, t: YES };
        if (['isLetterOrDigit'].includes(M)) return { s: `${atom(y.s)}.isalnum()`, t: YES }; if (M === 'toLowerCase' || M === 'toLower' || M === 'toLowerInvariant') return { s: `${atom(y.s)}.lower()`, t: CHR }; if (M === 'toUpperCase' || M === 'toUpper' || M === 'toUpperInvariant') return { s: `${atom(y.s)}.upper()`, t: CHR };
        if (M === 'getNumericValue') { this.note('the characters read as numbers are digits'); return { s: `int(${y.s})`, t: INT, nn: true }; } return null;
      }
      case 'String': case 'string':
        if (m === 'valueOf') { const y = x(0); if (y.t.k === 'list' && y.t.of?.k === 'char') return { s: `"".join(${y.s})`, t: STR }; return { s: this.text(a[0]), t: STR }; }
        if (m === 'join' || m === 'Join') { if (n === 2) { const y = this.inOrder(x(1)); if (['list', 'set', 'deque', 'queue'].includes(y.t.k)) { const s = ['text', 'char'].includes(y.t.of?.k) ? y.s : ['int', 'long'].includes(y.t.of?.k) && this.cs ? `str(x) for x in ${y.s}` : no('a list joined as text whose items are not text'); if (y.t.hash) this.order(y.t); return { s: `${atom(this.text(a[0]))}.join(${s})`, t: STR }; } } return { s: `${atom(this.text(a[0]))}.join([${a.slice(1).map((y) => this.text(y)).join(', ')}])`, t: STR }; }
        if (m === 'fromCharCode' && n === 1 && this.js) return { s: `chr(${this.int(a[0])})`, t: STR };
        if (m === 'IsNullOrEmpty') { const y = x(0); if (y.t.k !== 'text') no('IsNullOrEmpty of a value Thunder cannot tell is text'); if (!/^\w+$/.test(y.s)) return null; return { s: `${y.s} is None or len(${y.s}) == 0`, t: YES }; } if (m === 'Concat') { const y = x(0); if (n === 1 && y.t.k === 'list') return { s: `"".join(${y.s})`, t: STR }; } return null;
      case 'System': if (m === 'arraycopy' && asStep) { const [f, i, d, j, c] = [atom(x(0).s), this.int(a[1]), atom(x(2).s), this.int(a[3]), atom(this.int(a[4]))]; const part = (p) => (p === '0' ? `:${c}` : `${p}:${atom(p)} + ${c}`); this.note('the part that is copied is inside both lists'); return { steps: [`${d}[${part(j)}] = ${f}[${part(i)}]`] }; } return null;
      case 'Arrays': case 'Array': return this.arrays(m, a, asStep);
      case 'Collections':
        if (m === 'sort') return { steps: [`${x(0).s}.sort(${this.sortArgs(a[1], x(0).t.of)})`] }; if (m === 'reverse') return { steps: [`${x(0).s}.reverse()`] };
        if ((m === 'max' || m === 'min') && n === 1 && x(0).t.of?.k === 'rec') no('the largest or smallest of objects in an order of their own'); if ((m === 'max' || m === 'min') && n === 1) return { s: `${m}(${x(0).s})`, t: x(0).t.of }; if (m === 'swap') { const s = atom(x(0).s), i = this.int(a[1]), j = this.int(a[2]); return { steps: [`${s}[${i}], ${s}[${j}] = ${s}[${j}], ${s}[${i}]`] }; }
        if (/^empty(List|Set|Map)$/.test(m)) return m === 'emptyList' ? { s: '[]', t: list() } : m === 'emptySet' ? { s: 'set()', t: T('set', { of: ANY }) } : { s: '{}', t: T('map', { key: ANY, of: ANY }) };
        if (m === 'nCopies') { const y = x(1); return { s: `[${y.s}] * ${atom(this.int(a[0]))}`, t: list(y.t) }; } if (m === 'addAll' && asStep) return { steps: a.slice(1).map((y) => `${x(0).s}.${x(0).t.k === 'set' ? 'add' : 'append'}(${this.give(y, x(0).t.of)})`) }; if (m === 'unmodifiableList') return x(0); if (m === 'singletonList') { const y = x(0); return { s: `[${y.s}]`, t: list(y.t) }; } return null;
      case 'List': case 'Set': case 'Map':
        if (m === 'of' || m === 'copyOf') { if (o === 'Map') { if (n % 2) return null; const ks = a.filter((_, i) => !(i % 2)), vs = a.filter((_, i) => i % 2); return { s: `{${ks.map((k, i) => `${this.e(k).s}: ${this.e(vs[i]).s}`).join(', ')}}`, t: T('map', { key: n ? this.typeOf(ks[0]) : ANY, of: n ? this.typeOf(vs[0]) : ANY, hash: true }) }; } if (n === 1 && (m === 'copyOf' || (this.typeOf(a[0]).arr))) { const y = x(0); return { s: `${o === 'Set' ? 'set' : 'list'}(${y.s})`, t: { ...list(y.t.of), k: o === 'Set' ? 'set' : 'list' } }; } const ys = a.map((y) => this.e(y)); if (o === 'Set' && ys[0] && this.byItself(ys[0].t)) no(SAME); if (o === 'Set') return { s: n ? `{${ys.map((y) => y.s).join(', ')}}` : 'set()', t: T('set', { of: ys[0]?.t ?? ANY, hash: true }) }; return { s: `[${ys.map((y) => y.s).join(', ')}]`, t: list(ys[0]?.t ?? ANY, { fixed: 'all' }) }; } return null;
      case 'Objects': if (m === 'equals') { const l = x(0), r = x(1); return { s: `${atom(l.s)} == ${atom(r.s)}`, t: YES }; } return null;
      case 'Console': case 'console': return this.print(m, a, 'out');
      case 'Number': if (m === 'isInteger') no('Number.isInteger'); if (m === 'parseInt') return this.call({ k: 'call', f: { k: 'name', v: 'parseInt' }, args: a }, false); return null;
      case 'Enumerable': if (m === 'Reverse' && n === 1) return { s: `list(reversed(${x(0).s}))`, t: list(x(0).t.of) }; if (m === 'Range' && n === 2) { const f = this.int(a[0]), c = this.int(a[1]); return { s: f === '0' ? `range(${c})` : `range(${f}, ${atom(f)} + ${atom(c)})`, t: list(INT, { lazy: true }) }; } if (m === 'Repeat' && n === 2) { const y = x(0); return { s: `[${y.s}] * ${atom(this.int(a[1]))}`, t: list(y.t) }; } return null;
      case 'IntStream': if (m === 'range' || m === 'rangeClosed') return { s: `range(${this.int(a[0])}, ${this.int(a[1])}${m === 'rangeClosed' ? ' + 1' : ''})`, t: list(INT, { stream: true }) }; return null;
      case 'Object': if (this.js && ['keys', 'values', 'entries'].includes(m)) { const y = x(0); if (y.t.k !== 'map') return null; this.note('the keys of an object are not whole numbers (JavaScript gives those first, smallest first)'); return { s: `list(${y.s}.${{ keys: 'keys', values: 'values', entries: 'items' }[m]}())`, t: list(m === 'keys' ? STR : m === 'values' ? y.t.of : T('tuple', { items: [STR, y.t.of] })) }; } return null;
      default: return null;
    }
  }
  arrays(m, a, asStep) {
    const x = (i) => this.e(a[i]), n = a.length;
    switch (m) {
      case 'from': {
        if (!this.js) return null; const o = strip(a[0]), lam = a[1];
        if (o.k === 'object' && o.entries.length === 1 && o.entries[0].key === 'length') { const c = this.int(o.entries[0].value); const l = strip(lam); if (l?.k !== 'lambda' || l.body.k === 'block') no('a list made this way'); return this.scoped(() => { const i = l.params[1] ? this.declare(l.params[1].name, NUM) : null; if (i) i.nn = true; const y = this.e(l.body); return { s: `[${y.s} for ${i ? i.py : '_'} in range(${c})]`, t: list(y.t) }; }); }
        const y = x(0); if (lam) { const r = this.over1(a[0], lam, (b) => this.e(b)); return { s: `[${r.s} ${r.loop}]`, t: list(r.t) }; } return { s: `list(${y.t.k === 'map' ? `${y.s}.items()` : y.s})`, t: list(y.t.k === 'text' ? STR : y.t.k === 'map' ? T('tuple', { items: [y.t.key, y.t.of] }) : y.t.of ?? ANY) };
      }
      case 'isArray': return no('Array.isArray'); case 'of': return { s: `[${a.map((y) => this.e(y).s).join(', ')}]`, t: list(this.typeOf(a[0])) };
      case 'sort': case 'Sort': { if (!asStep) return null; const y = x(0); if (n === 3) { if (m === 'Sort') return null; const s = atom(y.s), i = this.int(a[1]), j = this.int(a[2]); return { steps: [`${s}[${i}:${j}] = sorted(${s}[${i}:${j}])`] }; } if (n > 1 && m === 'Sort' && this.typeOf(a[1]).k === 'list') return null; const srt = this.sortArgs(a[1], y.t.of); return { steps: [`${y.s}.sort(${srt})`] }; }
      case 'fill': case 'Fill': { const y = x(0), i = this.fresh('i'); let v = strip(a.at(-1)); if (asStep && !this.peeking && some(v, (z) => ['new', 'newArray', 'call', 'list', 'inc', 'assign'].includes(z.k))) { const one = this.fresh('filled'), text = this.give(v, y.t.of); this.pre.push(`${one} = ${text}`); v = { k: 'raw', x: { s: one, t: y.t.of } }; } if (n === 4) return { steps: [`for ${i} in range(${this.int(a[1])}, ${this.int(a[2])}):`, `    ${atom(y.s)}[${i}] = ${this.give(v, y.t.of)}`] }; return { steps: [`for ${i} in range(len(${y.s})):`, `    ${atom(y.s)}[${i}] = ${this.give(v, y.t.of)}`] }; }
      case 'asList': { if (n === 1 && this.typeOf(a[0]).arr) return { s: x(0).s, t: list(x(0).t.of) }; return { s: `[${a.map((y) => this.e(y).s).join(', ')}]`, t: list(n ? this.typeOf(a[0]) : ANY, { fixed: 'size' }) }; }
      case 'copyOfRange': { const i = this.int(a[1]), j = this.int(a[2]); this.note('the part of the list that is copied is there'); return { s: `${atom(x(0).s)}[${i}:${j}]`, t: x(0).t }; }
      case 'copyOf': { const y = x(0), c = this.int(a[1]); if (c === `len(${y.s})`) return { s: `list(${y.s})`, t: y.t }; const z = isRef(y.t.of) ? 'None' : this.zero(y.t.of), more = c.startsWith(`len(${y.s}) + `) ? c.slice(`len(${y.s}) + `.length) : null; if (more) return { s: `${atom(y.s)} + [${z}] * ${atom(more)}`, t: y.t }; if (c.startsWith(`len(${y.s}) - `)) return { s: `${atom(y.s)}[:${c}]`, t: y.t }; return { s: `(${atom(y.s)} + [${z}] * ${atom(c)})[:${c}]`, t: y.t }; }
      case 'equals': case 'deepEquals': return { s: `${atom(x(0).s)} == ${atom(x(1).s)}`, t: YES };
      case 'stream': if (n === 1) return { s: x(0).s, t: { ...x(0).t, stream: true, arr: false } }; return null;
      case 'toString': { const y = x(0); if (['int', 'long', 'char', 'text', 'list'].includes(y.t.of?.k) && y.t.of.k !== 'list') return this.saying ? { s: y.s, t: list(y.t.of) } : { s: `"[" + ", ".join(${['char', 'text'].includes(y.t.of.k) ? y.s : `str(item) for item in ${y.s}`}) + "]"`, t: STR }; return no('a list written as text'); }
      case 'deepToString': { const y = x(0); if (y.t.of?.of && ['int', 'long', 'char', 'text'].includes(y.t.of.of.k)) return { s: y.s, t: list(INT) }; return null; }
      case 'Reverse': return { steps: [`${x(0).s}.reverse()`] };
      case 'Copy': { if (!asStep) return null; if (n === 5) return this.library('System', 'arraycopy', a, true); const c = this.int(a[2]); this.note('the part that is copied is inside both lists'); return { steps: [`${atom(x(1).s)}[:${c}] = ${atom(x(0).s)}[:${c}]`] }; }
      case 'Resize': { const r = strip(a[0]?.ref ?? {}); if (!asStep || !['name', 'member'].includes(r.k)) return null; const y = this.e(r), c = this.int(a[1]), z = isRef(y.t.of) ? 'None' : this.zero(y.t.of); return { steps: [`${this.place(r)} = (${atom(y.s)} + [${z}] * ${atom(c)})[:${c}]`] }; } case 'IndexOf': return null; case 'Empty': return { s: '[]', t: list() };
      default: return null;
    }
  }
  /** Locale.ROOT, Locale.ENGLISH, CultureInfo.InvariantCulture: letters change case the plain way, as in Core. */
  plainLetters(e) { e = strip(e); return e?.k === 'member' && ((named(e.o, 'Locale') && ['ROOT', 'ENGLISH', 'US', 'UK'].includes(e.name)) || (named(e.o, 'CultureInfo') && e.name === 'InvariantCulture')); }
  /** StringComparer.Ordinal: text in the order of its letters, which is Core's order. */
  ordinalOrder(e) { e = strip(e); return e?.k === 'member' && e.name === 'Ordinal' && named(e.o, 'StringComparer'); }
  /** toArray(new String[0]): the value only names the kind of array, so nothing of it is lost. */
  kindOnly(e) { e = strip(e); return e?.k === 'newArray' && e.sizes.length === 1 && numOf(e.sizes[0]) === 0; }
  /** A value that can have something after the point by how it is written: a division, or a decimal in it. */
  decimal(e) { return !!this.typeOf(e).frac || some(e, (x) => (x.k === 'bin' && x.op === '/') || (x.k === 'num' && !Number.isInteger(Number(x.v)))); }
  /** What JavaScript's bit signs do to a number first: drop what is after the point (7.9 is 7, -7.9 is -7). */
  toWhole(e) { const x = strip(e); return x.k === 'bin' && x.op === '/' && !this.decimal(x.l) && !this.decimal(x.r) ? { s: `__quot__(${this.int(x.l)}, ${this.int(x.r)})`, t: NUM } : this.library('Math', 'trunc', [e]); }
  /** By how many places bits are moved: Java, C# and JavaScript use only the low 5 bits of it (6 for a long), Core all of it. */
  places(e, t) { const most = t?.k === 'long' ? 63 : 31, k = numOf(e); if (k !== null) { if (k < 0 || k > most) no(`bits moved by ${k} places (only 0 to ${most} mean the same in Core)`); return; } this.note(`bits are moved by 0 to ${most} places`); }
  /** Trimming: Core takes off spaces, tabs, line ends and the other spaces of Unicode. */
  trims(m) { if (this.js) this.note('text that is trimmed has no U+FEFF at its ends (JavaScript takes it off; Core keeps it)'); else if (this.lang === 'java' && m === 'trim') this.note('text that is trimmed has only spaces, tabs and line ends at its ends (Java\'s trim() takes off every character up to U+0020 and keeps other spaces, such as U+00A0)'); }
  /** StringComparison.Ordinal: letter by letter, which is how Core compares text. */
  ordinal(e) { e = strip(e); return e?.k === 'member' && e.name === 'Ordinal' && named(e.o, 'StringComparison'); }
  /** A place in a text or a list that JavaScript was given: a whole number, in Python's words. */
  whereAt(e) { const x = this.e(e, INT); if (x.frac || x.t.frac || !isNum(x.t)) no('a place that is not a whole number'); if (numOf(e) === null) this.note('positions are whole numbers'); return this.asInt(x); }
  /** text from a place on, the way JavaScript's startsWith and includes count it: a place below 0 is the start. */
  textFrom(s, e) { const k = numOf(e); if (k !== null) return k <= 0 ? s : `${s}[${k}:]`; const p = this.whereAt(e); return `${s}[${this.nn(e) ? p : `max(${p}, 0)`}:]`; }
  /** text up to a place, the way JavaScript's endsWith counts it: a place below 0 is the start. */
  textTo(s, e) { const k = numOf(e); if (k !== null) return `${s}[:${Math.max(k, 0)}]`; const p = this.whereAt(e); return `${s}[:${this.nn(e) ? p : `max(${p}, 0)`}]`; }
  /** a list from a place on, the way JavaScript's includes counts it: a place below 0 is counted from the end. */
  listFrom(x, e) {
    const s = atom(x.s), k = numOf(e); if (k !== null) return k === 0 ? s : `${s}[${k}:]`;
    const p = this.whereAt(e); if (this.nn(e)) return `${s}[${p}:]`;
    if (!/^\w+$/.test(x.s) || !/^\w+$/.test(p)) no('includes() from a place that is worked out');
    return `(${s}[${p}:] if ${p} >= 0 else ${s}[max(len(${s}) + ${p}, 0):])`;
  }
  find(s, v) { return { s: `${atom(s)}.find(${v})`, t: this.js ? NUM : INT }; }

  /** What a list, a text, a map, or a queue does. null when Thunder does not know it. */
  method(x, t, m, a, asStep, f) {
    if (this.cs && t.k === 'map' && /^(Select|Where|OrderBy|OrderByDescending|Any|All|Sum|Max|Min|First|ToList|ToArray|Aggregate)$/.test(m) || (this.cs && t.k === 'map' && m === 'Count' && a.length)) { this.order(t); const way = t.sorted ? 'sorted' : 'list'; t = list(T('tuple', { items: [t.key, t.of], names: ['Key', 'Value'] })); x = { ...x, s: `${way}(${x.s}.items())`, t }; f = { ...f, o: { k: 'raw', x, line: f.line } }; }
    if (this.js && !t.k && !t.ext && ['push', 'pop', 'shift', 'unshift', 'filter', 'map', 'some', 'every', 'forEach', 'reduce', 'find', 'sort', 'join'].includes(m) && this.soft(f.o)) { this.note(`${this.saidAs(f.o)} is a list (an array)`); t = list(ANY); x = { ...x, t }; }
    let s = atom(x.s); const n = a.length, e = (i) => this.e(a[i]), g = (i) => this.give(a[i], t.of), N = this.js ? NUM : INT;
    // (xs.OrderBy(x => x, StringComparer.Ordinal): call() let only that comparer by, and it is Core's own order.)
    if (this.cs && Object.hasOwn(COMPARED, m) && n === COMPARED[m] + 1 && this.ordinalOrder(a[n - 1])) void 0;
    const len = () => ({ s: `len(${x.s})`, t: N, nn: true }), step = (...xs) => (asStep ? { steps: xs } : null);
    if (m === 'equals' || m === 'Equals' || m === 'SequenceEqual') { if (!t.k || n !== 1) return null; const r = e(0); if (m !== 'SequenceEqual' && this.byItself(t)) return { s: `${s} is ${atom(r.s)}`, t: YES }; if (r.t.k !== t.k && !(isNum(t) && isNum(r.t)) && r.t.k) no('equals between different kinds'); return { s: `${s} == ${atom(r.s)}`, t: YES }; }
    if (t.k === 'pq') return this.pq(x, t, m, a, asStep);
    if (/^[cC]ompareTo$/.test(m) && n === 1 && isNum(t) && !this.calls(f.o) && !this.calls(a[0]) && isNum(this.typeOf(a[0]))) { const r = atom(e(0).s); return { s: `-1 if ${s} < ${r} else (1 if ${s} > ${r} else 0)`, t: INT }; }
    if (t.optional && ['getAsInt', 'getAsLong', 'getAsDouble', 'get', 'orElseThrow'].includes(m) && !n) { this.note('the list is not empty when its largest or smallest is asked'); return { s: x.s, t: { ...t, optional: false } }; }
    if (['intValue', 'longValue', 'charValue'].includes(m) && isNum(t)) return { s: x.s, t: { ...t, box: false } };
    if ((m === 'toString' || m === 'ToString') && !n && t.k !== 'sb') { if (['text', 'char', 'int', 'long', 'num'].includes(t.k)) return { s: t.k === 'num' ? this.text(f.o) : ['int', 'long'].includes(t.k) ? `str(${x.s})` : x.s, t: STR }; return no('a value written as text'); }
    if (t.k === 'text') {
      const M = m[0].toLowerCase() + m.slice(1);
      switch (M) {
        case 'length': this.units(); return len(); case 'charAt': this.units(); return { s: `${s}[${this.key(a[0], x)}]`, t: this.js ? STR : CHR };
        case 'charCodeAt': this.units(); return { s: `ord(${s}[${this.key(a[0], x)}])`, t: NUM, nn: true };
        case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES };
        case 'substring': case 'slice': case 'subSequence': { this.units(); if (!this.js || M === 'substring') { if (n > 1 || (this.js ? numOf(a[0]) === null : numOf(a[0]) !== 0)) this.note('the parts of a text that are asked for are there'); } if (this.js && M === 'slice') this.ends(a); if (this.js && M === 'substring' && (a.some((y) => numOf(y) < 0) || (n > 1 && numOf(a[0]) !== null && numOf(a[1]) !== null && numOf(a[0]) > numOf(a[1])))) no('substring() of a part written backwards'); const i = this.int(a[0]); if (this.cs) return { s: n === 1 ? `${s}[${i}:]` : `${s}[${i === '0' ? '' : i}:${i === '0' ? this.int(a[1]) : `${atom(i)} + ${atom(this.int(a[1]))}`}]`, t: STR }; return { s: `${s}[${i}:${n > 1 ? this.int(a[1]) : ''}]`, t: STR }; }
        case 'indexOf': if (n !== 1) no('indexOf with a starting place'); if (this.js) { this.u16.add('js_place'); return { s: `js_place(${x.s}, ${this.give(a[0], STR)})`, t: NUM, nn: false }; } return this.find(x.s, this.give(a[0], STR)); case 'contains': case 'includes': if (n === 2 && this.js) { this.u16.add('js_rest'); return { s: `${atom(this.give(a[0], STR))} in js_rest(${x.s}, ${this.whereAt(a[1])})`, t: YES }; } if (n === 2 && this.cs) { if (!this.ordinal(a[1])) no(`${m}() with a way of comparing other than StringComparison.Ordinal`); return { s: `${atom(this.give(a[0], STR))} in ${s}`, t: YES }; } if (n !== 1) return null; return { s: `${atom(this.give(a[0], STR))} in ${s}`, t: YES };
        case 'startsWith': case 'endsWith': {
          const w = this.give(a[0], STR), py = M === 'startsWith' ? 'startswith' : 'endswith';
          if (n === 2 && this.cs) { if (!this.ordinal(a[1])) no(`${m}() with a way of comparing other than StringComparison.Ordinal`); return { s: `${s}.${py}(${w})`, t: YES }; }
          // (JavaScript: a place below 0 is the start, one past the end is the end. Java: a place outside the text is no.)
          if (n === 2 && this.js) { const h = M === 'startsWith' ? 'js_begins' : 'js_finishes'; this.u16.add(h); return { s: `${h}(${x.s}, ${w}, ${this.whereAt(a[1])})`, t: YES }; }
          if (n === 2 && this.lang === 'java' && M === 'startsWith') { this.units(); const k = numOf(a[1]), at = k === null && strip(a[1]).k === 'name' ? this.int(a[1]) : k === null ? no('startsWith() from a place that is worked out') : String(k); if (k !== null && k < 0) return { s: 'False', t: YES }; if (!/^\w+$/.test(x.s)) no('startsWith() from a place, in text that is worked out'); return { s: `${k === null ? `${at} >= 0 and ` : ''}len(${x.s}) >= ${at} and ${s}[${at}:].startswith(${w})`, t: YES }; }
          if (n !== 1) return null; return { s: `${s}.${py}(${w})`, t: YES };
        }
        case 'toLowerCase': case 'toLower': case 'toLowerInvariant': case 'toUpperCase': case 'toUpper': case 'toUpperInvariant': if (n > 1 || (n && !this.plainLetters(a[0]))) no(`${m}() by the rules of one language (Core changes letters the same way everywhere)`); return { s: `${s}.${/^toLower/.test(M) ? 'lower' : 'upper'}()`, t: STR };
        case 'trim': case 'strip': if (n) return null; this.trims(m); return { s: `${s}.strip()`, t: STR };
        case 'toCharArray': return { s: `list(${x.s})`, t: list(CHR, { arr: true }) };
        case 'repeat': if (numOf(a[0]) === null && !this.nn(a[0])) this.note(`text is repeated 0 or more times (${this.js ? 'JavaScript' : this.cs ? 'C#' : 'Java'} stops below 0; Core gives empty text)`); return { s: `${s} * ${atom(this.int(a[0]))}`, t: STR }; case 'concat': return { s: `${s} + ${atom(this.text(a[0]))}`, t: STR };
        case 'replace': case 'replaceAll': if (this.lang === 'java' && M === 'replaceAll') no('replaceAll, which reads its text as a pattern'); if (this.js && M === 'replace') no('replace, which changes only the first one in JavaScript'); if (this.js && n === 2) { const w = strip(a[1]); if (w.k === 'str' ? w.v.includes('$') : w.k !== 'tmpl' || w.parts.some((y) => typeof y === 'string' ? y.includes('$') : true)) w.k === 'str' ? no('replaceAll() with $ in the new text, which JavaScript reads as what was found') : this.note('the new text given to replaceAll holds no $ (JavaScript reads $& and $1 as what was found)'); } if (n === 3 && !(this.cs && this.ordinal(a[2]))) no(`${m}() with a way of comparing other than StringComparison.Ordinal`); if (n !== 2 && n !== 3) return null; return { s: `${s}.replace(${this.give(a[0], STR)}, ${this.give(a[1], STR)})`, t: STR };
        case 'split': { const p = strip(a[0]); if (this.js && p.k === 'str' && p.v === '') { this.units(); return { s: `list(${x.s})`, t: list(STR) }; } if (this.lang === 'java' && p.k === 'str' && ['\\s+', ' +'].includes(p.v) && n === 1) { this.note('text split at its spaces does not start with one'); return { s: p.v === ' +' ? no('split by a pattern') : `${s}.split()`, t: list(STR, { arr: true }) }; } if (n !== 1) no('split with more than a separator'); if (this.lang === 'java') { if (p.k !== 'str' || !/^[^\\[\](){}.*+?^$|]$/.test(p.v)) no('split by a pattern'); this.note('text that is split does not end with the separator (Java drops empty parts at the end)'); } return { s: `${s}.split(${this.give(a[0], STR)})`, t: list(STR, { arr: !this.js }) }; }
        case 'regionMatches': if (n === 4) { const [i, w, j, l] = [this.int(a[0]), this.give(a[1], STR), this.int(a[2]), this.int(a[3])]; this.note('both parts that are compared are there'); return { s: `${s}[${i}:${atom(i)} + ${atom(l)}] == ${atom(w)}[${j}:${atom(j)} + ${atom(l)}]`, t: YES }; } return null;
        case 'chars': return no('the codes of a text\'s letters one after another (chars)');
        case 'compareTo': case 'localeCompare': return no(`${m} outside an order`); case 'padStart': case 'padEnd': case 'padLeft': case 'padRight': return no(m);
        case 'at': return null; default: if (!this.cs) return null;
      }
      t = list(CHR); // (LINQ on a text)
    }
    if (t.k === 'sb') return this.builder(x, t, m, a, asStep, f);
    if (t.k === 'map') return this.mapCall(x, t, m, a, asStep);
    if (t.k === 'set') {
      switch (m) {
        case 'add': case 'Add': {
          if (asStep) return { steps: [`${x.s}.add(${g(0)})`] };
          // if (!seen.add(x)): was it new?
          if (this.peeking) return { s: 'True', t: YES }; let v = g(0); if (!/^\w+$/.test(v)) { const w = this.fresh('item'); this.pre.push(`${w} = ${v}`); v = w; } const nw = this.fresh('is_new'); this.pre.push(`${nw} = ${v} not in ${x.s}`, `${x.s}.add(${v})`); return { s: nw, t: YES };
        }
        case 'has': case 'contains': case 'Contains': return { s: `${atom(g(0))} in ${s}`, t: YES }; case 'size': return len(); case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES };
        case 'remove': case 'delete': case 'Remove': if (!asStep) return this.wasThere(x, g(0), 'remove'); return step(`${x.s}.discard(${g(0)})`); case 'clear': case 'Clear': return step(`${x.s}.clear()`);
        case 'addAll': case 'UnionWith': { const v = this.fresh('item'), y = e(0); return step(`for ${v} in ${y.s}:`, `    ${x.s}.add(${v})`); }
        case 'first': if (t.sorted) return { s: `min(${x.s})`, t: t.of }; return null; case 'last': if (t.sorted) return { s: `max(${x.s})`, t: t.of }; return null;
        case 'pollFirst': case 'pollLast': { if (!t.sorted || this.peeking) return t.sorted ? { s: '0', t: t.of } : null; const v = this.fresh('taken'); this.pre.push(`${v} = ${m === 'pollFirst' ? 'min' : 'max'}(${x.s})`, `${x.s}.remove(${v})`); return asStep ? { steps: [] } : { s: v, t: t.of }; }
        case 'stream': return { s: t.sorted ? `sorted(${x.s})` : x.s, t: list(t.of, { stream: true }) }; case 'values': case 'keys': return x;
        case 'toArray': case 'ToArray': case 'ToList': this.order(t); return { s: t.sorted ? `sorted(${x.s})` : `list(${x.s})`, t: list(t.of) }; case 'forEach': return null; default: if (!this.cs) return null; this.order(t); t = list(t.of); if (x.t.sorted) x = { ...x, s: `sorted(${x.s})`, t }; else if (['First', 'Last', 'ElementAt', 'Take', 'Skip', 'Append', 'Prepend', 'Concat', 'Reverse'].includes(m)) x = { ...x, s: `list(${x.s})`, t }; else x = { ...x, t }; s = atom(x.s);
      }
    }
    if (t.fixed && MUT.has(m) && !(t.fixed === 'size' && ['set', 'sort'].includes(m))) no('changes a list made with List.of or Arrays.asList, which Java stops');
    if (!LISTS.has(t.k)) { if (t.k === 'tuple' && this.js) t = list(t.items[0]); else return null; }
    if (t.k === 'deque' || t.k === 'stack' || t.k === 'queue') { const r = this.queue(x, t, m, a, asStep); if (r) return r; if (t.k === 'stack' && this.cs && !MUT.has(m)) { t = list(t.of); x = { ...x, s: `list(reversed(${x.s}))`, t }; s = atom(x.s); } if (['deque'].includes(t.k) && t.mode === 'stack') return null; }
    switch (m) {
      case 'size': return len(); case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES };
      case 'get': case 'elementAt': case 'ElementAt': return { s: `${s}[${this.key(a[0], x)}]`, t: t.of };
      case 'set': { if (!asStep) return null; const k = this.ahead(a[0], a[1], this.key(a[0], x)); return step(`${s}[${k}] = ${g(1)}`); }
      case 'add': case 'Add': if (n === 2) return step(`${x.s}.insert(${this.int(a[0])}, ${g(1)})`); return step(`${x.s}.append(${g(0)})`);
      case 'push': if (a.some((y) => y.k === 'spread')) return step(...a.map((y, i) => (y.k === 'spread' ? `${x.s}.extend(${this.e(y.e).s})` : `${x.s}.append(${g(i)})`))); if (a.length > 1) return step(`${x.s}.extend([${a.map((_, i) => g(i)).join(', ')}])`); // every value is worked out before any is added
        return step(...a.map((_, i) => `${x.s}.append(${g(i)})`));
      case 'pop': if (n) return null; this.emptyNote(x.s); return { s: `${x.s}.pop()`, t: t.of }; case 'shift': this.emptyNote(x.s); return { s: `${x.s}.popleft()`, t: t.of }; case 'unshift': if (n !== 1) return null; return step(`${x.s}.insert(0, ${g(0)})`);
      case 'insert': case 'Insert': return step(`${x.s}.insert(${this.int(a[0])}, ${g(1)})`);
      case 'remove': case 'RemoveAt': { if (n !== 1) return null; const y = e(0); if (m === 'RemoveAt' || (['int'].includes(y.t.k) && !y.t.box)) return { s: `${x.s}.pop(${y.s})`, t: t.of, ...(m === 'RemoveAt' && !asStep ? { steps: [] } : {}) }; if (!asStep) return this.wasThere(x, y.s, 'remove'); this.note('the item that is removed is in the list'); return step(`${x.s}.remove(${y.s})`); }
      case 'Remove': if (!asStep) return this.wasThere(x, g(0), 'remove'); this.note('the item that is removed is in the list'); return step(`${x.s}.remove(${g(0)})`);
      case 'removeLast': return { s: `${x.s}.pop()`, t: t.of }; case 'removeFirst': return { s: `${x.s}.popleft()`, t: t.of };
      case 'getFirst': case 'First': if (n) return null; return { s: `${s}[0]`, t: t.of }; case 'getLast': case 'Last': if (n) return null; return { s: `${s}[-1]`, t: t.of }; case 'at': { if (numOf(a[0]) === -1) return { s: `${s}[-1]`, t: t.of }; return { s: `${s}[${this.int(a[0])}]`, t: t.of }; }
      case 'contains': case 'includes': case 'Contains': if (this.byItself(t.of)) no(SAME); if (n === 2 && this.js && m === 'includes') return { s: `${atom(g(0))} in ${this.listFrom(x, a[1])}`, t: YES }; if (n !== 1) return null; return { s: `${atom(g(0))} in ${s}`, t: YES };
      case 'addAll': case 'InsertRange': if (n === 2) { const i = this.int(a[0]); return step(`${s}[${i}:${i}] = ${e(1).s}`); } if (n !== 1) return null;
      case 'AddRange': { const y = e(0); if (y.t.k === 'stack' && this.cs) return step(`${x.s}.extend(reversed(${y.s}))`); this.order(y.t); return step(`${x.s}.extend(${this.inOrder(y).s})`); } case 'clear': case 'Clear': return step(`${x.s}.clear()`);
      case 'clone': case 'Clone': if (t.grid) { const row = this.peeking ? 'row' : this.fresh('row'); return { s: `[list(${row}) for ${row} in ${x.s}]`, t }; } return { s: `list(${x.s})`, t }; case 'iterator': return no('an iterator taken by hand');
      case 'subList': this.note('a part taken with subList is there, and is not changed afterwards'); return { s: `${s}[${this.int(a[0])}:${this.int(a[1])}]`, t }; case 'GetRange': { this.note('the part that is asked for is there (C# stops if it is not)'); const i = this.int(a[0]); return { s: `${s}[${i}:${atom(i)} + ${atom(this.int(a[1]))}]`, t }; }
      case 'slice': this.ends(a); return { s: n ? `${s}[${this.int(a[0])}:${n > 1 ? this.int(a[1]) : ''}]` : `list(${x.s})`, t: { ...t, arr: false } };
      case 'concat': if (n !== 1) return null; { const y = e(0); if (y.t.k !== 'list') no('concat of one item'); return { s: `${s} + ${atom(y.s)}`, t }; }
      case 'sort': case 'Sort': { if (this.js && !n) { if (t.of?.k !== 'text') no('sort() without an order, which sorts numbers as if they were text'); this.units(); } const st = `${x.s}.sort(${this.sortArgs(n && strip(a[0]).k !== 'null' ? a[0] : null, t.of)})`; if (asStep) return { steps: [st] }; if (this.js && /^[[(]|^list\(|\bfor\b/.test(x.s)) return { s: `sorted(${x.s}${this.andOrder(a[0], t.of)})`.replace(', )', ')'), t }; return this.js && strip(f.o).k === 'call' ? { s: `sorted(${x.s}${this.andOrder(a[0], t.of)})`.replace(', )', ')'), t } : null; }
      case 'toSorted': if (!n && t.of?.k !== 'text') no('toSorted() without an order, which sorts numbers as if they were text'); if (!n) this.units(); return { s: `sorted(${x.s}${this.andOrder(a[0], t.of)})`.replace(', )', ')'), t };
      case 'reverse': case 'Reverse': if (asStep && !t.lazy) return { steps: [`${x.s}.reverse()`] }; if (this.js && ['name', 'member'].includes(strip(f.o).k)) { if (this.peeking) return { s: x.s, t }; this.pre.push(`${x.s}.reverse()`); return { s: x.s, t }; } return { s: `list(reversed(${x.s}))`, t }; case 'reversed': case 'toReversed': return { s: `list(reversed(${x.s}))`, t };
      case 'fill': { if (!this.js || n !== 1) return null; const o = strip(f.o); if (o.k === 'new' && o.args.length === 1) { const v = e(0), of = t.of?.k ? t.of : v.t; return { s: `[${this.give(a[0], of)}] * ${atom(this.int(o.args[0]))}`, t: { ...t, of } }; } if (!asStep) return null; const i = this.fresh('i'); return { steps: [`for ${i} in range(len(${x.s})):`, `    ${s}[${i}] = ${g(0)}`] }; }
      case 'join': if (!this.js) return null; { const of = t.of?.k; const sep = n ? this.give(a[0], STR) : '","'; return { s: `${atom(sep)}.join(${of === 'text' ? x.s : of === 'num' ? (this.note('numbers written as text are whole'), `str(x) for x in ${x.s}`) : no('a list joined as text whose items are not text')})`, t: STR }; }
      case 'indexOf': case 'IndexOf': if (n !== 1) return null; return no('the place of an item, or -1 when it is not there'); case 'stream': case 'AsEnumerable': return { s: x.s, t: { ...t, stream: true, arr: false } };
      case 'toArray': case 'ToArray': case 'ToList': case 'toList': case 'boxed': case 'sequential': case 'values': case 'asLongStream': if (['boxed', 'sequential', 'values'].includes(m)) return { ...x, t }; if (n && m === 'toArray' && (this.lang !== 'java' || n > 1 || !this.kindOnly(a[0]))) return null; return { s: / for |^sorted\(/.test(x.s) && /^[[s]/.test(x.s) ? x.s : `list(${x.s})`, t: list(t.of, { arr: /rray$/.test(m) }) };
      case 'map': case 'mapToInt': case 'mapToObj': case 'mapToLong': case 'Select': { const r = this.over1(f.o, a[0], (b) => this.e(b), x); return { s: r.s === r.v && !/enumerate/.test(r.loop) ? (t.stream || t.lazy ? x.s : `list(${x.s})`) : `[${r.s} ${r.loop}]`, t: list(/^mapTo(?:Int|Long)$/.test(m) && r.t?.box ? { ...r.t, box: false } : r.t, { stream: t.stream }) }; } // (mapToInt gives plain numbers: an empty place in an int[] is 0, not null)
      case 'filter': case 'Where': { const r = this.over1(f.o, a[0], (b) => ({ s: this.cond(b), t: YES }), x); if (!r.v) no('a filter that takes each item apart'); if (m === 'Where' && this.fn?.ret && this.fn.m?.ret?.name === 'IEnumerable') this.note('the query is worked out once, when it is written (C# works it out again each time it is gone through)'); return { s: `[${r.v} ${r.loop} if ${r.s}]`, t: list(t.of, { stream: t.stream }) }; }
      case 'some': case 'anyMatch': case 'Any': case 'every': case 'allMatch': case 'All': case 'noneMatch': { if (!n) return { s: `len(${x.s}) > 0`, t: YES }; const r = this.over1(f.o, a[0], (b) => ({ s: this.cond(b), t: YES }), x); const w = /^(some|any|Any)/.test(m) ? 'any' : /^none/.test(m) ? 'not any' : 'all'; return { s: `${w}(${r.s} ${r.loop})`, t: YES }; }
      case 'sum': case 'Sum': { if (n) { const r = this.over1(f.o, a[0], (b) => this.e(b), x); return { s: `sum(${r.s} ${r.loop})`, t: r.t.k === 'char' ? INT : r.t }; } this.over = true; return { s: `sum(${x.s})`, t: t.of?.k ? t.of : N }; }
      case 'count': if (!n && t.stream) return { s: `len(${x.s})`, t: LONG, nn: true }; return null; case 'Count': { if (!n) return len(); const r = this.over1(f.o, a[0], (b) => ({ s: this.cond(b) }), x); return { s: r.v ? `len([${r.v} ${r.loop} if ${r.s}])` : `sum(1 ${r.loop} if ${r.s})`, t: INT, nn: true }; }
      case 'Max': case 'Min': case 'max': case 'min': { const w = m.toLowerCase(); if (n && /^[MS]/.test(m)) { const r = this.over1(f.o, a[0], (b) => this.e(b), x); return { s: `${w}(${r.s} ${r.loop})`, t: r.t }; } if (n || (!this.cs && !t.stream)) return null; return { s: `${w}(${x.s})`, t: { ...t.of, optional: !this.cs } }; }
      case 'reduce': { const l = strip(a[0]); if (this.js && n === 2 && l.k === 'lambda' && l.params.length === 2 && l.body.k === 'bin' && l.body.op === '+' && named(l.body.l, l.params[0].name) && numOf(a[1]) === 0 && !some(l.body.r, (y) => y.k === 'name' && y.v === l.params[0].name)) { const r = this.over1(f.o, { k: 'lambda', params: [l.params[1]], body: l.body.r }, (b) => this.e(b), x); return { s: r.s === r.v ? `sum(${x.s})` : `sum(${r.s} ${r.loop})`, t: NUM }; } 
        if (!this.js || n !== 2 || l.k !== 'lambda' || l.params.length < 2 || l.params.length > 3 || l.body.k === 'block' || l.params.some((p) => p.parts)) return no('a list worked down to one value this way (reduce)');
        const first = this.e(a[1]); if (this.peeking) return { s: first.s, t: first.t };
        return this.scoped(() => { const acc = this.declare(l.params[0].name, first.t), it = this.declare(l.params[1].name, t.of), i = l.params[2] ? this.declare(l.params[2].name, NUM) : null, was = this.pre; this.pre = []; const b = this.e(l.body, first.t), inner = this.pre; this.pre = was; this.pre.push(`${acc.py} = ${first.s}`, i ? `for ${i.py}, ${it.py} in enumerate(${x.s}):` : `for ${it.py} in ${x.s}:`, ...inner.map((y) => `    ${y}`), `    ${acc.py} = ${b.s}`); return { s: acc.py, t: first.t }; }); }
      case 'sorted': return { s: `sorted(${x.s}${this.andOrder(a[0], t.of)})`, t }; case 'OrderBy': case 'OrderByDescending': case 'Order': { if (!n) { if (t.of?.k === 'rec') no('a list of objects in an order of their own'); return { s: `sorted(${x.s})`, t }; } const l = strip(a[0]); const ps = [{ e: this.lamBody(l, t.of), desc: m === 'OrderByDescending' }]; const v = this.fresh('item'), ks = this.orderText(ps, t.of, v); return { s: `sorted(${x.s}${ks[0].s === v ? '' : `, key=lambda ${v}: ${ks[0].s}`}${ps[0].desc ? ', reverse=True' : ''})`, t }; }
      case 'Take': case 'limit': return { s: `${s}[:${this.int(a[0])}]`, t }; case 'Skip': case 'skip': return { s: `${s}[${this.int(a[0])}:]`, t };
      case 'forEach': case 'ForEach': { if (!asStep) return null; const l = strip(a[0]); if (l.k !== 'lambda' || l.params.length < 1 || l.params.length > 2 || l.params.some((p) => p.parts)) return null; if (some(l.body, (y) => y.k === 'return')) no('a forEach that gives up early'); if (some(l.body, (y) => y.k === 'call' && y.f.k === 'member' && same(strip(y.f.o), strip(f.o)) && MUT.has(y.f.name) && y.f.name !== 'set')) no('a forEach that changes the list it goes through'); this.flushPre(); this.scoped(() => { const i = l.params[1] ? this.declare(l.params[1].name, N) : null, v = this.declare(l.params[0].name, t.of); if (i) i.nn = true; this.emit(i ? `for ${i.py}, ${v.py} in enumerate(${x.s}):` : `for ${v.py} in ${x.s}:`); this.depth++; const at = this.out.length; const keep = [this.canPost, this.now]; for (const y of l.body.k === 'block' ? l.body.body : [{ k: 'expr', e: l.body, line: this.line }]) this.step(y); if (this.out.length === at) this.emit('pass'); [this.canPost, this.now] = keep; this.depth--; }); return { steps: [] }; }
      case 'collect': { const c = strip(a[0]); if (c?.k === 'call' && strip(c.f).k === 'member' && named(strip(c.f).o, 'Collectors')) { const w = strip(c.f).name; if (w === 'toList') return { s: `list(${x.s})`, t: list(t.of) }; if (w === 'toSet') return { s: `set(${x.s})`, t: T('set', { of: t.of, hash: true }) }; if (w === 'joining' && ['text', 'char'].includes(t.of?.k)) return { s: `${c.args.length ? atom(this.give(c.args[0], STR)) : '""'}.join(${x.s})`, t: STR }; } return null; }
      case 'splice': { const at = strip(a[0]); if (n === 2 && numOf(a[1]) === 1 && asStep && at.k === 'call' && at.f.k === 'member' && at.f.name === 'indexOf' && same(strip(at.f.o), strip(f.o))) { this.note('what is taken out of the list is in it'); return { steps: [`${x.s}.remove(${this.give(at.args[0], t.of)})`] }; } if (n === 2 && numOf(a[1]) === 1 && asStep) this.note('positions are inside the list (JavaScript gives undefined outside it; Core stops)');
        if (n === 2 && numOf(a[1]) === 1 && asStep) return { steps: [`${x.s}.pop(${this.int(a[0])})`] }; if (n === 3 && numOf(a[1]) === 0 && asStep) return { steps: [`${x.s}.insert(${this.int(a[0])}, ${g(2)})`] }; return no('splice of this kind'); }
      case 'entries': case 'keys': return null; case 'flat': case 'flatMap': return no(m);
      case 'ThenBy': case 'ThenByDescending': {
        const ps = []; let o = { k: 'call', f, args: a };
        while (o.k === 'call' && strip(o.f).k === 'member' && /^(ThenBy|OrderBy)(Descending)?$/.test(strip(o.f).name)) { const g0 = strip(o.f); ps.unshift({ e: this.lamBody(o.args[0], t.of), desc: /Descending$/.test(g0.name) }); const root = /^OrderBy/.test(g0.name); o = strip(g0.o); if (root) break; }
        const y = this.e(o), v = this.fresh('item'), ks = this.orderText(ps, y.t.of, v), down = ks.every((k) => k.desc);
        const key = ks.map((k) => (k.desc && !down ? (isNum(k.t) && k.t.k !== 'char' ? `-${atom(k.s)}` : no('an order that goes up by one thing and down by text')) : k.s));
        return { s: `sorted(${y.s}, key=lambda ${v}: (${key.join(', ')})${down ? ', reverse=True' : ''})`, t };
      }
      case 'SelectMany': case 'flatMap': { const r = this.over1(f.o, a[0], (b) => this.e(b), x); if (!LISTS.has(r.t.k) && r.t.k !== 'set') return no(m); const v = this.fresh('item'); return { s: `[${v} ${r.loop} for ${v} in ${r.s}]`, t: list(r.t.of) }; }
      case 'Concat': { const y = e(0); return { s: `${s} + ${atom(y.s)}`, t }; }
      case 'Append': return this.cs && !asStep ? { s: `${s} + [${g(0)}]`, t } : null; case 'Prepend': return { s: `[${g(0)}] + ${s}`, t };
      case 'GetLength': { const d = numOf(a[0]); if (d === 0) return len(); if (d === 1) { this.note('the grid has at least one row'); return { s: `len(${s}[0])`, t: N, nn: true }; } return null; }
      case 'AddLast': return step(`${x.s}.append(${g(0)})`); case 'AddFirst': return step(`${x.s}.insert(0, ${g(0)})`); case 'RemoveLast': return step(`${x.s}.pop()`); case 'RemoveFirst': return step(`${x.s}.popleft()`);
      case 'Distinct': case 'distinct': return no(m); case 'CopyTo': return no(m);
      default: return null;
    }
  }
  wasThere(x, v, how) { if (this.peeking) return { s: 'True', t: YES }; if (!/^\w+$/.test(v)) { const w = this.fresh('item'); this.pre.push(`${w} = ${v}`); v = w; } const was = this.fresh('was_there'); this.pre.push(`${was} = ${v} in ${x.s}`, `if ${was}:`, `    ${x.s}.${how}(${v})`); return { s: was, t: YES }; }
  emptyNote(s) { if (!this.js) return; void s; this.note('a list is not empty when an item is taken from it (JavaScript gives undefined; Core stops)'); }
  /** if (q.TryDequeue(out var x)): is there one, and then it is taken and given its name. */
  tryTake(x, t, outs, take, by = null) {
    if (this.peeking) return { s: 'True', t: YES };
    const there = this.fresh('found'), name = (o, of) => (o.k !== 'out' || o.ref ? no('a place to put what is taken') : o.name === '_' ? { py: this.fresh('unused') } : !o.type && this.look(o.name) ? this.look(o.name) : this.declare(o.name, of));
    const vs = outs.map((o, i) => name(o, i ? t.by ?? ANY : t.of));
    this.pre.push(`${there} = len(${x.s}) > 0`, `if ${there}:`, ...(by ? by(vs) : [`    ${vs[0].py} = ${take}`]));
    return { s: there, t: YES };
  }
  queue(x, t, m, a, asStep) {
    const s = atom(x.s), one = (y) => ({ s: y, t: t.of }), step = (y) => (asStep ? { steps: [y] } : null), g = () => this.give(a[0], t.of), end = t.k === 'stack' || t.mode === 'stack';
    const full = () => { if (['poll', 'peek', 'pollFirst', 'pollLast', 'peekFirst', 'peekLast'].includes(m) && t.k === 'deque') this.note('a queue is not empty when an item is taken from it or looked at (Java gives null; Core stops)'); };
    switch (m) {
      case 'push': case 'Push': return end ? step(`${x.s}.append(${g()})`) : step(`${x.s}.appendleft(${g()})`);
      case 'pop': case 'Pop': return one(end ? `${x.s}.pop()` : `${x.s}.popleft()`);
      case 'peek': case 'Peek': if (!end) full(); return one(end ? `${s}[-1]` : `${s}[0]`);
      case 'empty': case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES }; case 'size': return { s: `len(${x.s})`, t: INT, nn: true };
      case 'clear': case 'Clear': return step(`${x.s}.clear()`); case 'contains': case 'Contains': return { s: `${atom(g())} in ${s}`, t: YES };
      case 'add': case 'addLast': case 'offer': case 'offerLast': case 'Enqueue': if (a.length !== 1) return null; return step(`${x.s}.append(${g()})`);
      case 'addFirst': case 'offerFirst': return step(`${x.s}.appendleft(${g()})`);
      case 'poll': case 'pollFirst': case 'removeFirst': case 'remove': case 'Dequeue': if (a.length) return null; full(); return one(`${x.s}.popleft()`);
      case 'pollLast': case 'removeLast': full(); return one(`${x.s}.pop()`);
      case 'peekFirst': case 'getFirst': case 'element': full(); return one(`${s}[0]`); case 'peekLast': case 'getLast': full(); return one(`${s}[-1]`);
      case 'TryDequeue': case 'TryPeek': case 'TryPop': return this.tryTake(x, t, a, m === 'TryPeek' ? (end ? `${s}[-1]` : `${s}[0]`) : end ? `${x.s}.pop()` : `${x.s}.popleft()`);
      default: return null;
    }
  }
  valuesOf(x) { if (!x.t.sorted) return `list(${x.s}.values())`; const k = this.peeking ? 'key' : this.fresh('key'); return `[${atom(x.s)}[${k}] for ${k} in sorted(${x.s})]`; }
  /** Is this compared by which one it is, not by what is in it? */
  byItself(t) { return this.lang === 'java' ? t?.k === 'list' && !!t.arr : LISTS.has(t?.k) || t?.k === 'map' || t?.k === 'set' || (this.js && t?.k === 'tuple'); }
  inOrder(x) { return x.t.sorted ? { ...x, s: `sorted(${x.s})`, t: { ...x.t, sorted: false } } : x; }
  mapCall(x, t, m, a, asStep) {
    const s = atom(x.s), k = () => this.give(a[0], t.key), step = (...ys) => (asStep ? { steps: ys } : null), n = a.length;
    const pureKey = () => { let y = k(); if (this.calls(a[0]) && !/^\w+$/.test(y)) { const w = this.fresh('key'); this.pre.push(`${w} = ${y}`); y = w; } return y; };
    switch (m) {
      case 'put': case 'set': case 'Add': if (m === 'Add') this.note('a key given to Add is not in the map yet (C# stops if it is)'); if (!asStep) return null; { const y = this.ahead(a[0], a[1], k()); return step(`${s}[${y}] = ${this.give(a[1], t.of)}`); }
      case 'get': if (this.js && !this.surely) return { s: `${s}.get(${k()})`, t: { ...t.of, opt: true } }; if (this.lang === 'java' && !this.surely) this.note('what is asked for with get() is in the map (Java gives null; Core stops)'); return { s: `${s}[${k()}]`, t: { ...t.of, opt: false } };
      case 'containsKey': case 'has': case 'ContainsKey': return { s: `${atom(k())} in ${s}`, t: YES };
      case 'getOrDefault': case 'GetValueOrDefault': return { s: `${s}.get(${k()}, ${n > 1 ? this.give(a[1], t.of) : this.zero(t.of)})`, t: { ...t.of, opt: false } };
      case 'size': return { s: `len(${x.s})`, t: INT, nn: true }; case 'isEmpty': return { s: `len(${x.s}) == 0`, t: YES }; case 'clear': case 'Clear': return step(`${x.s}.clear()`);
      case 'remove': case 'delete': case 'Remove': if (!asStep) { if (this.js || this.cs) return null; return { s: `${x.s}.pop(${k()})`, t: t.of }; } { const y = pureKey(); return { steps: [`if ${y} in ${x.s}:`, `    del ${s}[${y}]`] }; }
      case 'merge': { const f = strip(a[2]); const sum = (f.k === 'ref' && ['Integer', 'Long'].includes(strip(f.o).v) && f.name === 'sum') || (f.k === 'lambda' && f.body.k === 'bin' && f.body.op === '+'); const big = f.k === 'ref' && ['max', 'min'].includes(f.name) ? f.name : null; if (!sum && !big) no('merge with this rule'); const y = pureKey(), v = this.give(a[1], t.of); if (!asStep) { if (!sum || !isNum(t.of)) no('merge with this rule'); if (!this.peeking) this.pre.push(`${s}[${y}] = ${s}.get(${y}, 0) + ${atom(v)}`); return { s: `${s}[${y}]`, t: { ...t.of, opt: false } }; } if (sum) { if (!isNum(t.of)) no('merge with this rule'); return { steps: [`${s}[${y}] = ${s}.get(${y}, 0) + ${atom(v)}`] }; } return { steps: [`${s}[${y}] = ${big}(${s}.get(${y}, ${v}), ${v})`] }; }
      case 'computeIfAbsent': { const l = strip(a[1]); if (l.k === 'ref' && l.name === 'new') { const y = pureKey(); const v = this.e({ k: 'new', type: { name: strip(l.o).v, args: [] }, args: [], init: null }, t.of).s; return { s: `${s}.setdefault(${y}, ${v})`, t: t.of }; } if (l.k !== 'lambda' || some(l.body, (y) => y.k === 'name' && y.v === l.params[0].name)) no('computeIfAbsent with a value worked out from the key'); const b = strip(l.body); if (b.k !== 'new' && b.k !== 'num') no('computeIfAbsent with this value'); return { s: `${s}.setdefault(${k()}, ${this.e(b, t.of).s})`, t: t.of }; }
      case 'putIfAbsent': case 'TryAdd': { if (!asStep) return null; const y = pureKey(); return { steps: [`if ${y} not in ${x.s}:`, `    ${s}[${y}] = ${this.give(a[1], t.of)}`] }; }
      case 'TryGetValue': { if (this.peeking) return { s: 'True', t: YES }; const o = strip(a[1]); if (o.k !== 'out') return null; const y = pureKey(); const there = this.fresh('found'); const v = o.type || !this.look(o.name) ? (() => { const keep = this.scopes.pop(); const d = this.declare(o.name, t.of); this.scopes.push(keep); return d; })() : this.look(o.name); this.pre.push(`${there} = ${y} in ${x.s}`, `${v.py} = ${s}.get(${y}, ${isRef(t.of) ? 'None' : this.zero(t.of)})`); return { s: there, t: YES }; }
      case 'keySet': case 'keys': this.order(t); return { s: x.s, t: T('set', { of: t.key, sorted: t.sorted }) }; case 'values': this.order(t); return { s: this.valuesOf(x), t: list(t.of) };
      case 'entrySet': case 'entries': this.order(t); return { s: `${t.sorted ? 'sorted' : 'list'}(${x.s}.items())`, t: list(T('tuple', { items: [t.key, t.of], names: ['Key', 'Value'] })) };
      case 'putAll': return step(`${x.s}.update(${this.e(a[0]).s})`); case 'firstKey': if (t.sorted) return { s: `min(${x.s})`, t: t.key }; return null; case 'lastKey': if (t.sorted) return { s: `max(${x.s})`, t: t.key }; return null;
      case 'ContainsValue': case 'containsValue': return { s: `${atom(this.give(a[0], t.of))} in ${x.s}.values()`, t: YES };
      default: return null;
    }
  }
  /** A StringBuilder is a text that is set again, or (when it is handed to other functions) a list of letters. */
  builder(x, t, m, a, asStep, f) {
    const p = this.peeking ? x.s : null; const M = m[0].toLowerCase() + m.slice(1);
    if (M === 'toString') return { s: this.sbText(x), t: STR }; if (M === 'length') return { s: `len(${x.s})`, t: INT, nn: true }; if (M === 'charAt') return { s: `${atom(x.s)}[${this.int(a[0])}]`, t: CHR }; if (M === 'isEmpty') return { s: `len(${x.s}) == 0`, t: YES };
    if (p) return { s: p, t };
    if (t.items) {
      if (M === 'append' && a.length === 1) { if (!asStep) no('append used as a value'); if (this.typeOf(a[0]).k !== 'char') { if (this.typeOf(a[0]).k !== 'text') no('a text built in pieces that is handed to other functions'); return { steps: [`${x.s}.extend(${this.text(a[0])})`] }; } return { steps: [`${x.s}.append(${this.e(a[0]).s})`] }; }
      if (M === 'setLength' && asStep) { const c = this.int(a[0]); return { steps: [`while len(${x.s}) > ${c}:`, `    ${x.s}.pop()`] }; } if (M === 'deleteCharAt' && asStep) return { steps: [`${x.s}.pop(${this.int(a[0])})`] };
      return no(`${m}() of a text built in pieces that is handed to other functions`);
    }
    // sb.append(a).append(b): the first is already written (as a step before this one).
    const steps = [], at = x.s;
    const put = (y) => ({ steps: [...steps, y], at, s: at, t });
    if (!/^(?:self\.)?\w+$/.test(at)) { if (M === 'reverse') return { s: `${atom(x.s)}[::-1]`, t }; if (M === 'append' && a.length === 1 && !steps.length) return { s: `${atom(x.s)} + ${atom(this.text(a[0]))}`, t }; no('a text built in pieces without a name'); }
    let r;
    if (M === 'append' && a.length === 1) r = put(`${at} += ${this.text(a[0])}`); else if (M === 'appendLine') no(m); else if (M === 'reverse') r = put(`${at} = ${at}[::-1]`); else if (M === 'insert' && numOf(a[0]) === 0) r = put(`${at} = ${atom(this.text(a[1]))} + ${at}`); else if (M === 'setLength') r = put(numOf(a[0]) === 0 ? `${at} = ""` : `${at} = ${at}[:${this.int(a[0])}]`); else if (M === 'deleteCharAt') { const i = this.int(a[0]); r = put(i === `len(${at}) - 1` ? `${at} = ${at}[:-1]` : `${at} = ${at}[:${i}] + ${at}[${atom(i)} + 1:]`); } else if (M === 'clear') r = put(`${at} = ""`); else return null;
    if (asStep) return r;
    // Used as a value: sb.reverse().toString()
    this.pre.push(...r.steps); return { s: at, t };
  }
}

/** !a.equals(b) and a.equals(b), as a != b and a == b. */
function unlike(t) {
  const not = t?.k === 'un' && t.op === '!', c = not ? strip(t.e) : t;
  if (c?.k === 'call' && c.f.k === 'member' && ['equals', 'Equals'].includes(c.f.name) && c.args.length === 1) return { k: 'bin', op: not ? '!=' : '==', l: c.f.o, r: c.args[0], line: c.line };
  return t;
}
/** Do these steps always leave (return, throw, break, continue) at the end? */
function endsAway(s) { if (!s) return false; if (['return', 'throw', 'break', 'continue'].includes(s.k)) return true; if (s.k === 'block') return endsAway(s.body.at(-1)); if (s.k === 'if') return !!s.else && endsAway(s.then) && endsAway(s.else); return false; }
/** Is there a break here that belongs to the switch around it (not to a loop inside)? */
function breaks(n) { if (!n || typeof n !== 'object') return false; if (Array.isArray(n)) return n.some(breaks); if (n.k === 'break') return true; if (['for', 'while', 'do', 'each', 'switch', 'lambda', 'localFunc'].includes(n.k)) return false; return Object.values(n).some((v) => v && typeof v === 'object' && breaks(v)); }
