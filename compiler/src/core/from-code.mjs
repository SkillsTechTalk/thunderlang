// Any language → Thunder Core: the reader's meaning tree printed as Core, for languages other than Python.
// Browser-safe (no Node APIs).
//
// The reader (read.mjs) gives the same meaning tree for Java, JavaScript, TypeScript, C# and Go as for Python, so the
// printer is shared (FunctionPrinter in from-python.mjs). What differs is meaning, and that is what each language's
// profile below says:
//   - `/` on two whole numbers drops the remainder in Java, C# and Go; in Core, division is exact.
//   - `%` takes the sign of the left value in Java, C#, Go and JavaScript; Core's `mod` takes the sign of the divisor.
//   - `+` with text joins text in Java, C#, Go and JavaScript; Core's `+` stops when the kinds are mixed.
//   - `==` on objects in Java (and on non-text objects in C#) compares identity, not value.
//   - whole numbers have a fixed size (Java int wraps past 2147483647); Core's have no limit.
//   - positions start at 0; Core's start at 1.
//
// Never a guess, as for Python. A step Core cannot say with the same meaning becomes
//     # Not translated (line 7): why
//     Stop with "f was not translated from Java (line 7)"
// and the function is not exact. Where the meaning is the same only for some inputs, Thunder writes a CHECK in front
// of the line, so a run with any other input stops with a message instead of giving a different answer:
//     When amount is less than 0:
//       Stop with "Line 9 (Java): divides whole numbers, and Core only says that for numbers that are not negative: amount is negative"
// What cannot be checked (a fixed-size whole number staying in range) is written as `# assumes …` and listed.

import { neededFrom, ownPart } from './earlier.mjs';
import { movedMarks, withComments } from './comments.mjs';
import { assumesLine, withConditions } from './assume-words.mjs';
import { readCode } from '../read.mjs';
import { parseExpr } from '../meaning.mjs';
import { FunctionPrinter, NotTranslated, nt, paren, lit, isName, calleePath, finishCore, coreText, coreName, methodName, pythonToCore, wholeFile } from './from-python.mjs';
import { noteEntry, forgetEntries } from './core-printer.mjs';
import { cToPython } from './c-python.mjs';
import { rattleParts, contractsByLine, contractText, clauseCondition } from '../rattle.mjs';
import { compileCore } from './index.mjs';

/** The languages Thunder prints as Core, by the reader's language id. */
export const CORE_LANGUAGES = ['python', 'java', 'javascript', 'typescript', 'csharp', 'go', 'rust', 'rattle', 'ruby', 'swift'];
const LABEL = { rattle: 'Rattle', swift: 'Swift', ruby: 'Ruby', rust: 'Rust', java: 'Java', javascript: 'JavaScript', typescript: 'TypeScript', csharp: 'C#', go: 'Go', python: 'Python' };
const EXT = { py: 'python', java: 'java', js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', mts: 'typescript', cts: 'typescript', cs: 'csharp', go: 'go', rs: 'rust', rt: 'rattle', rb: 'ruby', swift: 'swift' };

/** The language of a file name, by its extension, when Thunder prints it as Core; otherwise null. */
export function coreLanguageForFile(file) {
  const m = /\.([A-Za-z]+)$/.exec(String(file));
  return m ? EXT[m[1].toLowerCase()] ?? null : null;
}

// ── kinds ──
// A value's kind, as far as the source says: 'int' (a fixed-size whole number), 'float' (a binary float, and every
// JavaScript number), 'decimal' (C# decimal), 'text', 'bool', 'list', 'map', 'object', or null (not known).
const INT_TYPES = { java: /^(int|long|short|byte|Integer|Long|Short|Byte)$/, csharp: /^(int|long|short|byte|sbyte|uint|ulong|ushort|Int32|Int64)$/, go: /^(int|int8|int16|int32|int64|uint|uint8|uint16|uint32|uint64|byte|rune)$/, rust: /^(i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize)$/, swift: /^(Int|Int8|Int16|Int32|Int64|UInt|UInt8|UInt16|UInt32|UInt64)$/ };
const INT_RANGE = { i32: '-2147483648 to 2147483647', i64: '-9223372036854775808 to 9223372036854775807', usize: '0 to 18446744073709551615', u32: '0 to 4294967295', u64: '0 to 18446744073709551615', int: '-2147483648 to 2147483647', Integer: '-2147483648 to 2147483647', long: '-9223372036854775808 to 9223372036854775807', Long: '-9223372036854775808 to 9223372036854775807', int64: '-9223372036854775808 to 9223372036854775807', int32: '-2147483648 to 2147483647' };
function kindOfType(lang, raw) {
  if (raw == null) return null;
  const t = String(raw).trim().replace(/^final\s+/, '').replace(/\?$/, '');
  if (!t) return null;
  if (lang === 'typescript') {
    if (t === 'number') return 'float';
    if (t === 'string') return 'text';
    if (t === 'boolean') return 'bool';
    if (/\[\]$|^(Array|ReadonlyArray)</.test(t)) return 'list';
    return null;
  }
  if (lang === 'rust') {
    const r = t.replace(/^&(?:'\w+\s+)?(?:mut\s+)?/, '');
    if (r !== t) return kindOfType(lang, r);
    if (/^(str|String)$/.test(r)) return 'text';
    if (/^\[.+\]$|^Vec</.test(r)) return 'list';
    if (/^(f32|f64)$/.test(r)) return 'float';
    if (r === 'bool') return 'bool';
    if (r === '()') return null;
  }
  if (lang === 'swift') {
    if (/^\[[^:\]]+\]$/.test(t)) return 'list';
    if (/^\[.+:.+\]$/.test(t)) return 'map';
    if (t === 'String') return 'text';
    if (t === 'Bool') return 'bool';
    if (/^(Double|Float)$/.test(t)) return 'float';
    if (t === 'Decimal') return 'object';
  }
  if (INT_TYPES[lang]?.test(t)) return 'int';
  if (/^(double|float|Double|Float|float64|float32)$/.test(t)) return 'float';
  if (lang === 'csharp' && /^(decimal|Decimal)$/.test(t)) return 'decimal';
  if (/^(String|string)$/.test(t)) return 'text';
  if (/^(boolean|bool|Boolean)$/.test(t)) return 'bool';
  if (/\[\]$|^\[\]|^(List|ArrayList|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection)</.test(t)) return 'list';
  if (/^(Map|HashMap|Dictionary|IDictionary)<|^map\[/.test(t)) return 'map';
  return 'object';
}
/** The element kind of a list type: int[] → 'int', List<String> → 'text', []float64 → 'float'. */
function elemOfType(lang, raw) {
  let t = String(raw ?? '').trim();
  if (lang === 'swift') { const m = /^\[([^:\]]+)\]$/.exec(t); return m ? kindOfType(lang, m[1]) : null; }
  if (lang === 'rust') { t = t.replace(/^&(?:'\w+\s+)?(?:mut\s+)?/, ''); const m = /^\[([^;\]]+)\]$|^Vec<(.+)>$/.exec(t); return m ? kindOfType(lang, m[1] ?? m[2]) : null; }
  const m = /^(.+)\[\]$/.exec(t) || /^\[\](.+)$/.exec(t) || /^(?:List|ArrayList|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection|Array|ReadonlyArray)<(.+)>$/.exec(t);
  return m ? kindOfType(lang, m[1]) : null;
}

/** The text between a function's parentheses (its inputs), read from its first line on, and what follows it. */
function signatureAt(src, line, name) {
  let text = src.slice(line - 1, line + 30).join('\n');
  const at = name ? text.search(new RegExp(`\\b${name.replace(/[$]/g, '\\$')}\\s*(?:<[^>]*>)?\\s*(?:=\\s*(?:async\\s*)?)?\\(`)) : -1;
  let before = '';
  if (at > 0) { before = text.slice(0, at); text = text.slice(at); }
  before = before.split('\n').at(-1);
  const open = text.indexOf('(');
  // C#: a property written with => (public static string Name => "x";) has no inputs.
  const prop = name ? new RegExp(`^(.*?\\b${name.replace(/[$]/g, '\\$')})\\s*=>`).exec(src[line - 1] ?? '') : null;
  if (prop && !/\(/.test(prop[1])) return { head: prop[1], inputs: '', after: (src[line - 1] ?? '').slice(prop[0].length - 2), property: true };
  // Ruby: def name (no inputs) or def name a, b (no parentheses).
  const rb = /^\s*def\s+[\w.]+[?!=]?\s*(?!\()(.*)$/.exec(before + text.split('\n')[0]);
  if (rb && (open < 0 || text.indexOf('(') > text.indexOf('\n'))) return { head: before + text.split('\n')[0], inputs: rb[1].trim(), after: '' };
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ('([{<'.includes(text[i]) && !(text[i] === '<' && text[i + 1] === '=')) depth++;
    else if (')]}>'.includes(text[i]) && !(text[i] === '>' && text[i - 1] === '=')) depth--;
    if (depth === 0) return { head: before + text.slice(0, open), inputs: text.slice(open + 1, i), after: text.slice(i + 1, i + 200) };
  }
  return null;
}
function splitTop(s) {
  const parts = []; let cur = '', depth = 0;
  for (const ch of s) { if ('([{<'.includes(ch)) depth++; if (')]}>'.includes(ch)) depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** The class name of a list's items, from its written type: List<Order>, Order[], IEnumerable<Order> → Order. */
function elemTypeName(lang, raw) {
  const t = String(raw ?? '').trim();
  const m = /^(?:List|ArrayList|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection)<\s*([A-Za-z_]\w*)\s*>$/.exec(t) || /^([A-Za-z_]\w*)\[\]$/.exec(t);
  return m ? m[1] : null;
}
/** The list functions Thunder reads, by language: what each one is in Core. */
const PLAIN_KINDS = ['int', 'float', 'decimal', 'text', 'bool', 'list', 'map'];
const JS_LIST_OPS = { filter: 'where', map: 'from', some: 'any', every: 'all', find: 'find', reduce: 'sum' };
const LIST_OPS = {
  javascript: JS_LIST_OPS, typescript: JS_LIST_OPS,
  csharp: { Where: 'where', Select: 'from', Any: 'any', All: 'all', Count: 'count', First: 'first', ToList: 'copy', ToArray: 'copy', Sum: 'sum', Max: 'max', Min: 'min' },
  java: { stream: 'stream', filter: 'where', map: 'from', mapToInt: 'from', mapToLong: 'from', mapToDouble: 'from', anyMatch: 'any', allMatch: 'all', noneMatch: 'none', count: 'count', sum: 'sum', toList: 'copy', collect: 'collect' },
};

// ── each language's profile ──
// ── methods: a class or struct's fields as a record, its methods as functions that receive it ──

const indentOf = (l) => /^\s*/.exec(l)[0].replace(/\t/g, '    ').length;
const FIELD_MODS = /\b(public|private|protected|internal|static|final|readonly|const|volatile|transient)\s+/g;

/** A kind Core can write for a record field: whole number, number, text, yes/no, list of …; null if none. */
function recordKind(lang, t) {
  const w = { int: 'whole number', float: 'number', decimal: 'number', text: 'text', bool: 'yes/no' };
  const k = kindOfType(lang, t);
  if (k === 'list') { const e = w[elemOfType(lang, t)]; return e ? `list of ${e}` : null; }
  return w[k] ?? null;
}

/** The fields of a struct or class body (lines start..end of the source), name → written type. */
function fieldsIn(lang, src, start, end, ind) {
  const fields = new Map(), statics = new Set();
  for (let i = start; i < end; i++) {
    const l = src[i] ?? '';
    if (!l.trim() || indentOf(l) !== ind) continue;
    if (lang === 'go') { const m = /^\s*([A-Za-z_]\w*)\s+([^\s`/]+)/.exec(l); if (m) fields.set(m[1], m[2]); continue; }
    if (lang === 'rust') { const m = /^\s*(?:pub(?:\([^)]*\))?\s+)?([a-z_]\w*)\s*:\s*([^,]+?),?\s*(?:\/\/.*)?$/.exec(l); if (m) fields.set(m[1], m[2].trim()); continue; }
    if (lang === 'java' || lang === 'csharp') {
      if (/\(/.test(l) && !/\{\s*get/.test(l)) continue;
      // A property worked out when read (=> …, or get { … }) or one a subclass may replace is not a stored field.
      if (/=>/.test(l) || /\b(virtual|abstract|override)\b/.test(l)) continue;
      if (/\{\s*(?:(?:private|protected|internal)\s+)?get\b/.test(l) && !/\{\s*(?:(?:private|protected|internal)\s+)?get\s*;\s*(?:(?:private|protected|internal)\s+)?(?:(?:set|init)\s*;\s*)?\}/.test(l)) continue;
      const m = /^\s*((?:(?:public|private|protected|internal|static|final|readonly|const|volatile|transient)\s+)*)([\w<>[\],.? ]+?)\s+([A-Za-z_]\w*)\s*(?:=[^;]*;|;|\{\s*get)/.exec(l);
      if (!m || /^(return|throw|new|class|struct|enum|interface)$/.test(m[2].trim())) continue;
      if (/\bstatic\b|\bconst\b/.test(m[1])) { statics.add(m[3]); continue; }
      fields.set(m[3], m[2].replace(FIELD_MODS, '').trim());
    }
  }
  return { fields, statics };
}

/**
 * Which functions are methods, and of what. Java, C#, JavaScript: inside a class (not a struct, record, interface,
 * or enum). Go: a receiver (func (a *Account) …). Rust: inside impl Account { } or impl Trait for Account { }, and
 * receiving self. A method keeps
 * its object as its first input; its fields are read as the object's (this.balance, a bare balance in Java and C#).
 * A field may be set only where the caller sees the change: Java, C#, and JavaScript classes, a Go pointer receiver,
 * and Rust &mut self. Constructors are not methods here (they make the object) and stay not translated.
 */
function findMethods(lang, src, fns) {
  const classes = new Map();
  const classAt = (cls, make) => { if (!classes.has(cls)) classes.set(cls, make()); return classes.get(cls); };
  for (const f of fns) {
    const head = src[f.line - 1] ?? '';
    let cls = null, self = null, shared = true, copyWhy = '', info = null;
    if (lang === 'java' || lang === 'csharp' || lang === 'javascript' || lang === 'typescript') {
      if (/\bstatic\b/.test(head) || (/script$/.test(lang) && /^\s*(export\s+)?(async\s+)?(function|const|let|var)\b/.test(head))) continue;
      const ind = indentOf(head);
      if (!ind) continue;
      let i = f.line - 2;
      for (; i >= 0; i--) { const l = src[i]; if (l.trim() && indentOf(l) < ind && !/^\s*[{})\]]/.test(l) && !/^\s*(\/\/|\*|\/\*|@)/.test(l)) break; }
      const cm = /\b(class|struct|record|interface|enum)\s+([A-Za-z_]\w*)/.exec(src[i] ?? '');
      if (!cm || cm[1] !== 'class') continue;
      cls = cm[2];
      if (f.name === cls || f.name === 'constructor') { f.ctor = { cls, name: f.name }; continue; } // makes the object: not translated
      if (/^\s*(get|set|static)\s/.test(head)) continue;
      const cind = indentOf(src[i]);
      let end = i + 1; while (end < src.length && !(src[end].trim() && indentOf(src[end]) <= cind && /^\s*}/.test(src[end]))) end++;
      self = lang === 'java' || lang === 'csharp' ? 'this' : 'this';
      info = classAt(cls, () => {
        const c = { cls, ...((/script$/.test(lang)) ? { fields: new Map(), statics: new Set() } : fieldsIn(lang, src, i + 1, end, ind)), methods: new Set(), sealed: /\bfinal\b|\bsealed\b/.test(src[i]), extends: /\bextends\b|:\s*[A-Z]/.test(src[i].replace(/^.*\bclass\s+\w+/, '')) };
        if (/script$/.test(lang)) for (let k = i + 1; k < end; k++) for (const mm of src[k].matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) c.fields.set(mm[1], null);
        // TypeScript (and JavaScript class fields): declared at the top of the class body, `total: number = 0;`.
        if (/script$/.test(lang)) for (let k = i + 1; k < end; k++) { const d = indentOf(src[k]) === ind && !/\(/.test(src[k]) ? /^\s*(?:(?:private|public|protected|readonly|declare)\s+)*([A-Za-z_$][\w$]*)\s*[?!]?\s*[:=;]/.exec(src[k]) : null; if (d) c.fields.set(d[1], null); }
        return c;
      });
    } else if (lang === 'go') {
      const m = /^\s*func\s*\(\s*([A-Za-z_]\w*)\s+(\*?)\s*([A-Za-z_]\w*)\s*\)/.exec(head);
      if (!m) continue;
      cls = m[3]; self = m[1]; shared = m[2] === '*'; copyWhy = `a copy of the ${cls} (the receiver is not a pointer)`;
      info = classAt(cls, () => {
        const at = src.findIndex((l) => new RegExp(`^type\\s+${cls}\\s+struct\\s*\\{`).test(l));
        if (at < 0) return { cls, fields: null, statics: new Set(), methods: new Set(), sealed: true };
        const one = /\{(.*)\}\s*$/.exec(src[at]); // type A struct{ n int; s string }
        if (one) { const parts = one[1].split(';').map((x) => x.trim()).filter(Boolean); return { cls, ...fieldsIn('go', parts.map((x) => `\t${x}`), 0, parts.length, 4), methods: new Set(), sealed: true }; }
        let end = at + 1; while (end < src.length && !/^}/.test(src[end])) end++;
        const inner = src.slice(at + 1, end).find((l) => l.trim());
        return { cls, ...fieldsIn('go', src, at + 1, end, inner ? indentOf(inner) : 1), methods: new Set(), sealed: true };
      });
    } else if (lang === 'rust') {
      const sm = /\(\s*(&\s*)?(mut\s+)?self\b/.exec(head);
      if (!sm) continue;
      let i = f.line - 2; while (i >= 0 && !/^\S/.test(src[i] ?? '')) i--;
      // impl Account { … } and impl Trait for Account { … }: methods of Account either way.
      const im = /^impl(?:<[^>]*>)?\s+(?:[A-Za-z_][\w:]*(?:<[^>]*>)?\s+for\s+)?([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\{/.exec(src[i] ?? '');
      if (!im) continue;
      cls = im[1]; self = 'self'; shared = !!(sm[1] && sm[2]); copyWhy = sm[1] ? `a value it only borrows to read (&self)` : `its own copy of the ${cls} (self, not &mut self)`;
      info = classAt(cls, () => {
        const at = src.findIndex((l) => new RegExp(`^(pub\\s+)?struct\\s+${cls}\\s*\\{`).test(l));
        if (at < 0) return { cls, fields: null, statics: new Set(), methods: new Set(), sealed: true };
        let end = at + 1; while (end < src.length && !/^}/.test(src[end])) end++;
        const inner = src.slice(at + 1, end).find((l) => l.trim());
        return { cls, ...fieldsIn('rust', src, at + 1, end, inner ? indentOf(inner) : 4), methods: new Set(), sealed: true };
      });
    } else if (lang === 'swift') {
      // Swift: a func inside struct or class. A struct method changes its object only when it is mutating (the
      // caller's value then changes, as a Core record does); a class's objects are shared, as Core's records are.
      if (!/^\s/.test(head) || /\b(static|class)\s+func\b/.test(head)) continue;
      const ind = indentOf(head);
      let i = f.line - 2;
      for (; i >= 0; i--) { const l = src[i]; if (l.trim() && indentOf(l) < ind && !/^\s*[})\]]/.test(l) && !/^\s*(\/\/|@)/.test(l)) break; }
      const tm = /^\s*(?:(?:public|private|internal|fileprivate|final|open)\s+)*(struct|class|enum|extension|protocol|actor)\s+([A-Za-z_]\w*)/.exec(src[i] ?? '');
      if (!tm || !['struct', 'class'].includes(tm[1])) continue;
      cls = tm[2]; self = 'self';
      const isStruct = tm[1] === 'struct';
      shared = !isStruct || /\bmutating\b/.test(head);
      copyWhy = `a copy of the ${cls} (a struct method that is not mutating)`;
      const cind = indentOf(src[i]);
      let end = i + 1; while (end < src.length && !(src[end].trim() && indentOf(src[end]) <= cind && /^\s*}/.test(src[end]))) end++;
      info = classAt(cls, () => {
        const fields = new Map(), statics = new Set();
        for (let k = i + 1; k < end; k++) {
          const l = src[k];
          if (!l.trim() || indentOf(l) !== ind) continue;
          // A stored property with its type; one worked out when read, or with code that runs when it is set ({ … }),
          // lazy, weak, or static is not a stored field here.
          const fm = /^\s*(?:(?:public|private|internal|fileprivate|open|private\(set\))\s+)*(var|let)\s+([A-Za-z_]\w*)\s*:\s*([^={]+?)\s*(?:=[^{]*)?$/.exec(l);
          if (/\b(static|class|lazy|weak|unowned)\s+(var|let)\b/.test(l)) { const sm = /\b(?:var|let)\s+([A-Za-z_]\w*)/.exec(l); if (sm) statics.add(sm[1]); continue; }
          if (fm) fields.set(fm[2], fm[3].trim());
        }
        return { cls, fields, statics, methods: new Set(), sealed: isStruct || /\bfinal\b/.test(src[i]), struct: isStruct };
      });
    } else continue;
    if (!info.fields) continue;
    const lower = cls[0].toLowerCase() + cls.slice(1);
    f.method = { cls, name: f.name, self, selfName: lower, shared, copyWhy, fields: info.fields, statics: info.statics, info, overridable: !info.sealed && !/\b(private|final)\b/.test(head) && (lang !== 'csharp' || /\b(virtual|override|abstract)\b/.test(head)), struct: !!info.struct };
    info.methods.add(f.name);
    // C#: a property written with => (decimal Total => …;) is read without parentheses.
    if (lang === 'csharp' && new RegExp(`^[^(]*\\b${f.name}\\s*=>`).test(head)) (info.props ??= new Set()).add(f.name);
    info.used = true;
  }
  for (const f of fns) if (f.method) {
    const m = f.method;
    const names = new Set((f.inputs || []).map((p) => p.name));
    const sets = new Set();
    const bare0 = lang === 'java' || lang === 'csharp' || lang === 'swift';
    // Names made in the method (Java and C# declare them: int x = …; a bare balance = … sets the field).
    const walk = (v) => { if (!v || typeof v !== 'object') return; if (Array.isArray(v)) return v.forEach(walk); if (v.kind === 'assign' && v.target?.kind === 'name' && (!bare0 || v.declare || v.type)) sets.add(v.target.name); if (v.kind === 'loop') for (const t of v.targets || []) if (t?.kind === 'name') sets.add(t.name); for (const x of Object.values(v)) if (x && typeof x === 'object') walk(x); };
    walk(f.steps);
    // The object's own name in Core must not be one the method already uses.
    for (let k = 0; names.has(m.selfName) || sets.has(m.selfName) || m.info.fields.has(m.selfName); k++) m.selfName = `${m.selfName}_${k ? k : 'object'}`.replace(/_object_\d+$/, `_object${k}`);
    const bare = lang === 'java' || lang === 'csharp' || lang === 'swift';
    const selfE = () => ({ kind: 'name', name: m.selfName });
    const isSelf = (x) => x?.kind === 'name' && x.name === m.self;
    const rw = (v) => {
      if (!v || typeof v !== 'object') return v;
      if (Array.isArray(v)) return v.map(rw);
      if (isSelf(v)) return selfE();
      if (v.kind === 'name' && bare && !names.has(v.name) && !sets.has(v.name) && m.info.fields.has(v.name)) return { kind: 'member', object: selfE(), property: v.name };
      // A property of the class read by its name (Total, this.Total): a call of its Core function with the object.
      const propRead = (v.kind === 'name' && bare && !names.has(v.name) && !sets.has(v.name) && m.info.props?.has(v.name)) ? v.name : (v.kind === 'member' && isSelf(v.object) && m.info.props?.has(v.property) ? v.property : null);
      if (propRead) return { kind: 'call', callee: { kind: 'name', name: `${m.cls}.${propRead}` }, args: [selfE()], selfCall: propRead, selfOverridable: !!fns.find((g) => g.method && g.method.cls === m.cls && g.method.name === propRead)?.method.overridable };
      if (v.kind === 'call') {
        const c = v.callee;
        const own = (c?.kind === 'member' && isSelf(c.object) && m.info.methods.has(c.property)) ? c.property : (bare && c?.kind === 'name' && !names.has(c.name) && m.info.methods.has(c.name) ? c.name : null);
        if (own) return { ...v, callee: { kind: 'name', name: `${m.cls}.${own}` }, args: [selfE(), ...rw(v.args || [])], selfCall: own, selfOverridable: !!fns.find((g) => g.method && g.method.cls === m.cls && g.method.name === own)?.method.overridable };
      }
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k] = rw(x);
      return out;
    };
    f.readSteps = f.steps; // as the reader gave them (a => body is compared with these)
    f.steps = rw(f.steps);
    f.name = `${m.cls}.${m.name}`;
  }
  return classes;
}

/** Two meaning trees say the same thing (where they were written is not compared). */
function sameTree(a, b) {
  const strip = (v) => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !['line', 'col', 'column', 'start', 'end', 'loc', 'span', 'raw'].includes(k)).map(([k, x]) => [k, strip(x)])) : v);
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

const PROFILES = {
  java: {
    params(sig) {
      return splitTop(sig.inputs).map((p) => {
        const m = /^(?:final\s+)?(?:@\w+\s+)*(.+?)\s+([A-Za-z_$][\w$]*)$/.exec(p);
        if (!m || /\.\.\./.test(p)) return { bad: `the input "${p}" has a form Core does not have (varargs or an annotation)` };
        return { name: m[2], type: m[1] };
      });
    },
    returns: (sig) => /(?:^|\s)([\w<>[\],? ]+?)\s+\w+\s*$/.exec(sig.head.replace(/\s+/g, ' '))?.[1].split(' ').at(-1),
    refuse(src, line, sig, item) {
      const head = src[line - 1] ?? '';
      if (!/\bstatic\b/.test(head) && !item?.method) return 'a method that is not static works on an object (fields and this), which Thunder does not translate from Java yet';
      if (/\bsynchronized\b|\bnative\b|\babstract\b/.test(head)) return 'a synchronized, native or abstract method has no Core form';
      if (/\bstatic\s+(?:final\s+)?<|\s<\s*[A-Z]\w*\s*(?:extends[^>]*)?>\s+[\w<>[\]]+\s+\w+\s*\(/.test(head)) return 'a generic method has no Core form yet';
      return null;
    },
    numLit: (raw) => (/^\d+$/.test(raw) ? 'int' : /^\d+\.\d+$/.test(raw) ? 'float' : null),
    printers: { 'System.out.println': 'line' },
    nullNames: [],
  },
  csharp: {
    params(sig) {
      return splitTop(sig.inputs).map((p) => {
        if (/^(ref|out|in|params|this)\s/.test(p)) return { bad: `the input "${p}" (ref, out, in, params, or this) has no Core form` };
        const m = /^(.+?)\s+([A-Za-z_]\w*)(?:\s*=\s*(.+))?$/.exec(p);
        if (!m) return { bad: `the input "${p}" was not read` };
        return { name: m[2], type: m[1], default: m[3] };
      });
    },
    returns: (sig) => /(?:^|\s)([\w<>[\],? ]+?)\s+\w+\s*$/.exec(sig.head.replace(/\s+/g, ' '))?.[1].split(' ').at(-1),
    refuse(src, line, sig, item) {
      const head = src[line - 1] ?? '';
      if (!/\bstatic\b/.test(head) && !item?.method) return 'a method that is not static works on an object (fields and this), which Thunder does not translate from C# yet';
      if (/\basync\b/.test(head)) return 'an async method gives back something to wait for, which Core cannot say';
      if (/\b\w+\s*<[^>(]+>\s*\(/.test(head)) return 'a generic method has no Core form yet';
      if (/=>/.test(head) && !/\{/.test(head)) {
        // int Twice(int x) => x * 2; is read as one return. It is trusted only when that step is the whole text from
        // => to ; read again on its own, so a body the reader cut short is never printed as if it were all of it.
        const text = src.slice(line - 1).join('\n');
        const body = /=>([\s\S]*?);/.exec(text.slice(sig?.property ? text.indexOf('=>') : text.indexOf(')')))?.[1];
        const steps = item?.readSteps ?? item?.steps;
        const step = steps?.length === 1 ? steps[0] : null;
        const value = step?.expr?.kind === 'return' ? step.expr.value : step?.expr;
        const again = body != null ? parseExpr(body.trim(), 'csharp') : null;
        if (!again || !value || !sameTree(again, value)) return 'a method written with => whose body was not read whole';
      }
      return null;
    },
    numLit: (raw) => (/^\d+$/.test(raw) ? 'int' : /^\d+\.\d+$/.test(raw) ? 'float' : null),
    printers: { 'Console.WriteLine': 'line' },
    nullNames: [],
  },
  go: {
    params(sig) {
      const out = []; let pending = [];
      for (const p of splitTop(sig.inputs)) {
        const m = /^([A-Za-z_]\w*)(?:\s+(.+))?$/.exec(p);
        if (!m) return [{ bad: `the input "${p}" was not read` }];
        if (m[2]?.startsWith('...')) return [{ bad: 'an input written ...T (any number of values) has no Core form' }];
        pending.push(m[1]);
        if (m[2]) { for (const n of pending) out.push({ name: n, type: m[2] }); pending = []; }
      }
      if (pending.length) return [{ bad: 'inputs without a type were not read' }];
      return out;
    },
    returns: (sig) => /^\s*([\w[\].]+)\s*\{/.exec(sig.after)?.[1],
    refuse(src, line, sig, item) {
      const head = src[line - 1] ?? '';
      if (/^\s*func\s*\(/.test(head) && !item?.method) return 'a method with a receiver works on a value of its type, which Thunder does not translate from Go yet';
      if (/^\s*\(/.test(sig?.after ?? '')) return 'a function that gives back several values (a value and an error, say) has no Core form';
      if (/^\s*func\s+\w+\s*\[/.test(head)) return 'a generic function has no Core form yet';
      return null;
    },
    numLit: (raw) => (/^\d+$/.test(raw) ? 'int' : /^\d+\.\d+$/.test(raw) ? 'float' : null),
    printers: { 'fmt.Println': 'spaced' },
    nullNames: ['nil'],
  },
  javascript: {
    params(sig) {
      return splitTop(sig.inputs).map((p) => {
        const m = /^([A-Za-z_$][\w$]*)(?:\s*=\s*(.+))?$/.exec(p);
        if (!m) return { bad: `the input "${p}" (destructuring or ...rest) has no Core form` };
        return { name: m[1], type: null, default: m[2] };
      });
    },
    returns: () => null,
    refuse(src, line, sig, item) {
      const head = src[line - 1] ?? '';
      if (/\basync\b/.test(sig?.head ?? head)) return 'an async function gives back something to wait for, which Core cannot say';
      if (/function\s*\*/.test(head)) return 'a generator function has no Core form';
      if (/^\s/.test(head) && !/^\s*(export\s+)?(function|const|let|var)\b/.test(head) && !item?.method) return 'a method of a class or an object works on an object (this), which Thunder does not translate from JavaScript yet';
      if (/=>\s*[^{\s]/.test(head) && !(item.steps || []).length) return 'an arrow function written without { } is not read step by step yet';
      return null;
    },
    numLit: (raw) => (/^\d+(\.\d+)?$/.test(raw) ? 'float' : null),
    printers: { 'console.log': 'spaced' },
    nullNames: ['undefined'],
  },
};
PROFILES.rust = {
  params(sig) {
    return splitTop(sig.inputs).map((p) => {
      if (/^&?\s*(mut\s+)?self\b/.test(p) && sig.method) return null;
      if (/^&?\s*(mut\s+)?self\b/.test(p)) return { bad: 'a method (it receives self) works on a value of its type, which Thunder does not translate from Rust yet' };
      const m = /^(?:mut\s+)?([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(p);
      if (!m) return { bad: `the input "${p}" (a pattern) has no Core form` };
      if (/&\s*mut\b/.test(m[2])) return { bad: `the input ${m[1]} is borrowed to be changed (&mut), which Core says differently` };
      return { name: m[1], type: m[2].trim() };
    });
  },
  returns: (sig) => /^\s*->\s*([^{]+?)\s*(?:where\b[^{]*)?\{/.exec(sig.after)?.[1] ?? '()',
  refuse(src, line, sig) {
    const head = sig?.head ?? src[line - 1] ?? '';
    if (/\basync\b/.test(head)) return 'an async function gives back something to wait for, which Core cannot say';
    if (/\bunsafe\b|\bextern\b/.test(head)) return 'an unsafe or extern function has no Core form';
    if (/\bfn\s+\w+\s*</.test(head)) return 'a generic function has no Core form yet';
    const ret = /^\s*->\s*([^{]+?)\s*\{/.exec(sig?.after ?? '')?.[1] ?? '';
    if (/^(Result|Option|impl|Box|&mut|\()/.test(ret.trim()) && ret.trim() !== '()') return `a function that gives back ${ret.trim()} has no Core form yet`;
    return null;
  },
  numLit: (raw) => (/^\d+$/.test(raw) ? 'int' : /^\d+\.\d+$/.test(raw) ? 'float' : null),
  printers: { 'println!': 'format' },
  nullNames: [],
};
PROFILES.swift = {
  params(sig) {
    return splitTop(sig.inputs).map((p) => {
      const m = /^(?:([A-Za-z_]\w*)\s+)?([A-Za-z_]\w*)\s*:\s*([^=]+?)\s*(?:=\s*(.+))?$/.exec(p);
      if (!m) return { bad: `the input "${p}" has a form Core does not have` };
      if (/\binout\b|\.\.\.|@/.test(m[3])) return { bad: `the input ${m[2]} (inout, variadic, or a closure) has no Core form` };
      return { name: m[2], type: m[3].trim(), label: m[1] === '_' ? null : m[1] ?? m[2], default: m[4] };
    });
  },
  returns: (sig) => /^\s*->\s*([^{]+?)\s*\{/.exec(sig.after)?.[1] ?? 'Void',
  refuse(src, line, sig, item) {
    const head = src[line - 1] ?? '';
    if (/^\s/.test(head) && !item?.method) return 'a function inside a type (an enum, an extension, a protocol, or a static func) works on a value of that type, which Thunder does not translate from Swift yet';
    if (/\b(static|override)\b/.test(head) || (/\bmutating\b/.test(head) && !item?.method)) return 'a method has no Core form yet';
    if (/\bfunc\s+\w+\s*</.test(head)) return 'a generic function has no Core form yet';
    if (/\b(throws|rethrows|async)\b/.test(sig?.after ?? head)) return 'a function that throws or waits has no Core form yet';
    const ret = /^\s*->\s*([^{]+?)\s*\{/.exec(sig?.after ?? '')?.[1]?.trim() ?? '';
    if (/\?$|^\(/.test(ret)) return `a function that gives back ${ret} has no Core form yet`;
    return null;
  },
  numLit: (raw) => (/^\d+$/.test(raw) ? 'int' : /^\d+\.\d+$/.test(raw) ? 'float' : null),
  printers: { print: 'spaced' },
  nullNames: ['nil'],
};
PROFILES.ruby = {
  params(sig) {
    return splitTop(sig.inputs).map((p) => {
      const m = /^([a-z_]\w*)(?:\s*=\s*(.+))?$/.exec(p);
      if (!m) return { bad: `the input "${p}" (*rest, **options, a keyword, or &block) has no Core form` };
      return { name: m[1], type: null, default: m[2] };
    });
  },
  returns: () => null,
  refuse(src, line) {
    const head = src[line - 1] ?? '';
    if (/^\s/.test(head)) return 'a method inside a class or module works on an object (self and @fields), which Thunder does not translate from Ruby yet';
    if (/^def\s+self\./.test(head)) return 'a method of a class has no Core form yet';
    return null;
  },
  numLit: (raw) => (/^-?\d+$/.test(raw) ? 'int' : /^-?\d+\.\d+$/.test(raw) ? 'float' : null),
  printers: { puts: 'line' },
  nullNames: ['nil'],
};
PROFILES.typescript = {
  ...PROFILES.javascript,
  params(sig) {
    return splitTop(sig.inputs).map((p) => {
      const m = /^([A-Za-z_$][\w$]*)(\?)?\s*(?::\s*([^=]+?))?\s*(?:=\s*(.+))?$/.exec(p);
      if (!m) return { bad: `the input "${p}" (destructuring or ...rest) has no Core form` };
      if (m[2]) return { bad: `the input ${m[1]}? may be left out (undefined), which Core says differently` };
      return { name: m[1], type: m[3] ?? null, default: m[4] };
    });
  },
  returns: (sig) => /^\s*:\s*([\w[\]<>]+)/.exec(sig.after)?.[1],
};

// The range of each fixed-size whole-number type: an arithmetic step whose answer falls outside it wraps around (Java,
// C#, Go) or stops (Rust) there, and Core, whose whole numbers have no limit, would go on with the exact answer.
const R8 = ['-128', '127'], R16 = ['-32768', '32767'], R32 = ['-2147483648', '2147483647'], R64 = ['-9223372036854775808', '9223372036854775807'];
const U8 = ['0', '255'], U16 = ['0', '65535'], U32 = ['0', '4294967295'], U64 = ['0', '18446744073709551615'];
const INT_RANGES = {
  java: { byte: R8, short: R16, int: R32, long: R64 },
  csharp: { sbyte: R8, byte: U8, short: R16, ushort: U16, int: R32, uint: U32, long: R64, ulong: U64 },
  go: { int8: R8, int16: R16, int32: R32, rune: R32, int64: R64, int: R64, uint8: U8, byte: U8, uint16: U16, uint32: U32, uint64: U64, uint: U64 },
  swift: { Int8: R8, Int16: R16, Int32: R32, Int64: R64, Int: R64, UInt8: U8, UInt16: U16, UInt32: U32, UInt64: U64, UInt: U64 },
  rust: { i8: R8, i16: R16, i32: R32, i64: R64, isize: R64, u8: U8, u16: U16, u32: U32, u64: U64, usize: U64 },
};
const RANK = { byte: 1, sbyte: 1, short: 2, ushort: 2, int: 3, uint: 3, long: 4, ulong: 4 };

/** The kind of a module value's literal, for `Keep`. */
const MODULE_CONST = {
  java: /^\s*(?:(?:public|private|protected)\s+)?static\s+final\s+([\w<>[\]]+)\s+([A-Za-z_]\w*)\s*=\s*(.+?);\s*(?:\/\/.*)?$/,
  csharp: /^\s*(?:(?:public|private|protected|internal)\s+)?(?:const|static\s+readonly)\s+([\w<>[\]]+)\s+([A-Za-z_]\w*)\s*=\s*(.+?);\s*(?:\/\/.*)?$/,
  swift: /^let\s+([A-Za-z_]\w*)\s*(?::\s*(\w+))?\s*=\s*(.+?)\s*(?:\/\/.*)?$/,
  ruby: /^([A-Z][A-Z0-9_]*)()\s*=\s*(.+?)\s*(?:#.*)?$/,
  rust: /^(?:pub\s+)?(?:const|static)\s+([A-Za-z_]\w*)\s*:\s*([^=]+?)\s*=\s*(.+?);\s*(?:\/\/.*)?$/,
  go: /^(?:const|var)\s+([A-Za-z_]\w*)(?:\s+([\w.]+))?\s*=\s*(.+?)\s*(?:\/\/.*)?$/,
  javascript: /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)()\s*=\s*(.+?);?\s*(?:\/\/.*)?$/,
  typescript: /^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::\s*(\w+))?\s*=\s*(.+?);?\s*(?:\/\/.*)?$/,
};

/**
 * Print source in a language Thunder reads as Thunder Core. Python goes to pythonToCore; Java, JavaScript,
 * TypeScript, C# and Go to the printer here. Gives back the same shape as pythonToCore:
 * { core, language, functions: [{ name, coreName, line, exact, conditional, notTranslated, assumptions, inputs }], module }.
 * `conditional`: exact only while what the function assumes holds (its assumptions are not checked when it runs).
 *
 * `earlier`: the code this builds on, oldest first (the samples shown before it, the files it uses). The definitions it
 * needs from there are translated with it, and `needs` says which and has their Core; `core` stays the source's own.
 */
export function codeToCore(source, language, options = {}) {
  const r = asCore(source, language, options);
  const functions = withConditions(r.functions);
  // (complete: every function exact and no line of the file's own, outside its functions, left out.)
  return { ...r, core: assumesWritten(r.core, functions), functions, complete: wholeFile({ functions, module: r.module }), ...(r.needs ? { needs: { ...r.needs, functions: withConditions(r.needs.functions) } } : {}) };
}
/**
 * A function printed exactly only while something is assumed carries that in the Core itself, as its first line
 * (`# assumes: ...`), whichever language it came from: saving the printed program must keep the condition.
 */
function assumesWritten(core, functions) {
  const lines = core.split('\n');
  for (const f of functions) {
    if (!f.conditional || !f.coreName) continue;
    const head = lines.findIndex((l) => l.trimStart().startsWith(`To ${f.coreName}`) && /^(?: with\b|:| \()/.test(l.trimStart().slice(3 + f.coreName.length)));
    if (head < 0) continue;
    const indent = `${/^\s*/.exec(lines[head])[0]}  `;
    let at = head + 1;
    if (lines[at]?.trimStart().startsWith('Receive ')) at += 1;
    if (lines[at]?.trimStart().startsWith('# assumes:')) continue;
    lines.splice(at, 0, ...assumesLine(f.assumptions, indent));
  }
  return lines.join('\n');
}
function asCore(source, language, options = {}) {
  const { earlier = [] } = options;
  const lang = langName(language), needs = earlier.length && (lang === 'python' || C_LIKE.has(lang)) ? neededFrom(source, lang, earlier) : [];
  if (needs.length) {
    const above = `${needs.map((n) => n.text).join('\n\n')}\n\n`.replace(/\n$/, '');
    const r = ownPart(translated(`${above}\n${source}`, lang), above, needs);
    return { ...r, core: withComments(r.core, source, r.language), needs: { ...r.needs, core: withComments(r.needs.core, above, r.language) } };
  }
  if (lang === 'rattle') return rattleToCore(source, options);
  const r = translated(source, language);
  return { ...r, core: withComments(r.core, source, r.language) };
}
/**
 * Rattle: its code is Rust's, and each function's contract is kept above it as comments. What was promised about the
 * Rattle code is not proved about the Thunder program, so it is never written as a Thunder rule or check.
 *
 * With `contracts: 'checks'`, each `requires` that has an exact Thunder condition is also checked when the program
 * runs: its first lines stop with "Needs: …" when a caller did not meet it. (Rattle makes each caller prove it and
 * checks nothing at run time; Thunder's callers are not proved, so here it is checked.) The same check is then in
 * every language Thunder writes. What a function promises (`ensures`) stays a comment: `claimsFromRattle` makes it a
 * claim for `thunder prove`.
 */
function rattleToCore(source, { contracts: how = 'comments' } = {}) {
  const parts = rattleParts(source), r = translated(parts.code, 'rust'), say = (t) => String(t).replace(/\bRust\b/g, 'Rattle');
  const contracts = contractsByLine(parts, r.functions.map((f) => f.line)), above = new Map();
  for (const f of r.functions) {
    const of = (contracts.get(f.line) ?? []).filter((c) => c.kind !== 'prove');
    if (of.length) { f.contract = of; above.set(f.coreName, [...(above.get(f.coreName) ?? []), ...of]); }
  }
  // A need that Thunder can say exactly, as a first line of the function that stops when it is not met.
  const check = (c) => { if (how !== 'checks' || c.kind !== 'requires' || c.about || !c.inWords || /["{}\\]/.test(c.says)) return null; const x = clauseCondition(c.code); return x && !x.when && !x.usesAnswer ? `Stop with "Needs: ${c.says}" when not (${x.then})` : null; };
  // With `contracts: 'claims'`: each requires and ensures Thunder can say exactly becomes a Needs or Promise line of the
  // function (they change nothing it does; thunder prove checks them). Any other stays a comment, as before.
  const the = (t) => t.replace(/(^|[^\w'])answer\b/g, '$1the answer').replace(/\bthe the answer\b/g, 'the answer');
  const claimLine = (c, named) => {
    if (c.about || !c.inWords || (c.kind !== 'requires' && c.kind !== 'ensures')) return null;
    const x = clauseCondition(c.code); if (!x) return null;
    if (c.kind === 'requires') return x.when || x.usesAnswer ? null : `Needs ${x.then}`;
    const name = String(c.name ? c.name.replace(/_/g, ' ') : c.says ?? '').trim();
    if (!name || /["{}\\\n]/.test(name) || named.has(name.toLowerCase()) || (x.when && /,/.test(x.when))) return null;
    named.add(name.toLowerCase());
    return `Promise "${name}": ${x.when ? `when ${the(x.when)}, ` : ''}${the(x.then)}`;
  };
  const build = (skip) => {
    const todo = new Map(above), lines = [], ours = new Map(); let pending = null;
    for (const l of r.core.split('\n')) {
      const name = /^To (\w+)/.exec(l)?.[1], of = todo.get(name);
      if (pending && !/^\s*(?:Receive |# assumes:)/.test(l)) { for (const [c, text] of pending.of) { ours.set(lines.length, c); lines.push(`${pending.indent}  ${text}`); } pending = null; }
      if (of) {
        todo.delete(name);
        if (how === 'claims') {
          const named = new Set(), written = of.filter((c) => c.kind !== 'mark').map((c) => [c, skip.has(c) ? null : claimLine(c, named)]).filter(([, t]) => t), rest = of.filter((c) => !written.some(([w]) => w === c));
          if (rest.length) lines.push(`# What the Rattle code claims that is not ${written.length ? 'a Needs or Promise line below' : 'said as Thunder'} (Thunder has not proved it here):`, ...rest.map((c) => `#   ${contractText(c)}`));
          if (written.length) pending = { of: written, indent: /^\s*/.exec(l)[0] };
        } else {
          const checked = of.filter((c) => !skip.has(c) && check(c));
          lines.push(checked.length ? '# What the Rattle code claims. A need marked "checked" stops the program when it is not met; nothing else is proved here:' : '# What the Rattle code claims (Thunder has not proved it here):', ...of.map((c) => `#   ${checked.includes(c) ? contractText(c).replace(/^Needs:/, 'Needs (checked when this runs):') : contractText(c)}`));
          if (checked.length) pending = { of: checked.map((c) => [c, check(c)]), indent: /^\s*/.exec(l)[0] };
        }
      }
      lines.push(say(l));
    }
    return { core: lines.join('\n'), ours };
  };
  // A check Thunder's own checker does not accept (a name it reads another way) is taken out again, and stays a comment.
  const skip = new Set(); let built = build(skip);
  for (let round = 0; (how === 'checks' || how === 'claims') && built.ours.size && round < 50; round++) {
    const bad = compileCore(built.core).diagnostics.find((d) => d.severity === 'error' && built.ours.has(d.line - 1));
    if (!bad) break;
    skip.add(built.ours.get(bad.line - 1)); built = build(skip);
  }
  if (how === 'checks') for (const [, c] of built.ours) c.checked = 'when it runs';
  if (how === 'claims') for (const [, c] of built.ours) c.written = c.kind === 'requires' ? 'Needs' : 'Promise';
  const told = (xs) => xs.map((x) => ({ ...x, ...(x.why ? { why: say(x.why) } : {}), ...(x.says ? { says: say(x.says) } : {}) }));
  return { ...r, language: 'rattle', core: withComments(built.core, parts.code, 'rust'), module: { ...r.module, notTranslated: told(r.module.notTranslated) },
    functions: r.functions.map((f) => ({ ...f, notTranslated: told(f.notTranslated), assumptions: told(f.assumptions) })) };
}
const langName = (language) => String(language || '').toLowerCase().replace(/^js$/, 'javascript').replace(/^ts$/, 'typescript').replace(/^(c#|cs)$/, 'csharp').replace(/^rt$/, 'rattle');
function translated(source, language) {
  const first = readAsWritten(source, language);
  // (A class that holds nothing, like Solution, is no input of its functions.)
  const empty = [...first.core.matchAll(/^To ([A-Z]\w*) [^\n]*/gm)].some((m) => !new RegExp(`^An? ${m[1]} has:`, 'm').test(first.core) && new RegExp(`\\bclass\\s+${m[1]}\\b`).test(source));
  // (What the file does when it runs is printed only by the second way: the first would leave it out.)
  const runs = C_LIKE.has(first.language) && safely(() => topLevelSteps(source, first.language));
  if (!C_LIKE.has(first.language) || (!empty && !runs && first.functions.length && first.functions.every((f) => f.exact) && !first.module.notTranslated.length)) return first;
  const second = safely(() => throughPython(source, first.language));
  if (!second) return first;
  // What the source says about each function's inputs and answer (types, and the object a method belongs to).
  for (const f of second.functions) {
    const o = first.functions.find((x) => x.name === f.name && (x.line === f.line || first.functions.filter((y) => y.name === f.name).length === 1));
    if (o) for (const k of ['inputs', 'returns', 'returnType', 'object', 'property']) if (o[k] !== undefined && f[k] === undefined) f[k] = o[k];
  }
  if (runs) return second;
  const score = (r) => (r.functions.length ? r.functions.filter((f) => f.exact).length / r.functions.length : 0) + (r.functions.length && r.functions.every((f) => f.exact) && !r.module.notTranslated.length ? 1 : 0);
  return score(second) > score(first) || (score(second) === 0 && score(first) === 0) || (empty && score(second) === score(first)) ? second : first;
}

/** A fault in the second way leaves the first one's answer (the tests ask for the fault itself). */
function safely(fn) { try { return fn(); } catch (e) { if (globalThis.process?.env?.THUNDER_STRICT_TRANSLATE) throw e; return null; } }
/** Does the file do something when it is loaded (a call, a loop, a printed line), besides naming functions and values? */
function topLevelSteps(source, lang) { const w = cToPython(source, lang); return !w.error && w.steps; }
const C_LIKE = new Set(['java', 'csharp', 'typescript', 'javascript']);
/**
 * Java, C#, TypeScript, and JavaScript with lists, maps, queues, and classes: written as typed Python first
 * (c-python.mjs), which the Python translator prints. Every line and name said is the one in the source.
 */
export function throughPython(source, lang) {
  const w = cToPython(source, lang);
  if (w.error) return null;
  const r = pythonToCore(w.python, { from: lang, marks: true }), label = LABEL[lang], src = String(source).split('\n');
  const at = (n) => (n == null ? n : w.lines[n - 1] ?? n);
  const say = (t) => String(t).replace(/Python's own/g, 'its own').replace(/Python promises no order/g, `${label} promises no order`).replace(/ \(Python counts a negative one from the end(?:; Core stops)?\)/g, '').replace(/Python/g, label);
  // The message of a line that was not translated shows the line as it is written in the source.
  const refused = (_, sp, hash, n, ) => { const line = at(Number(n)), code = (src[line - 1] ?? '').trim(); return `${sp}${hash}Stop with ${coreText(`Line ${line} of the ${label} was not translated${code ? `: ${code}` : ''}`)}`; };
  const core = r.core.split('\n').map((l) => (/^\s*(?:#\s*)?Stop with "Line \d+ of the /.test(l) ? l.replace(/^(\s*)((?:#\s*)?)Stop with "Line (\d+) of the .*$/, refused)
    : /^\s*(?:#|Stop with "(?:[^"\\]|\\.)* was not translated)/.test(l) ? say(l.replace(/\(line (\d+)\)/g, (_, n) => `(line ${at(Number(n))})`)) : l)).join('\n');
  const miss = (m) => { const line = at(m.line); return { ...m, line, code: line ? (src[line - 1] ?? '').trim() : m.code, why: say(m.why) }; };
  // The small helpers written for the source language's own rules (a JavaScript number, a place counted in UTF-16)
  // are in the Core but are not the source's functions, so they are not reported as its functions.
  const functions = r.functions.filter((f) => w.functions.has(f.line) || !w.helpers?.has(f.name)).map((f) => {
    const known = w.functions.get(f.line), seen = new Set();
    const assumptions = [...f.assumptions.filter((a) => !/^list positions are 0 or more|^slice positions are 0 or more/.test(a.says)).map((a) => ({ ...a, line: at(a.line), says: say(a.says) })), ...(w.assumes.get(f.line) ?? []).map((says) => ({ line: at(f.line), says }))]
      .filter((a) => !seen.has(`${a.line} ${a.says}`) && seen.add(`${a.line} ${a.says}`));
    return { ...f, name: known?.name ?? f.name, line: known?.line ?? at(f.line), notTranslated: f.notTranslated.map(miss), assumptions };
  }).sort((a, b) => a.line - b.line);
  return { core: movedMarks(core, at), language: lang, functions, module: { notTranslated: r.module.notTranslated.map(miss), ...(r.module.steps ? { steps: true, assumptions: [...r.module.assumptions.map((a) => ({ ...a, line: at(a.line), says: say(a.says) })), ...(w.assumes.get(0) ?? []).map((says) => ({ line: null, says }))] } : {}) } };
}

function readAsWritten(source, language) {
  const lang = langName(language);
  if (lang === 'python') return { ...pythonToCore(source, { marks: true }), language: 'python' };
  const profile = PROFILES[lang];
  if (!profile) throw new Error(`Thunder prints ${CORE_LANGUAGES.map((l) => LABEL[l]).join(', ')} as Core; not ${language}.`);
  const label = LABEL[lang];
  const reading = readCode(source, { language: lang, allSteps: true, sayEverything: true });
  const src = String(source).split('\n');
  // A callback written inside a function ("save › callback at line 12") belongs to that function, which refuses it
  // where it is written; it is not printed as a function of its own.
  const fns = reading.items.filter((i) => (i.kind === 'function' || i.kind === 'decision') && Array.isArray(i.steps) && /^[A-Za-z_$][\w$]*[?!=]?$/.test(i.name ?? ''));
  // Module values: a fixed literal is kept ("Keep TAX at 0.07"); anything else at the top is not read as Core.
  const top = new CPrinter({ name: '(module)', steps: [], inputs: [], line: 0 }, new Map(), src, { lang, profile, label });
  const moduleNames = new Map(); const moduleKinds = new Map(); const kept = [];
  src.forEach((text, i) => {
    const m = MODULE_CONST[lang].exec(text);
    if (!m || /=>|\bfunction\b/.test(m[3])) return;
    const [name, type, valueText] = ['go', 'javascript', 'typescript', 'rust', 'ruby', 'swift'].includes(lang) ? [m[1], m[2], m[3]] : [m[2], m[1], m[3]];
    const textOf = (q) => { try { return JSON.parse(`"${q.replace(/\\'/g, "'").replace(/(^|[^\\])"/g, '$1\\"')}"`); } catch { return null; } };
    const quoted = /^"(?:[^"\\]|\\[\\"nt])*"$/.test(valueText) || (/^'(?:[^'\\]|\\[\\'nt])*'$/.test(valueText) && /script$/.test(lang));
    const literalText = quoted ? textOf(valueText.slice(1, -1)) : null;
    const v = /^-?\d+(\.\d+)?$/.test(valueText) ? { kind: 'literal', type: 'number', value: Number(valueText), raw: valueText }
      : literalText != null ? { kind: 'literal', type: 'text', value: literalText }
      : /^(true|false)$/.test(valueText) ? { kind: 'literal', type: 'bool', value: valueText === 'true' } : null;
    if (!v) { kept.push(`# Not translated (line ${i + 1}): the value of ${name} is not one fixed number, text, or yes/no`); top.notTranslated.push({ line: i + 1, code: text.trim(), why: `the value of ${name} is not one fixed number, text, or yes/no` }); return; }
    moduleNames.set(name, name);
    const k = type ? kindOfType(lang, type) : top.kindOf(v);
    moduleKinds.set(name, k === 'int' && v.type === 'number' && /\./.test(valueText) ? 'float' : k);
    if (lang === 'go' && !type && v.type === 'number') moduleKinds.set(name, /\./.test(valueText) ? 'float' : 'untyped');
    kept.push(`Keep ${coreName(name)} at ${top.value(v)}`);
  });
  const out = kept.length ? [...kept, ''] : [];
  const classes = findMethods(lang, src, fns);
  // A class or struct whose fields all have a kind Core has: written once as a record ("An Account has:").
  for (const c of classes.values()) {
    if (!c.used || !c.fields.size) continue;
    const words = [...c.fields].map(([n, t]) => [n, recordKind(lang, t)]);
    if (words.some(([, w]) => !w) || moduleNames.has(c.cls) || coreName(c.cls) !== c.cls || /^(a|an|the)$/i.test(c.cls) || [...c.fields.keys()].some((n) => coreName(n) !== n)) continue;
    c.record = true;
    out.push(`${/^[AEIOU]/i.test(c.cls) ? 'An' : 'A'} ${c.cls} has:`, ...words.map(([n, w]) => `  ${coreName(n)} is ${w}`), '');
  }
  // Function names: one Core name each; a name defined twice (Java/C# overloads) is printed for each, and a call to it
  // is not translated (which one runs depends on the kinds of the values).
  const count = new Map(); for (const f of fns) count.set(f.name, (count.get(f.name) ?? 0) + 1);
  const own = new Map(); const ownInfo = new Map(); const taken = new Set();
  const valueNames = new Set();
  for (const f of fns) for (const p of f.inputs || []) valueNames.add(coreName(p.name).toLowerCase());
  // Names given values inside functions too: Core names ignore case, so a local fee and a function Fee would clash.
  const locals = (v) => { if (!v || typeof v !== 'object') return; if (Array.isArray(v)) return v.forEach(locals); if (v.kind === 'assign' && v.target?.kind === 'name') valueNames.add(coreName(v.target.name).toLowerCase()); if (v.kind === 'loop') for (const t of v.targets || []) if (t?.kind === 'name') valueNames.add(coreName(t.name).toLowerCase()); for (const x of Object.values(v)) if (x && typeof x === 'object') locals(x); };
  for (const f of fns) locals(f.steps);
  for (const f of fns) {
    let n = f.method ? methodName(f.method.cls, f.method.name) : f.ctor ? methodName(f.ctor.cls, '__init__') : coreName(lang === 'ruby' ? f.name.replace(/[?!=]$/, '') : f.name);
    if (valueNames.has(n.toLowerCase()) || moduleNames.has(f.name)) n = /^[A-Za-z]+( [A-Za-z]+)*$/.test(n) ? `${n} function` : `${n}_function`;
    for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${n.replace(/_\d+$/, '')}_${k}`;
    taken.add(n.toLowerCase());
    f.coreName = n;
    if (count.get(f.name) === 1) own.set(f.name, n);
    const sig = signatureAt(src, f.line, f.method ? f.method.name : f.ctor ? f.ctor.name : f.name);
    f.sig = sig;
    ownInfo.set(f.name, { returnType: sig ? profile.returns(sig) ?? null : null, returns: sig ? kindOfType(lang, profile.returns(sig)) : null, returnsElem: sig ? elemOfType(lang, profile.returns(sig)) : null });
  }
  const limits = new Map();
  // A name of the function that is also a field read inside where is given another Core name ("wanted slug"), and the
  // function is printed again with it.
  const printOne = (f) => {
    const renames = new Map();
    for (;;) {
      try { return new CPrinter(f, own, src, { lang, profile, label, moduleNames, moduleKinds, ownInfo, limits, renames, fnNames: taken }).print(); }
      catch (e) { if (!(e instanceof Rename) || renames.has(e.name)) throw e; renames.set(e.name, e.to); }
    }
  };
  forgetEntries();
  const printed = fns.map(printOne);
  // The limits the checks name ("largest int"), kept once at the top so each check reads as a sentence.
  if (limits.size) {
    const taken = new Set([...moduleNames.keys()].map((n) => coreName(n).toLowerCase()));
    // By type, smallest first ("smallest int", "largest int", "smallest long", …); no localeCompare in the compiler.
    const keep = [...limits].filter(([n]) => !taken.has(n.toLowerCase())).sort(([a], [b]) => { const ta = a.replace(/^\w+ /, ''), tb = b.replace(/^\w+ /, ''); return ta < tb ? -1 : ta > tb ? 1 : a < b ? 1 : a > b ? -1 : 0; }).map(([n, v]) => `Keep ${n} at ${v}`);
    out.unshift(...keep, ...(out.length ? [] : ['']));
  }
  const core = finishCore(out, printed, top, label);
  const functions = printed.map((p) => p.info).sort((a, b) => a.line - b.line);
  return { core, language: lang, functions, module: { notTranslated: top.notTranslated } };
}

/** Print the function again, with this name of it called something else in Core. */
class Rename extends Error { constructor(name, to) { super(`rename ${name} to ${to}`); this.name = name; this.to = to; } }

class CPrinter extends FunctionPrinter {
  constructor(fn, own, src, { lang, profile, label, moduleNames = new Map(), moduleKinds = new Map(), ownInfo = new Map(), limits = new Map(), renames = new Map(), fnNames = new Set() }) {
    super(fn, own, src, { moduleNames });
    this.renames = renames; this.fnNames = fnNames; // every function's Core name (overloads included), lowercased
    this.limits = limits; // "largest int" → 2147483647: the limits the checks name, kept once at the top
    this.label = label; this.lang = lang; this.profile = profile; this.ownInfo = ownInfo; this.moduleKinds = moduleKinds;
    this.types = new Map(); this.elems = new Map(); this.madeHere = new Set();
    this.guards = null; this.noGuard = null; this.intTypes = new Set();
    this.scopes = [new Set()]; this.raw = new Map();
    this.dyn = /script$/.test(lang) || lang === 'ruby'; // kinds are known only when the program runs
  }

  print() {
    const f = this.fn;
    const name = f.coreName ?? coreName(f.name);
    const sig = f.sig ?? signatureAt(this.src, f.line, f.name);
    const head = [`To ${name}:`];
    const code = (this.src[f.line - 1] ?? '').trim();
    const why = this.profile.refuse(this.src, f.line, sig, f) ?? (!sig ? 'its inputs were not read' : null);
    if (why) { this.notTranslated.push({ line: f.line, code, why }); return this.refuseWhole(head, name); }
    const m = f.method;
    const params = [...(m ? [{ name: m.selfName, type: m.cls }] : []), ...this.profile.params(m ? { ...sig, method: true } : sig).filter(Boolean)];
    if (m) { this.locals.add(m.selfName); this.fields = m.fields; this.selfName = m.selfName; this.method = m; }
    const bad = params.find((p) => p.bad);
    if (bad) { this.notTranslated.push({ line: f.line, code, why: bad.bad }); return this.refuseWhole(head, name); }
    this.defaults = new Map();
    this.scopes = [new Set(params.map((p) => p.name))];
    for (const p of params) {
      this.locals.add(p.name);
      if (p.type) this.raw.set(p.name, String(p.type).trim());
      this.types.set(p.name, kindOfType(this.lang, p.type));
      if (elemOfType(this.lang, p.type)) this.elems.set(p.name, elemOfType(this.lang, p.type));
      if (kindOfType(this.lang, p.type) === 'int') this.intTypes.add(String(p.type).trim());
      if (p.default != null) {
        const d = /^-?\d+(\.\d+)?$/.test(p.default) ? p.default : /^(true|false)$/.test(p.default) ? p.default : /^"[^"\\{]*"$/.test(p.default) || /^'[^'\\{]*'$/.test(p.default) ? `"${p.default.slice(1, -1)}"` : null;
        if (d == null) this.notTranslated.push({ line: f.line, code, why: `the default for ${p.name} is not a fixed number, text, or yes/no` });
        else this.defaults.set(p.name, d);
      }
    }
    // Inputs Core knows to be lists of numbers, text, or yes/no (Receive xs as list of whole number): only over these
    // can where name the item itself ("it").
    this.coreLists = new Set(params.filter((p) => this.lang !== 'javascript' && this.lang !== 'ruby' && p.type && kindOfType(this.lang, p.type) === 'list' && ['int', 'float', 'decimal', 'text', 'bool'].includes(elemOfType(this.lang, p.type)) && !(this.lang === 'typescript' && /\bnumber\b/.test(p.type))).map((p) => p.name));
    try { for (const p of params) this.named(p.name); } catch (e) { if (!(e instanceof NotTranslated)) throw e; this.notTranslated.push({ line: f.line, code, why: e.message }); return this.refuseWhole(head, name); }
    // Every name the function sets is one of its own (a module value of the same name is hidden by it).
    const add = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) return e.forEach(add); if (e.kind === 'assign' && e.target?.kind === 'name' && (e.declare || e.op === ':=' || this.lang === 'ruby')) this.locals.add(e.target.name); if (e.kind === 'loop') { for (const t of e.targets || []) if (t.kind === 'name') this.locals.add(t.name); if (e.init?.target?.kind === 'name') this.locals.add(e.init.target.name); } for (const v of Object.values(e)) if (v && typeof v === 'object') add(v); };
    const w = (ss) => { for (const st of ss || []) { add(st.expr); w(st.children); w(st.otherwise); } };
    w(f.steps);
    // JavaScript and Ruby: a name given a value in more than one place may hold a different kind each time (0, then
    // 0.5), so its kind is not known from any one of them.
    if (this.dyn) {
      const times = new Map();
      const count = (e) => { if (!e || typeof e !== 'object') return; if (Array.isArray(e)) return e.forEach(count); if (e.kind === 'assign' && e.target?.kind === 'name') times.set(e.target.name, (times.get(e.target.name) ?? 0) + 1); if (e.kind === 'unary' && /\+\+|--/.test(e.op) && isName(e.value)) times.set(e.value.name, (times.get(e.value.name) ?? 0) + 1); for (const v of Object.values(e)) if (v && typeof v === 'object') count(v); };
      const cw = (ss) => { for (const st of ss || []) { count(st.expr); cw(st.children); cw(st.otherwise); } };
      cw(f.steps);
      this.varies = new Set([...times].filter(([, n]) => n > 1).map(([n]) => n));
    }
    if (this.lang === 'ruby') this.rubyTail(f.steps);
    this.block(f.steps, 1);
    if (this.lang === 'ruby' && this.giveAfter) { this.emit(1, `Give ${this.named(this.giveAfter)}`); }
    // Typed languages: each input keeps its kind (Receive price as whole number), which Core checks.
    const kindWord = (k) => ({ int: 'whole number', float: 'number', decimal: 'number', text: 'text', bool: 'yes/no' })[k];
    const kinds = new Map(params.map((p) => {
      if (this.lang === 'javascript' || this.lang === 'ruby' || !p.type) return [p.name, null];
      if (this.lang === 'typescript' && /\bnumber\b/.test(p.type)) return [p.name, null]; // whole or not: TypeScript does not say
      const k = kindOfType(this.lang, p.type);
      if (k === 'list') { const el = kindWord(elemOfType(this.lang, p.type)); return [p.name, el ? `list of ${el}` : null]; }
      if (m && p.name === m.selfName) return [p.name, m.info.record ? m.cls : null];
      return [p.name, kindWord(k) ?? null];
    }));
    const one = (p) => `${this.renames.get(p) ?? coreName(p)}${kinds.get(p) ? ` as ${kinds.get(p)}` : ''}${this.defaults.has(p) ? ` (${this.defaults.get(p)} if not given)` : ''}`;
    const ps = params.map((p) => p.name);
    const receive = ps.length ? [`  Receive ${ps.length === 1 ? one(ps[0]) : `${ps.slice(0, -1).map(one).join(', ')} and ${one(ps.at(-1))}`}`] : [];
    // What the Core assumes is written in it, not only reported: a reader of the Core sees it next to the code.
    // (One short line: the claims only. Each one's line and full reason are in --json.)
    const notes = assumesLine(this.assumptions);
    const body = this.lines.length ? this.lines : ['  Give nothing'];
    return {
      lines: [...head, ...receive, ...notes, ...body],
      info: { name: f.name, coreName: name, line: f.line, exact: this.notTranslated.length === 0, notTranslated: this.notTranslated, assumptions: this.assumptions, inputs: params.map((p) => ({ name: p.name, type: p.type ?? null, ...(p.label !== undefined ? { label: p.label } : {}) })), ...(sig?.property ? { property: true } : {}), returns: this.ownInfo.get(f.name)?.returns ?? null, returnType: this.ownInfo.get(f.name)?.returnType ?? null, ...(m ? { object: { cls: m.cls, method: m.name, fields: [...m.fields] } } : {}) },
    };
  }

  /**
   * A Ruby method gives back the value of its last line. A last `x = v` is followed by `Give x`; a last call to one
   * of the file's methods becomes `Give` that call; `puts` and a while loop give nil, as Core's nothing. Anything
   * else at the end (or an if whose branches end in something other than a value) is not translated.
   */
  rubyTail(steps) {
    const last = steps.at(-1);
    if (!last) return;
    const e = last.expr;
    const why = (line) => { this.notTranslated.push({ line, code: (this.src[line - 1] ?? '').trim(), why: 'a Ruby method gives back the value of its last line, and Thunder cannot say that value here' }); };
    const endsWithValue = (ss) => { const l = (ss || []).at(-1); if (!l) return false; if (l.kind === 'return' || l.expr?.kind === 'return' || l.expr?.kind === 'throw' || l.kind === 'fail') return true; if (l.kind === 'branch' && l.expr?.kind === 'if') return endsWithValue(l.children) && (!(l.otherwise || []).length || endsWithValue(l.otherwise)); return false; };
    if (last.kind === 'return' || e?.kind === 'return' || e?.kind === 'throw' || last.kind === 'fail') return;
    if (last.kind === 'branch' && e?.kind === 'if') {
      // An if without else gives nil when its condition is false, as Core gives nothing.
      if (!endsWithValue(last.children) || ((last.otherwise || []).length && !endsWithValue(last.otherwise))) why(last.line);
      return;
    }
    if (e?.kind === 'assign' && e.op === '=' && e.target?.kind === 'name') { this.giveAfter = e.target.name; return; }
    if (e?.kind === 'call' && isName(e.callee, 'puts')) return;
    if (e?.kind === 'loop' && e.form === 'while') return;
    if (e?.kind === 'call' && e.callee?.kind === 'name' && this.own.has(e.callee.name)) { last.kind = 'return'; last.expr = { kind: 'return', value: e }; return; }
    why(last.line);
  }

  /** A name of the function, renamed where a field read inside where has the same name. */
  named(id) {
    if (this.renames.has(id) && this.locals.has(id)) { this.used.set(this.renames.get(id).toLowerCase(), id); return this.renames.get(id); }
    return super.named(id);
  }

  // ── names and blocks ──
  // Core names belong to the whole function. A name made inside a block (JavaScript let, Go :=, Rust let, a loop's
  // own name) that hides a name of an outer block would change the outer one in Core: it is not translated.

  blockOrNothing(steps, d, names = []) {
    for (const n of names) this.declare(n, 'loop');
    this.scopes.push(new Set(names));
    try { return super.blockOrNothing(steps, d); } finally { this.scopes.pop(); }
  }
  declare(name, how = 'set') {
    const outer = how === 'loop' ? this.scopes : this.scopes.slice(0, -1);
    if (outer.some((sc) => sc.has(name))) nt(`${how === 'loop' ? 'the loop makes its own' : 'this makes a new'} ${name} inside a block, hiding the ${name} outside it; Core has one ${name} for the whole function`);
    if (how !== 'loop') this.scopes.at(-1).add(name);
  }

  // ── checks written in front of a line ──

  /** A check that must hold for the line to mean the same: printed as When … Stop with, in front of the line. */
  guard(cond, says) {
    if (this.noGuard) nt(`${says}, and here the check could not be written in front of the line (${this.noGuard})`);
    if (!this.guards) nt(says);
    if (!this.guards.some((g) => g.cond === cond)) this.guards.push({ cond, says });
    else this.guards.push({ dup: true }); // so the caller's .at(-1) never marks another check
    this.guards = this.guards.filter((g) => !g.dup || g === this.guards.at(-1));
  }
  withoutGuards(why, fn) { const saved = this.noGuard; this.noGuard = this.noGuard ?? why; try { return fn(); } finally { this.noGuard = saved; } }
  /** Is this value safe to work out twice (no calls, nothing changed)? */
  pure(e) {
    if (!e || typeof e !== 'object') return true;
    // A count (len(xs), xs.len(), xs.size(), s.length()) changes nothing and gives the same answer twice.
    const count = e.kind === 'call' && !(e.args || []).length && e.callee?.kind === 'member' && ['len', 'size', 'length', 'Count'].includes(e.callee.property) && isName(e.callee.object);
    const goLen = e.kind === 'call' && this.lang === 'go' && isName(e.callee, 'len') && (e.args || []).length === 1 && isName(e.args[0]);
    const swiftDouble = e.kind === 'call' && this.lang === 'swift' && isName(e.callee, 'Double') && (e.args || []).length === 1 && this.pure(e.args[0]);
    if (count || goLen || swiftDouble) return true;
    if (e.kind === 'call' || e.kind === 'assign' || (e.kind === 'unary' && /\+\+|--/.test(e.op))) return false;
    return Object.values(e).every((v) => (Array.isArray(v) ? v.every((x) => this.pure(x)) : v && typeof v === 'object' ? this.pure(v) : true));
  }

  step(s, d) {
    const mark = this.lines.length;
    const saved = this.guards; this.guards = [];
    try { this.cstep(s, d); }
    finally {
      const g = this.guards.filter((x) => !x.dup); this.guards = saved;
      if (g.length) {
        // One check per line: every condition in one When, every reason in one Stop.
        const cond = g.length === 1 ? g[0].cond : g.map((x) => (/ or | between /.test(x.cond) ? `(${x.cond})` : x.cond)).join(' or ');
        const fits = g.filter((x) => x.fit);
        const sameFit = fits.length > 1 && fits.length === g.length && fits.every((x) => x.fit.t === fits[0].fit.t);
        const says = sameFit ? `too big for ${/^[aeiou]/i.test(fits[0].fit.t) ? 'an' : 'a'} ${fits[0].fit.t}` : [...new Set(g.map((x) => x.says))].join('; ');
        const lines = [`${'  '.repeat(d)}When ${cond}:`, `${'  '.repeat(d + 1)}Stop with ${coreText(`Line ${s.line} (${this.label}): ${says}`)}`];
        this.lines.splice(mark, 0, ...lines);
      }
    }
  }

  cstep(s, d) {
    const e = s.expr;
    if (s.kind === 'branch' && e?.kind === 'switch') return this.lang === 'rust' ? this.rustMatch(s, d) : this.cswitch(s, d);
    if (s.kind === 'branch' || e?.kind === 'if') return this.branch(s, d, false);
    if (!e) nt(`Thunder did not read the meaning of this step (${s.kind})`);
    // Rust: the last expression of a block, without a semicolon, is what the function gives back.
    // Swift: for x in xs { and for i in a..<b { (the reader keeps these lines as code).
    const sf = this.lang === 'swift' && e.kind === 'code' ? /^\s*for\s+([A-Za-z_]\w*)\s+in\s+(.+?)\s*\{\s*$/.exec(e.text ?? s.code ?? '') : null;
    if (sf) {
      const range = /^(.+?)\s*(\.\.<|\.\.\.)\s*(.+)$/.exec(sf[2]);
      if (range) {
        const [a, b] = [parseExpr(range[1], 'swift'), parseExpr(range[3], 'swift')];
        if (!a || !b) nt('the range of this loop was not read');
        return this.cloop(s, { kind: 'loop', form: 'each', targets: [{ kind: 'name', name: sf[1] }], iterable: { kind: 'binary', op: range[2] === '...' ? '..=' : '..', left: a, right: b } }, d);
      }
      const it = parseExpr(sf[2], 'swift');
      if (!it) nt('what this loop goes through was not read');
      return this.cloop(s, { kind: 'loop', form: 'each', targets: [{ kind: 'name', name: sf[1] }], iterable: it }, d);
    }
    if ((this.lang === 'rust' || this.lang === 'ruby') && s.kind === 'return' && e.kind !== 'return') return this.emit(d, `Give ${this.value(e)}`);
    if (this.lang === 'ruby' && e.kind === 'call' && e.callee?.kind === 'member' && e.callee.property === 'each' && (e.args || []).length === 1 && e.args[0].kind === 'lambda') {
      const params = e.args[0].params || [];
      if (params.length !== 1) nt('each with several block names has no Core form here');
      if (!(s.children || []).length) nt('the block of this each was not read');
      return this.cloop(s, { kind: 'loop', form: 'each', targets: [{ kind: 'name', name: typeof params[0] === 'string' ? params[0] : params[0].name }], iterable: e.callee.object }, d);
    }
    switch (e.kind) {
      case 'assign':
        if (this.lang === 'go' && e.op === '=' && e.target?.kind === 'name' && e.value?.kind === 'call' && isName(e.value.callee, 'append') && this.builtinPath(['append'])) return this.goAppend(e, d);
        return this.cassign(e, d, s);
      case 'declare': if (this.lang === 'go') return this.goDeclare(e, d); break;
      case 'unary':
        if ((e.op === '++' || e.op === '--') && isName(e.value)) { this.numeric(e.value, `${e.op} on ${e.value.name}`); this.overflow({ kind: 'binary', op: e.op === '++' ? '+' : '-', left: e.value, right: { kind: 'literal', type: 'number', value: 1, raw: '1' } }); return this.emit(d, `${e.op === '++' ? 'Increase' : 'Decrease'} ${this.named(e.value.name)} by 1`); }
        break;
      case 'return': {
        if (e.value?.kind === 'conditional') return this.choose(e.value, d, (v) => `Give ${v}`);
        if (e.value?.kind === 'sequence' || e.values) nt('giving back several values has no Core form');
        return this.emit(d, e.value ? `Give ${this.value(e.value)}` : 'Give nothing');
      }
      case 'call': {
        const path = calleePath(e.callee)?.join('.');
        if (this.lang === 'swift' && path === 'fatalError' && (e.args || []).length === 1 && this.builtinPath(['fatalError'])) return this.emit(d, `Stop with ${this.stopMessage(e.args[0])}`);
        if (this.lang === 'go' && path === 'panic' && (e.args || []).length === 1) return this.emit(d, `Stop with ${this.stopMessage(e.args[0])}`);
        return this.ccall(e, d);
      }
      case 'loop': return this.cloop(s, e, d);
      case 'throw': {
        const v = e.value;
        if (this.lang === 'ruby' && v && this.kindOf(v) === 'text') return this.emit(d, `Stop with ${this.stopMessage(v)}`);
        if (this.lang === 'ruby' && v?.kind === 'call' && isName(v.callee, 'raise') && (v.args || []).length === 2 && v.args[0].kind === 'name') return this.emit(d, `Stop with ${this.stopMessage(v.args[1])}`);
        if (this.lang === 'ruby' && v?.kind === 'call' && isName(v.callee, 'raise') && (v.args || []).length === 1 && v.args[0].kind === 'call' && (v.args[0].args || []).length === 1) return this.emit(d, `Stop with ${this.stopMessage(v.args[0].args[0])}`);
        if (v?.kind === 'call' && (v.args || []).length === 1) return this.emit(d, `Stop with ${this.stopMessage(v.args[0])}`);
        if (v?.kind === 'call' && !(v.args || []).length) return this.emit(d, `Stop with ${coreText(v.callee?.name ?? 'an error')}`);
        nt('this throw is not of the form throw new SomeError("message")');
        break;
      }
      case 'pass': return undefined;
      case 'binary':
        if (this.lang === 'ruby' && e.op === '<<' && isName(e.left)) {
          const k = this.kindOf(e.left);
          if (k !== 'list' && k != null) nt(`<< on a ${k} means something else in Ruby`);
          if (k == null) this.assume(`${this.named(e.left.name)} is a list (<< adds to its end; on text it joins)`);
          return this.emit(d, `Add ${this.value(e.right)} to ${this.named(e.left.name)}`);
        }
        break;
      default: break;
    }
    nt(`Core has no step for a ${this.label} ${e.kind === 'code' ? 'line Thunder did not read' : e.kind}${e.kind === 'try' ? ' (an error handler)' : ''} yet`);
    return undefined;
  }

  /** Something that can be set: a field, or a list position / map entry (with this language's positions). */
  place(t) {
    // Swift arrays and structs are values: var ys = xs makes a copy, so a change to ys is not seen through xs. Core's
    // lists and records are shared, so a change is printed only to a value made in this function that no other name,
    // field, or list holds.
    if (this.lang === 'swift') {
      let root = t; while (root && (root.kind === 'index' || root.kind === 'member')) root = root.object;
      const ownObject = isName(root) && this.method && root.name === this.selfName && !this.aliases().has(root.name);
      if (!ownObject && (!isName(root) || !this.madeHere.has(root.name) || this.aliases().has(root.name))) nt(`changes ${isName(root) ? root.name : 'a value'}, which in Swift is a copy (arrays and structs are values) and in Core would be shared with ${isName(root) && (this.madeHere.has(root.name) || root.name === this.selfName) ? 'the other name that holds it' : 'where it came from'}`);
    }
    if (t.kind === 'index') return noteEntry(this.value(t), this.kindOf(t.object) === 'list' && lit(t.index ?? t.key)?.type !== 'text'); // (a list position is there; a map entry may be new)
    if (t.kind === 'member') {
      const own = this.fields && isName(t.object, this.selfName);
      if (own && !this.fields.has(t.property)) nt(`sets ${t.property}, which is not a field written in ${this.method.cls} here`);
      if (own && !this.method.shared) nt(`sets a field of ${this.method.copyWhy}, so the caller's value would not change; in Core it would`);
      if (!own && (this.lang === 'java' || this.lang === 'csharp' || this.lang === 'go')) nt(`sets the field ${t.property} of an object, which Thunder does not translate from ${this.label} yet`);
      return `${this.owner(t.object)}'s ${t.property}`;
    }
    nt('only a name, a field, or a list position can be set in Core');
    return '';
  }

  stopMessage(arg) {
    const k = this.kindOf(arg);
    if (k !== 'text') nt('the error message is not text Thunder can read');
    return this.value(arg);
  }

  /** `return c ? a : b` and `x = c ? a : b`: one line in the source, a choice in Core. */
  choose(c, d, line) {
    this.emit(d, `When ${this.condition(c.test)}:`);
    const mark = this.lines.length;
    const saved = this.guards;
    this.guards = []; this.emit(d + 1, line(this.withoutGuards('it is one side of a choice', () => this.value(c.then)))); this.guards = saved;
    void mark;
    this.emit(d, 'Otherwise:');
    this.guards = []; this.emit(d + 1, line(this.withoutGuards('it is one side of a choice', () => this.value(c.else ?? c.otherwise)))); this.guards = saved;
  }

  /** The source text of the block that starts on this line, from its { to the matching }; null if not found. */
  blockSource(line) {
    const text = this.src.slice(line - 1).join('\n');
    let depth = 0, started = false, quote = null;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === '`' || (c === "'" && this.lang !== 'go')) { quote = c; continue; }
      if (c === '/' && text[i + 1] === '/') { const n = text.indexOf('\n', i); if (n < 0) return null; i = n; continue; }
      if (c === '{') { depth++; started = true; } else if (c === '}') { depth--; if (started && depth === 0) return text.slice(0, i + 1); }
    }
    return null;
  }

  /**
   * switch in Go, Java, and C#: When / Otherwise when, one case after another. Taken only when no case runs on into
   * the next: the switch has no break, continue, goto, or fallthrough (the reader does not keep break, so a Java case
   * without one could not be told apart), and every Java or C# case but the last ends in return or throw. Each case
   * is a fixed value, compared with the rules for ==; a value worked out with a call is not repeated per case.
   */
  cswitch(s, d) {
    const e = s.expr;
    if (!['go', 'java', 'csharp'].includes(this.lang)) nt('a switch has no Core form here yet');
    if (e.init) nt('a switch with a statement before its value (switch x := …; x) has no Core form here yet');
    const text = this.blockSource(s.line);
    if (text == null) nt('the end of this switch was not found');
    const bare = text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`/g, '""');
    if (/\b(break|continue|goto|fallthrough)\b/.test(bare)) nt('a switch with break, continue, goto, or fallthrough has no Core form here yet');
    if (/\bcase\b[^:\n]*\b(when|var)\b|->|=>/.test(bare)) nt('a switch on patterns (when, var, ->, =>) has no Core form here yet');
    const cases = s.children || [];
    if (!cases.length || cases.some((c) => c.expr?.kind !== 'case')) nt('a part of this switch was not read');
    const ends = (c) => { const l = (c.children || []).at(-1); return !!l && (l.kind === 'return' || l.kind === 'fail' || l.expr?.kind === 'return' || l.expr?.kind === 'throw'); };
    if (this.lang !== 'go') cases.slice(0, -1).forEach((c) => { if (!ends(c)) nt(`case on line ${c.line} does not end in return or throw, so where it goes next was not read`); });
    const subject = e.subject;
    if (subject && !this.pure(subject)) nt('a switch on a value worked out with a call (Core would work it out once per case)');
    const flat = (ps) => ps.flatMap((p) => (p?.kind === 'array' && p.form === 'tuple' ? p.items : [p]));
    const testOf = (c) => {
      const ps = flat(c.expr.patterns || []);
      if (!ps.length) nt('a case without a value was not read');
      const one = (p) => {
        if (!subject) return p;
        if (!['literal'].includes(p?.kind) && !(p?.kind === 'unary' && p.value?.kind === 'literal')) nt('a case that is not a fixed value has no Core form here yet');
        return { kind: 'compare', op: '==', left: subject, right: p, fromSwitch: true };
      };
      return ps.length === 1 ? one(ps[0]) : { kind: 'logic', op: 'or', operands: ps.map(one) };
    };
    const plain = cases.filter((c) => !c.expr.default);
    const dflt = cases.find((c) => c.expr.default);
    if (!plain.length) return this.blockOrNothing(dflt?.children || [], d);
    let chain = dflt && (dflt.children || []).length ? dflt.children : [];
    for (let i = plain.length - 1; i >= 0; i--) {
      const c = plain[i];
      const step = { kind: 'branch', line: c.line, code: c.code, expr: { kind: 'if', test: testOf(c) }, children: c.children || [], otherwise: chain, elseIf: i > 0 };
      chain = [step];
    }
    return this.branch(chain[0], d, false);
  }

  /**
   * Rust match on whole numbers, text, or yes/no: When / Otherwise when, one arm after another. Read from the source
   * (the reader keeps only the value matched). Each arm is fixed values (1 | 2, "a", 0..=9) or _ and one value, or a
   * { } holding one value. Rust checks that the arms cover every value, so the last arm is Core's Otherwise. Taken as
   * the value the function gives back (its last line, or return match), as the value of let x = match …;, or as a
   * step whose arms each call something.
   */
  rustMatch(s, d) {
    const code = this.src[s.line - 1] ?? '';
    const head = /^\s*(?:(return)\s+|let\s+(?:mut\s+)?([a-z_]\w*)\s*(?::\s*([^=]+?))?\s*=\s*)?match\s+(.+?)\s*\{\s*$/.exec(code);
    if (!head) nt('a match written this way has no Core form here yet');
    const subject = s.expr.subject;
    const again = parseExpr(head[4], 'rust');
    // A method's steps were rewritten (self → the object); the source is compared with the step as it was read.
    const asRead = (a, b) => { if (a === s) return b; if (!a || typeof a !== 'object' || !b || typeof b !== 'object') return null; for (const key of Object.keys(a)) { if (key === 'expr') continue; const x = a[key], y = b[key]; if (Array.isArray(x) && Array.isArray(y)) { for (let n = 0; n < x.length; n++) { const r = asRead(x[n], y[n]); if (r) return r; } } } return null; };
    const read = this.fn.readSteps ? asRead({ steps: this.fn.steps }, { steps: this.fn.readSteps }) : s;
    if (!subject || !again || !read || !sameTree(again, read.expr?.subject)) nt('the value this match looks at was not read whole');
    if (!this.pure(subject)) nt('a match on a value worked out with a call (Core would work it out once per arm)');
    const text = this.blockSource(s.line);
    if (text == null) nt('the end of this match was not found');
    const after = this.src.slice(s.line - 1).join('\n').slice(text.length);
    const last = this.fn.steps.at(-1) === s && d === 1;
    const ret = String(this.ownInfo.get(this.fn.name)?.returnType ?? '()').trim();
    let mode;
    if (head[1]) mode = 'give';
    else if (head[2]) { if (!/^\s*;/.test(after)) nt('let … = match without a ; after it was not read'); mode = 'set'; }
    else if (last && ret !== '()' && !/^\s*;/.test(after)) mode = 'give';
    else mode = 'do';
    // The arms: pattern => value, read with strings and nesting kept whole.
    const inner = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
    const arms = [];
    let i = 0;
    const lineAt = (k) => s.line + (text.slice(0, text.indexOf('{') + 1) + inner.slice(0, k)).split('\n').length - 1;
    const scan = (stop) => {
      let depth = 0, out = '';
      for (; i < inner.length; i++) {
        const c = inner[i];
        if (c === '"') { let j = i + 1; while (j < inner.length && inner[j] !== '"') j += inner[j] === '\\' ? 2 : 1; out += inner.slice(i, j + 1); i = j; continue; }
        if (c === '/' && inner[i + 1] === '/') { while (i < inner.length && inner[i] !== '\n') i++; continue; }
        if (depth === 0 && stop(c, i)) return out;
        if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
        out += c;
      }
      return out;
    };
    while (i < inner.length) {
      while (i < inner.length && /\s/.test(inner[i])) i++;
      if (i >= inner.length) break;
      const at = i;
      const pat = scan((c, k) => c === '=' && inner[k + 1] === '>').trim();
      if (i >= inner.length) nt('an arm of this match was not read');
      i += 2;
      while (i < inner.length && /\s/.test(inner[i])) i++;
      let body;
      if (inner[i] === '{') {
        i++;
        body = scan((c) => c === '}');
        i++;
        while (i < inner.length && /\s/.test(inner[i])) i++;
        if (inner[i] === ',') i++;
        body = body.trim();
        if (/;/.test(body.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) nt(`the arm on line ${lineAt(at)} has several steps, which Thunder does not read in a match yet`);
      } else { body = scan((c) => c === ',').trim(); i++; }
      arms.push({ pat, body, line: lineAt(at) });
    }
    if (!arms.length) nt('this match has no arms Thunder read');
    // Each pattern as a condition on the value.
    const k = this.kindOf(subject);
    const lit = (p) => {
      const n = /^-?\d+$/.test(p);
      const t = /^"(?:[^"\\]|\\.)*"$/.test(p);
      const b = /^(true|false)$/.test(p);
      const want = n ? ['int', 'untyped'] : t ? ['text'] : b ? ['bool'] : null;
      if (!want) return null;
      if (!want.includes(k)) nt(`the pattern ${p} is ${n ? 'a whole number' : t ? 'text' : 'yes/no'}, and Thunder cannot tell that ${this.safeText(subject)} is one`);
      return parseExpr(p, 'rust');
    };
    const test = (arm) => {
      if (/\bif\b/.test(arm.pat.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) nt(`the arm on line ${arm.line} has a guard (if), which Thunder does not read in a match yet`);
      const parts = arm.pat.split('|').map((p) => p.trim());
      const one = (p) => {
        const r = /^(-?\d+)\s*(\.\.=|\.\.)\s*(-?\d+)$/.exec(p);
        if (r) {
          if (!['int', 'untyped'].includes(k)) nt(`the range ${p} needs a whole number, and Thunder cannot tell that ${this.safeText(subject)} is one`);
          const lo = parseExpr(r[1], 'rust'), hi = parseExpr(r[3], 'rust');
          return { kind: 'logic', op: '&&', operands: [{ kind: 'compare', op: '>=', left: subject, right: lo }, { kind: 'compare', op: r[2] === '..=' ? '<=' : '<', left: subject, right: hi }] };
        }
        const v = lit(p);
        if (!v) nt(`the pattern ${p} has no Core form here yet (Thunder reads whole numbers, text, yes/no, ranges, and _)`);
        return { kind: 'compare', op: '==', left: subject, right: v };
      };
      if (parts.includes('_')) nt(`_ on line ${arm.line} is not the last arm`);
      return parts.length === 1 ? one(parts[0]) : { kind: 'logic', op: '||', operands: parts.map(one) };
    };
    // Each arm's value as a step.
    if (mode === 'set') { this.locals.add(head[2]); this.declare(head[2]); if (head[3]) { this.types.set(head[2], kindOfType(this.lang, head[3])); this.raw.set(head[2], head[3].trim()); } }
    const stepOf = (arm) => {
      if (mode === 'do' && (arm.body === '' || arm.body === '()')) return [];
      const v = parseExpr(arm.body, 'rust');
      if (!v) nt(`the value of the arm on line ${arm.line} was not read`);
      if (mode === 'give') return [{ kind: 'return', line: arm.line, code: arm.body, expr: { kind: 'return', value: v } }];
      if (mode === 'set') return [{ kind: 'step', line: arm.line, code: arm.body, expr: { kind: 'assign', op: '=', target: { kind: 'name', name: head[2] }, value: v, ...(head[3] ? { type: head[3].trim() } : {}) } }];
      if (v.kind !== 'call') nt(`the arm on line ${arm.line} gives a value nothing uses, which Thunder does not read in a match`);
      return [{ kind: 'step', line: arm.line, code: arm.body, expr: v }];
    };
    const lastArm = arms.at(-1);
    if (lastArm.pat !== '_') test(lastArm); // read, so an arm Core has no form for is refused
    let chain = stepOf(lastArm);
    for (let a = arms.length - 2; a >= 0; a--) {
      const arm = arms[a];
      chain = [{ kind: 'branch', line: arm.line, code: arm.pat, expr: { kind: 'if', test: test(arm) }, children: stepOf(arm), otherwise: chain, elseIf: a > 0 }];
    }
    if (arms.length === 1) return this.blockOrNothing(chain, d);
    return this.branch(chain[0], d, false);
  }

  branch(s, d, isElse) {
    const test = s.expr?.test;
    if (!test) nt('the condition of this if was not read');
    let cond = isElse ? this.withoutGuards('the condition of an else-if is worked out only when the conditions above are false', () => this.condition(test, s.line)) : this.condition(test, s.line);
    if (s.negate) cond = `not ${paren(cond)}`;
    this.emit(d, `${isElse ? 'Otherwise when' : 'When'} ${cond}:`);
    this.blockOrNothing(s.children, d + 1);
    const other = s.otherwise || [];
    if (other.length === 1 && other[0].elseIf) return this.branch(other[0], d, true);
    if (other.length) { this.emit(d, 'Otherwise:'); this.blockOrNothing(other, d + 1); }
    return undefined;
  }

  // ── statements ──
  /**
   * Go: var x T with no value gives x its zero value (0, "", false, an empty list). A slice declared this way is nil,
   * and x == nil asks that, so such a name is kept apart: Core's empty list is not nothing.
   */
  goDeclare(e, d) {
    const names = e.names || [];
    if (!names.length || !e.type) nt('a var without a type has no Core form here');
    const t = String(e.type).trim();
    const k = kindOfType('go', t);
    const zero = { int: '0', float: '0.0', text: '""', bool: 'false' }[k] ?? (k === 'list' && /^\[\]/.test(t) ? 'an empty list' : null);
    if (zero == null) nt(`the zero value of ${t} has no Core form here`);
    for (const n of names) {
      if (!/^[A-Za-z_]\w*$/.test(n)) nt('a var Thunder did not read');
      this.declare(n);
      this.locals.add(n);
      this.types.set(n, k); this.raw.set(n, t);
      if (k === 'int') this.intTypes.add(t);
      if (k === 'list') {
        const el = elemOfType('go', t); if (el) this.elems.set(n, el);
        this.madeHere.add(n); (this.goNil ??= new Set()).add(n);
        this.assume(`${coreName(n)} starts as a nil slice in Go, read as an empty list (they differ only for == nil, which is refused here, and when written as JSON)`);
      }
      this.emit(d, `Set ${this.named(n)} to ${zero}`);
    }
  }

  /**
   * Go: xs = append(xs, v) is Add v to xs, when Core's list and Go's slice cannot differ: xs was made in this function
   * and no other name, field, or list ever holds it (a slice copied to another name shares its items but not its
   * length, and append may or may not copy; in Core both names would see the new item).
   */
  goAppend(e, d) {
    const xs = e.target.name;
    const args = e.value.args || [];
    if (!isName(args[0], xs)) nt(`append to a slice other than ${xs}, kept in ${xs}, has no Core form`);
    if (args.length < 2) nt('append with nothing to add has no Core form');
    if (args.some((a) => a.kind === 'spread' || a.spread) || /\.\.\.\s*\)/.test(this.src[this.line - 1] ?? '')) nt('append(xs, ys...) has no Core form here yet');
    if (!this.madeHere.has(xs)) nt(`${xs} was not made in this function, so append may change a slice the caller also holds, or not; Core's Add always would`);
    if (this.kindOf({ kind: 'name', name: xs }) !== 'list') nt(`Thunder cannot tell that ${xs} is a slice`);
    if (this.aliases().has(xs)) nt(`${xs} is also held by another name, field, or list here; after append, Go's two slices may differ and Core's one list would not`);
    // for … range xs reads xs once, before the loop; Core's For each would see the new items and never end.
    const inLoop = (ss) => (ss || []).some((st) => (st.expr?.kind === 'loop' && isName(st.expr.iterable, xs) && JSON.stringify(st.children ?? []).includes('"append"')) || inLoop(st.children) || inLoop(st.otherwise));
    if (inLoop(this.fn.steps)) nt(`${xs} grows inside a loop over ${xs}; Go's range reads it once, and Core's For each would see the new items`);
    for (const v of args.slice(1)) this.emit(d, `Add ${this.value(v)} to ${this.named(xs)}`);
  }

  /** Names whose list (Go: slice) another name, field, or list also holds somewhere in this function (written as a value). */
  aliases() {
    if (this.aliasCache) return this.aliasCache;
    const out = new Set();
    const isAppendSelf = (a) => a?.kind === 'assign' && a.op === '=' && a.target?.kind === 'name' && a.value?.kind === 'call' && isName(a.value.callee, 'append') && isName((a.value.args || [])[0], a.target.name);
    // Every name inside v, except where it is only read: len(xs), xs[i], and the first input of append to itself.
    const held = (v) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) return v.forEach(held);
      if (v.kind === 'name') { out.add(v.name); return; }
      if (v.kind === 'call' && isName(v.callee, 'len')) return;
      if (v.kind === 'index' && isName(v.object)) { held(v.index ?? v.key); return; }
      if (v.kind === 'lambda') return held(v.body);
      for (const x of Object.values(v)) if (x && typeof x === 'object') held(x);
    };
    const scan = (x) => {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) return x.forEach(scan);
      if (x.kind === 'assign') {
        if (isAppendSelf(x)) { held(x.value.args.slice(1)); return; }
        // xs := []int{} and xs := make(…) make a new slice; any other value may share one.
        const fresh = x.value && (x.value.kind === 'array' || (x.value.kind === 'call' && isName(x.value.callee, 'make')));
        if (!fresh) { held(x.value); if (x.target?.kind === 'name' && !/^[+\-*/%&|^<>]+=$/.test(x.op ?? '=')) out.add(x.target.name); }
        return;
      }
      if (x.kind === 'array' || x.kind === 'object') { held(x.items || x.elements || x.entries); return; }
      for (const v of Object.values(x)) if (v && typeof v === 'object') scan(v);
    };
    const walk = (ss) => { for (const st of ss || []) { scan(st.expr); walk(st.children); walk(st.otherwise); } };
    walk(this.fn.steps);
    this.aliasCache = out;
    return out;
  }


  cassign(e, d) {
    const t = e.target;
    if (isName(t, '_') && this.lang === 'go') return undefined; // _ = x keeps nothing
    if (e.op === '=' || e.op === ':=') {
      if (t.kind === 'name') {
        if (e.value === undefined || e.value === null) {
          if (e.declare) this.declare(t.name);
          if (e.type) { this.types.set(t.name, kindOfType(this.lang, e.type)); this.raw.set(t.name, String(e.type).trim()); }
          if (/script$/.test(this.lang) && e.declare) return this.emit(d, `Set ${this.named(t.name)} to nothing`);
          return undefined; // int x; gives x no value yet: the line that does is translated
        }
        if (e.value.kind === 'conditional') return this.choose(e.value, d, (v) => `Set ${this.named(t.name)} to ${v}`);
        const declared = e.type ? kindOfType(this.lang, e.type) : null;
        const k = declared ?? this.kindOf(e.value);
        if (declared === 'int' && this.kindOf(e.value) === 'float') nt('a decimal put into a whole-number variable is cut, which Core cannot say');
        if (declared === 'float' && this.kindOf(e.value) === 'int' && e.value.kind === 'binary' && e.value.op === '/') nt('whole-number division put into a decimal variable: Thunder writes this only with the division on its own line');
        const v = this.value(e.value);
        if (e.declare || e.op === ':=') {
          this.declare(t.name);
          // The fixed-size type a declaration without one gets: Go's := of a number written out is an int; C# var
          // and Go := take the type of the value. (Rust works it out from later lines, so it stays unknown.)
          const it = e.type ? null : this.intType(e.value);
          if (e.type) this.raw.set(t.name, String(e.type).trim());
          else if (it === 'lit' && this.lang === 'go') this.raw.set(t.name, 'int');
          else if (it === 'lit' && this.lang === 'swift') this.raw.set(t.name, 'Int');
          else if (it && it !== 'lit' && this.lang !== 'rust') this.raw.set(t.name, it);
          else this.raw.delete(t.name);
        }
        if (e.declare || e.op === ':=' || !this.types.has(t.name)) {
          this.types.set(t.name, k === 'untyped' ? 'int' : k ?? null);
          const el = e.type ? elemOfType(this.lang, e.type) : this.elemOf(e.value);
          if (el) this.elems.set(t.name, el); else this.elems.delete(t.name);
          if (e.type && kindOfType(this.lang, e.type) === 'int') this.intTypes.add(String(e.type).trim());
          if (e.value.kind === 'array' || e.value.kind === 'list' || (e.value.kind === 'call' && /^(new|make)$/.test(e.value.new ? 'new' : calleePath(e.value.callee)?.[0] ?? ''))) this.madeHere.add(t.name);
        }
        return this.emit(d, `Set ${this.named(t.name)} to ${v}`);
      }
      return this.emit(d, `Set ${this.place(t)} to ${this.value(e.value)}`);
    }
    const op = /^([-+*/%])=$/.exec(e.op)?.[1];
    if (!op) nt(`Core has no ${e.op} yet`);
    // x op= v means x = x op v (the target is a name or a field, worked out once: it has no calls in it).
    if (!this.pure(t)) nt(`${e.op} on a place with a call in it has no Core form`);
    const whole = { kind: 'binary', op, left: t, right: e.value };
    if (op === '+' && this.kindOf(whole) !== 'text' && t.kind === 'name' && ['int', 'float', 'decimal'].includes(this.types.get(t.name)) && ['int', 'float', 'decimal'].includes(this.kindOf(e.value))) {
      if (this.types.get(t.name) === 'int' && this.kindOf(e.value) !== 'int') nt('adding a decimal to a whole-number variable cuts the result, which Core cannot say');
      this.overflow(whole);
      return this.emit(d, `Increase ${this.named(t.name)} by ${this.value(e.value)}`);
    }
    if (t.kind === 'name' && this.types.get(t.name) === 'int' && this.kindOf(e.value) === 'float') nt(`${e.op} with a decimal on a whole-number variable cuts the result, which Core cannot say`);
    const target = t.kind === 'name' ? this.named(t.name) : this.place(t);
    return this.emit(d, `Set ${target} to ${this.value(whole)}`);
  }

  ccall(e, d) {
    if (e.selfCall && e.selfOverridable) this.assume(`${this.method.self}.${e.selfCall}() is read as ${this.method.cls}'s own ${e.selfCall}; a subclass that replaces it would run its own version`);
    // Swift: a method of the same object may change it; a copy of it (or of a field) made before would keep the old
    // values in Swift and would be the same record in Core.
    if (e.selfCall && this.lang === 'swift' && this.aliases().has(this.selfName)) nt(`calls ${e.selfCall}, which may change ${this.selfName}, and a copy of ${this.selfName} or of its field is held by another name here (in Swift it keeps the old values; in Core it would change too)`);
    const path = calleePath(e.callee);
    const p = path?.join('.');
    const how = this.profile.printers[p];
    if (how && this.builtinPath(path)) {
      const args = e.args || [];
      if (how === 'format') return this.emit(d, `say ${this.rustFormat(args)}`);
      if (!args.length) nt('printing an empty line has no Core form yet');
      if (how === 'line' && args.length !== 1) nt(`${p} with several values formats them, which Core cannot say`);
      if (lit(args[0])?.type === 'text' && args[0].interpolated && this.lang !== 'ruby') nt('interpolated text ($"…") is not read here yet');
      const shown = args.map((a) => this.shown(a, p));
      if (shown.length === 1) return this.emit(d, `say ${shown[0].value}`);
      return this.emit(d, `say "${shown.map((x) => x.inText).join(' ')}"`);
    }
    // xs.add(v) (Java, C# List.Add), xs.push(v) (JavaScript): add to the end.
    if (e.callee?.kind === 'member' && ['add', 'Add', 'push'].includes(e.callee.property) && (e.args || []).length === 1) {
      const obj = e.callee.object;
      const k = this.kindOf(obj);
      if (k !== 'list' && !(k == null && this.dyn)) nt(`${e.callee.property}() on a value Thunder cannot tell is a list`);
      if (k == null) this.assume(`${this.owner(obj)} is read as a list (${e.callee.property} adds to its end)`);
      return this.emit(d, `Add ${this.value(e.args[0])} to ${this.owner(obj)}`);
    }
    if (path?.length >= 1 && this.ownTarget(path)) return this.emit(d, this.callOwn(path, e.args || []));
    // Rust: s.push_str(t) adds text to the end of s.
    if (this.lang === 'rust' && e.callee?.kind === 'member' && e.callee.property === 'push_str' && isName(e.callee.object) && (e.args || []).length === 1 && this.kindOf(e.callee.object) === 'text' && this.kindOf(e.args[0]) === 'text') {
      const n = this.named(e.callee.object.name);
      return this.emit(d, `Set ${n} to ${n} + ${paren(this.value(e.args[0]))}`);
    }
    nt(`calls ${p ?? 'a computed function'}, which Core does not know`);
    return undefined;
  }

  /** Swift "n=\\(n)": one Core text with holes; any other backslash left in the text is refused. */
  swiftText(text, item) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      if (text.startsWith('\\(', i)) {
        let depth = 1, j = i + 2;
        for (; j < text.length && depth; j++) { if (text[j] === '(') depth++; else if (text[j] === ')') depth--; }
        let ex = parseExpr(text.slice(i + 2, j - 1), 'swift');
        if (!ex) nt('a part of this text Thunder did not read');
        // In a method, a field's bare name (or self.name) inside \(…) is the object's field.
        if (this.method && isName(ex) && !this.locals.has(ex.name) && this.fields?.has(ex.name)) ex = { kind: 'member', object: { kind: 'name', name: this.selfName }, property: ex.name };
        if (this.method && ex.kind === 'member' && isName(ex.object, 'self')) ex = { ...ex, object: { kind: 'name', name: this.selfName } };
        out += this.kindOf(ex) === 'text' ? `{${this.value(ex, item)}}` : this.shown(ex, 'text with \\(…)').inText;
        i = j - 1; continue;
      }
      if (text[i] === '\\') nt('a backslash in this text was not read');
      out += this.textOf(text[i]).slice(1, -1);
    }
    return `"${out}"`;
  }

  /** Ruby "n=#{n}": one Core text with holes. Each hole is printed with to_s, so it must print as Core prints it. */
  rubyText(text, item) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      if (text.startsWith('#{', i)) {
        let depth = 1, j = i + 2;
        for (; j < text.length && depth; j++) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; }
        const ex = parseExpr(text.slice(i + 2, j - 1), 'ruby');
        if (!ex) nt('a part of this text Thunder did not read');
        out += this.kindOf(ex) === 'text' ? `{${this.value(ex, item)}}` : this.shown(ex, 'text with #{…}').inText;
        i = j - 1; continue;
      }
      out += this.textOf(text[i]).slice(1, -1);
    }
    return `"${out}"`;
  }

  /** println!/format!("{} x{}", a, b): one Core text with holes. Only plain {} is read; {:.2} and friends are refused. */
  rustFormat(args) {
    const f = args[0];
    if (lit(f)?.type !== 'text') nt('the format is not written as text here');
    const text = String(f.value);
    let out = '', k = 1;
    for (let i = 0; i < text.length; i++) {
      if (text.startsWith('{{', i)) { out += '{{'; i++; continue; }
      if (text.startsWith('}}', i)) { out += '}'; i++; continue; }
      if (text[i] === '{') {
        const close = text.indexOf('}', i);
        const spec = text.slice(i + 1, close);
        if (close < 0 || spec !== '') nt(`the format {${spec}} has no Core form yet (only {} is read)`);
        if (k >= args.length) nt('the format has more {} than values');
        out += this.shown(args[k++], 'println!').inText; i = close; continue;
      }
      out += this.textOf(text[i]).slice(1, -1);
    }
    if (k !== args.length) nt('the format has fewer {} than values');
    return `"${out}"`;
  }

  /** A printed value: its Core form, and how it goes into text. Core prints yes/no as yes, and decimals without .0. */
  shown(a, how) {
    const k = this.kindOf(a);
    if (k === 'bool') nt(`${how} prints a ${this.label === 'C#' ? 'bool as True' : 'yes/no value as true'}, and Core prints yes/no as yes`);
    if (k === 'float' && !['javascript', 'typescript', 'rust'].includes(this.lang)) nt(`${how} prints decimals its own way (${this.lang === 'go' ? '1e+06' : '2.0'}), which Core prints differently`);
    if (k === 'decimal') nt(`${how} prints a decimal with its trailing zeros, and Core without`);
    if (k === 'list' || k === 'map' || k === 'object') nt(`${how} prints a ${k} its own way, which Core prints differently`);
    if (k == null) {
      if (!this.dyn) nt(`Thunder cannot tell what kind of value ${how} prints here, and each kind is printed differently`);
      if (this.lang === 'ruby') nt(`Thunder cannot tell what kind of value ${how} prints here (Ruby prints 3.0 where Core prints 3, and true, nil and lists its own way)`);
      this.assume(this.lang === 'ruby' ? `${this.value(a)} is text or a whole number when printed (Ruby prints true, nil, lists and 3.0 its own way)` : `${this.value(a)} is text or a number when printed (JavaScript prints true/false and lists its own way)`);
    }
    if (k === 'null') nt(`${how} prints nothing its own way`);
    if (k === 'float') this.assume(`a number is printed with its exact decimal digits (${this.label} prints binary floats, so 0.1 + 0.2 shows 0.30000000000000004)`);
    const v = this.value(a);
    // A text written out goes in as it is (through value(), so Swift \(…) and Ruby #{…} holes are read, not copied).
    return { value: v, inText: lit(a)?.type === 'text' ? v.slice(1, -1) : `{${v}}` };
  }

  cloop(s, e, d) {
    if (s.otherwise?.length) nt('this loop has an else part, which Core cannot say');
    const code = (s.code || this.src[(s.line ?? 1) - 1] || '');
    if (e.form === 'while') {
      if (/^\s*do\b/.test(code)) nt('a do-while loop has no Core form yet');
      this.emit(d, `Repeat while ${this.withoutGuards('a loop condition is worked out again on every round', () => this.condition(e.test ?? e.condition, s.line))}:`);
      return this.blockOrNothing(s.children, d + 1);
    }
    if (e.form === 'each' && (this.lang === 'rust' || this.lang === 'swift') && e.iterable?.kind === 'binary' && (e.iterable.op === '..' || e.iterable.op === '..=') && (e.targets || []).length === 1 && isName(e.targets[0])) {
      const { left, right, op } = e.iterable;
      this.locals.add(e.targets[0].name);
      for (const x of [left, right]) if (!['int', 'untyped'].includes(this.kindOf(x))) nt('a range whose ends Thunder cannot tell are whole numbers');
      this.types.set(e.targets[0].name, 'int');
      this.emit(d, `For each ${this.named(e.targets[0].name)} from ${this.value(left)} to ${op === '..=' ? this.value(right) : this.minusOne(right)}:`);
      return this.blockOrNothing(s.children, d + 1, [e.targets[0].name]);
    }
    if (e.form === 'each' && this.lang === 'rust' && e.iterable?.kind === 'call' && e.iterable.callee?.kind === 'member' && e.iterable.callee.property === 'iter' && !(e.iterable.args || []).length) {
      return this.cloop(s, { ...e, iterable: e.iterable.callee.object }, d);
    }
    if (e.form === 'each') {
      if (/script$/.test(this.lang) && /\bfor\s*\(\s*(?:const|let|var)?\s*[\w$]+\s+in\b/.test(code)) nt('for…in goes through the names of an object\'s fields, which Core says differently');
      if (/script$/.test(this.lang) && /\bfor\s+await\b/.test(code)) nt('for await waits for each value, which Core cannot say');
      let targets = e.targets || [];
      if (this.lang === 'go') {
        if (targets.length === 2 && isName(targets[0], '_')) targets = [targets[1]];
        else if (targets.length === 2) nt('a range loop that uses the position (counted from 0) has no Core form here yet');
        else if (targets.length === 1) nt('a range loop over one name goes through the positions (from 0), which Core says differently');
        const k = this.kindOf(e.iterable);
        if (k === 'text') nt('range over text goes through Unicode code points with their byte positions, which Core says differently');
        if (k === 'map') nt('range over a map goes in an order Go chooses at random, which Core cannot say');
        if (k !== 'list') nt('Thunder cannot tell what this range loop goes through');
      }
      if (targets.length !== 1 || !isName(targets[0])) nt('a loop that unpacks several names has no Core form here');
      this.locals.add(targets[0].name);
      const k = this.kindOf(e.iterable);
      if (k === 'map') nt('going through a map in this language gives its entries in an order Core does not promise');
      if (k === 'text' && this.lang !== 'go') nt('going through text letter by letter: Core does it differently for letters outside the basic set');
      const over = this.value(e.iterable);
      const el = this.elemOf(e.iterable);
      this.types.set(targets[0].name, el ?? (e.type ? kindOfType(this.lang, e.type) : null));
      const rawEl = isName(e.iterable) ? /^(?:List|ArrayList|IList|Vec|&\[|\[)<?(.+?)>?\]?$/.exec(this.raw.get(e.iterable.name) ?? '')?.[1] ?? /^(.+)\[\]$/.exec(this.raw.get(e.iterable.name) ?? '')?.[1] : null;
      if (rawEl) this.raw.set(targets[0].name, rawEl); else this.raw.delete(targets[0].name);
      if (k == null) this.assume(`${over} is read as a list`);
      this.emit(d, `For each ${this.named(targets[0].name)} in ${over}:`);
      return this.blockOrNothing(s.children, d + 1, [targets[0].name]);
    }
    if (e.form === 'for') return this.countLoop(s, e, d);
    nt(`Core has no ${e.form} loop`);
    return undefined;
  }

  /** for (int i = A; i < B; i++): "For each i from A to B - 1", when nothing in the loop changes i or B. */
  countLoop(s, e, d) {
    const init = e.init, test = e.test, up = e.update;
    const i = init?.target?.kind === 'name' ? init.target.name : null;
    if (!i || !(init.declare || init.op === ':=')) nt('a counting loop whose counter is not made by the loop has no Core form (the counter is used after the loop)');
    if (!test || test.kind !== 'compare' || !isName(test.left, i) || !['<', '<='].includes(test.op)) nt('only a loop that counts up while i < n or i <= n has a Core form');
    const step1 = (up?.kind === 'unary' && up.op === '++' && isName(up.value, i)) || (up?.kind === 'assign' && up.op === '+=' && isName(up.target, i) && lit(up.value)?.type === 'number' && Number(up.value.value) === 1);
    if (!step1) nt('only a loop that adds 1 each round has a Core form');
    // A count is worked out again every round in the source, and once in Core: the same while nothing in the loop
    // changes what it counts (checked below). len(xs), xs.size() and xs.length() are counts.
    const countCall = (x) => x?.kind === 'call' && ((x.callee?.kind === 'name' && x.callee.name === 'len' && this.lang === 'go' && (x.args || []).length === 1 && isName(x.args[0])) || (x.callee?.kind === 'member' && ['size', 'length'].includes(x.callee.property) && this.lang === 'java' && !(x.args || []).length && isName(x.callee.object)));
    const endPure = (x) => countCall(x) || (x && typeof x === 'object' && x.kind !== 'call' && Object.values(x).every((v) => (Array.isArray(v) ? v.every(endPure) : v && typeof v === 'object' ? endPure(v) : true)));
    if (!endPure(test.right)) nt('the end of this loop has a call in it, which runs again every round');
    // Nothing inside may change the counter or what the end is worked out from.
    const names = new Set([i]);
    const ends = new Set();
    const used = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(used); if (x.kind === 'name') ends.add(x.name); for (const v of Object.values(x)) if (v && typeof v === 'object') used(v); };
    used(test.right);
    const changes = [];
    const scan = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(scan); if (x.kind === 'assign') { let t = x.target; while (t && (t.kind === 'member' || t.kind === 'index')) t = t.object; if (t?.kind === 'name') changes.push(t.name); } if (x.kind === 'unary' && /\+\+|--/.test(x.op) && isName(x.value)) changes.push(x.value.name); if (x.kind === 'call' && x.callee?.kind === 'member') { let t = x.callee.object; while (t && (t.kind === 'member' || t.kind === 'index')) t = t.object; if (t?.kind === 'name' && ends.has(t.name)) changes.push(t.name); } for (const v of Object.values(x)) if (v && typeof v === 'object') scan(v); };
    const walk = (ss) => { for (const st of ss || []) { scan(st.expr); walk(st.children); walk(st.otherwise); } };
    walk(s.children);
    const hit = changes.find((n) => names.has(n) || ends.has(n));
    if (hit) nt(`the loop changes ${hit}, which decides how many rounds it runs`);
    const from = this.value(init.value);
    if (!['int', 'float', 'untyped'].includes(this.kindOf(init.value)) || (this.lang !== 'javascript' && this.lang !== 'typescript' && this.kindOf(init.value) !== 'int' && this.kindOf(init.value) !== 'untyped')) nt('the counter does not start at a whole number Thunder can tell');
    if (/script$/.test(this.lang) && !(lit(init.value)?.type === 'number' && Number.isInteger(Number(init.value.value)))) nt('the counter does not start at a whole number Thunder can tell');
    const endKind = this.kindOf(test.right);
    if (endKind !== 'int' && endKind !== 'untyped' && !(/script$/.test(this.lang) && endKind === 'float' && this.wholeCount(test.right))) nt('the end of this loop is not a whole number Thunder can tell');
    const end = test.op === '<=' ? this.value(test.right) : this.minusOne(test.right);
    this.types.set(i, 'int');
    this.emit(d, `For each ${this.named(i)} from ${from} to ${end}:`);
    return this.blockOrNothing(s.children, d + 1, [i]);
  }
  /** A JavaScript count that is whole: a whole literal, or a .length. */
  wholeCount(x) { return (lit(x)?.type === 'number' && Number.isInteger(Number(x.value))) || (x.kind === 'member' && x.property === 'length'); }
  minusOne(x) { return lit(x)?.type === 'number' && Number.isInteger(Number(x.value)) ? String(Number(x.value) - 1) : `${paren(this.value(x))} - 1`; }

  // ── values ──

  /** What kind of value this is, as far as the source says (see kindOfType). */
  kindOf(e) {
    if (!e) return null;
    switch (e.kind) {
      case 'literal':
        if (e.type === 'number') return this.lang === 'go' && /^\d+$/.test(String(e.raw ?? e.value)) ? 'untyped' : this.profile.numLit(String(e.raw ?? e.value));
        return { text: 'text', bool: 'bool', null: 'null' }[e.type] ?? null;
      case 'template': return 'text';
      case 'name':
        if (this.itemCtx && e.name === this.itemCtx.name) return this.itemCtx.elem?.kind ?? null;
        if (this.varies?.has(e.name)) return null;
        if (this.locals.has(e.name)) return this.types.get(e.name) ?? null;
        if (this.moduleKinds.has(e.name)) return this.moduleKinds.get(e.name);
        if (this.profile.nullNames.includes(e.name)) return 'null';
        return null;
      case 'binary': {
        const a = this.kindOf(e.left), b = this.kindOf(e.right);
        const num = (k) => ['int', 'float', 'decimal', 'untyped'].includes(k);
        if (e.op === '+' && (a === 'text' || b === 'text')) return 'text';
        if (!['+', '-', '*', '/', '%'].includes(e.op)) return null;
        if (!num(a) || !num(b)) return null;
        if (a === 'untyped' && b === 'untyped') return 'untyped';
        if ([a, b].includes('float')) return 'float';
        if ([a, b].includes('decimal')) return 'decimal';
        return 'int';
      }
      case 'unary': return e.op === '-' || (e.op === '*' && this.lang === 'rust') ? this.kindOf(e.value ?? e.operand) : e.op === '!' ? 'bool' : null;
      case 'not': case 'compare': case 'logic': return 'bool';
      case 'cast': return kindOfType(this.lang, e.type);
      case 'array': case 'list': return 'list';
      case 'index': return this.elemOf(e.object);
      case 'member':
        if (this.itemCtx && isName(e.object, this.itemCtx.name) && !PLAIN_KINDS.includes(this.itemCtx.elem?.kind)) { const t = this.itemCtx.elem?.fields?.get(e.property); return t ? kindOfType(this.lang, t) : null; }
        if (this.fields && isName(e.object, this.selfName) && this.fields.has(e.property)) return kindOfType(this.lang, this.fields.get(e.property));
        { const cf = this.classFieldsOf(e.object); if (cf?.has(e.property)) return kindOfType(this.lang, cf.get(e.property)); }
        if (this.lang === 'ruby') return this.rubyKind(e.object, e.property);
        if (e.property === 'length' && /script$|java/.test(this.lang)) return /script$/.test(this.lang) ? 'float' : 'int';
        if ((e.property === 'Length' || e.property === 'Count') && this.lang === 'csharp') return 'int';
        if (this.lang === 'swift' && e.property === 'count') return 'int';
        if (this.lang === 'swift' && e.property === 'isEmpty') return 'bool';
        return null;
      case 'call': {
        const path = calleePath(e.callee);
        if (path?.length === 1 && this.ownTarget(path)) return this.ownInfo.get(path[0])?.returns ?? null;
        if (path?.length === 2 && this.ownTarget(path)) return this.ownInfo.get(path[1])?.returns ?? null;
        if (this.lang === 'csharp' && path?.length === 2 && /^(string|String)$/.test(path[0]) && /^IsNullOr(Empty|WhiteSpace)$/.test(path[1])) return 'bool';
        if (this.lang === 'rust' && e.callee?.kind === 'member' && /^is_(none|some)$/.test(e.callee.property)) return 'bool';
        if (this.itemAccessor(e)) { const t = this.itemCtx.elem.fields?.get(e.callee.property); return t ? kindOfType(this.lang, t) : null; }
        const sh = this.listShape(e);
        if (sh) return { where: 'list', from: 'list', copy: 'list', collect: 'list', stream: 'list', any: 'bool', all: 'bool', none: 'bool', count: 'int', first: this.elemInfo(sh.obj).kind, find: this.elemInfo(sh.obj).kind, ...(['sum', 'max', 'min'].includes(sh.op) ? { [sh.op]: this.listSumKind(sh) } : {}) }[sh.op] ?? null;
        const m = e.callee?.kind === 'member' ? e.callee.property : path?.at(-1);
        if (this.lang === 'go' && path?.join('.') === 'len') return 'int';
        if (this.lang === 'go' && path?.join('.') === 'make' && /^\[\]/.test(e.args?.[0]?.name ?? '')) return 'list';
        if (this.lang === 'ruby' && e.callee?.kind === 'member') return this.rubyKind(e.callee.object, m);
        if (this.lang === 'swift' && /^(uppercased|lowercased)$/.test(m)) return 'text';
        if (this.lang === 'swift' && path?.join('.') === 'Double' && (e.args || []).length === 1 && this.kindOf(e.args[0]) === 'int') return 'float';
        if (this.lang === 'swift' && /^(hasPrefix|hasSuffix|contains)$/.test(m)) return 'bool';
        if (this.lang === 'rust') {
          if (path?.join('.') === 'vec!') return 'list';
          if (path?.join('.') === 'format!' || path?.join('.') === 'String.from' || m === 'to_string' || m === 'to_uppercase' || m === 'to_lowercase' || m === 'trim') return 'text';
          if (m === 'len') return 'int';
          if (/^(starts_with|ends_with|contains|is_empty)$/.test(m)) return 'bool';
          if (/^(abs|max|min)$/.test(m) && e.callee?.kind === 'member') return this.kindOf(e.callee.object);
        }
        if (['length', 'size'].includes(m) && this.lang === 'java') return 'int';
        if (m === 'get' && this.lang === 'java' && e.callee?.kind === 'member' && this.kindOf(e.callee.object) === 'list') return this.elemOf(e.callee.object);
        if (/^(toUpperCase|toLowerCase|trim|ToUpper|ToLower|Trim|ToUpper|ToLower|TrimSpace)$/.test(m)) return 'text';
        if (/^(equals|startsWith|endsWith|contains|includes|isEmpty|StartsWith|EndsWith|Contains|HasPrefix|HasSuffix)$/.test(m)) return 'bool';
        if (/^(max|min|abs|Max|Min|Abs)$/.test(m)) { const ks = (e.args || []).map((a) => this.kindOf(a)); return ks.every((k) => k === ks[0]) ? ks[0] : null; }
        return null;
      }
      default: return null;
    }
  }
  rubyKind(obj, m) {
    if (['length', 'size', 'count'].includes(m)) return 'int';
    if (/\?$/.test(m)) return 'bool';
    if (['upcase', 'downcase', 'strip', 'to_s'].includes(m)) return 'text';
    if (m === 'round') return 'int';
    if (m === 'abs') return this.kindOf(obj);
    if (['max', 'min', 'first', 'last'].includes(m)) return this.elemOf(obj);
    return null;
  }

  elemOf(e) {
    if (!e) return null;
    if (e.kind === 'member' && this.fields && isName(e.object, this.selfName) && this.fields.has(e.property)) return elemOfType(this.lang, this.fields.get(e.property));
    if (e.kind === 'name' && this.locals.has(e.name)) return this.elems.get(e.name) ?? null;
    if (e.kind === 'array' || e.kind === 'list') { const ks = (e.items || e.elements || []).map((x) => this.kindOf(x)); return ks.length && ks.every((k) => k === ks[0]) ? ks[0] : (e.type ? elemOfType(this.lang, e.type) : null); }
    if (e.kind === 'call') { const path = calleePath(e.callee); if (path && this.ownTarget(path)) return this.ownInfo.get(path.at(-1))?.returnsElem ?? null; }
    if (e.kind === 'call' && ['where', 'from', 'copy', 'collect', 'stream'].includes(this.listShape(e)?.op)) return this.elemInfo(e).kind;
    if (e.kind === 'call' && this.lang === 'go' && isName(e.callee, 'make') && e.args?.[0]?.type) return elemOfType('go', e.args[0].name);
    return null;
  }
  /** A value that is already a condition in Core words (… is empty, … is nothing): used as one without "is true". */
  checkValue(e, text) { (this.checks ??= new WeakSet()).add(e); return text; }
  /** The type a name or one of the object's fields was written with, if any. */
  rawTypeOf(e) {
    if (isName(e) && this.locals.has(e.name)) return this.raw.get(e.name) ?? null;
    if (e?.kind === 'member' && this.fields && isName(e.object, this.selfName)) return this.fields.get(e.property) ?? null;
    return null;
  }
  /** The kind of a sum, largest, or smallest: the kind of what is added (C# Sum of ints is an int). */
  listSumKind(sh) {
    const elem = this.elemInfo(sh.obj);
    if (!sh.lambda) return elem.kind;
    const f = this.lambdaFieldName(sh.lambda, elem);
    const t = f && elem.fields?.get(f);
    return t ? kindOfType(this.lang, t) : null;
  }
  /** Inside where (Java): item.price() of a record of this file reads its field. */
  itemAccessor(e) { return !!(this.itemCtx && this.lang === 'java' && this.itemCtx.elem?.record && e?.kind === 'call' && !(e.args || []).length && e.callee?.kind === 'member' && isName(e.callee.object, this.itemCtx.name)); }

  numeric(e, what) {
    const k = this.kindOf(e);
    if (!['int', 'float', 'decimal', 'untyped'].includes(k) && !(k == null && this.dyn)) nt(`Thunder cannot tell that ${what} works on a number`);
  }

  /** Whole numbers of a fixed size wrap (or stop) past their limit; Core's have none. Written down, not checked. */
  /** The fixed-size type of a whole-number value ('int', 'i64', …), 'lit' for a number written out, or null. */
  intType(e) {
    const ranges = INT_RANGES[this.lang];
    if (!ranges || !e) return null;
    const norm = (t) => {
      if (!t) return null;
      let x = String(t).trim().replace(/^&(?:'\w+\s+)?(?:mut\s+)?/, '');
      x = ({ Integer: 'int', Long: 'long', Short: 'short', Byte: 'byte', Int32: 'int', Int64: 'long', Int16: 'short' })[x] ?? x;
      return ranges[x] ? x : null;
    };
    switch (e.kind) {
      case 'literal': return e.type === 'number' && /^\d+$/.test(String(e.raw ?? e.value)) ? 'lit' : null;
      case 'name': return this.locals.has(e.name) ? norm(this.raw.get(e.name)) : null;
      case 'member': return this.fields && isName(e.object, this.selfName) && this.fields.has(e.property) ? norm(this.fields.get(e.property)) : null;
      case 'unary': return e.op === '-' ? this.intType(e.value ?? e.operand) : null;
      case 'binary': {
        if (!['+', '-', '*', '/', '%'].includes(e.op)) return null;
        const a = this.intType(e.left), b = this.intType(e.right);
        if (a === 'lit') return b === 'lit' ? null : b;
        if (b === 'lit') return a;
        if (!a || !b) return null;
        if (a === b) return a;
        if ((this.lang === 'java' || this.lang === 'csharp') && RANK[a] && RANK[b] && !/^u/.test(a) && !/^u/.test(b)) return [a, b, 'int'].sort((x, y) => RANK[y] - RANK[x])[0];
        return null;
      }
      case 'member': return (e.property === 'count' && this.lang === 'swift') || (e.property === 'length' && this.lang === 'java') || ((e.property === 'Length' || e.property === 'Count') && this.lang === 'csharp') ? 'int' : null;
      case 'call': {
        const path = calleePath(e.callee);
        if (path && this.ownTarget(path)) return norm(this.ownInfo.get(this.ownTarget(path))?.returnType);
        const m = e.callee?.kind === 'member' ? e.callee.property : null;
        if (this.lang === 'go' && isName(e.callee, 'len')) return 'int';
        if (this.lang === 'rust' && m === 'len') return 'usize';
        if (this.lang === 'java' && (m === 'size' || m === 'length')) return 'int';
        if (this.listShape(e)?.op === 'count') return this.lang === 'java' ? 'long' : 'int';
        if (this.lang === 'java' && m === 'get' && isName(e.callee.object)) return norm(/<(.+)>$/.exec(this.raw.get(e.callee.object.name) ?? '')?.[1]);
        return null;
      }
      case 'index': {
        if (!isName(e.object)) return null;
        const r = String(this.raw.get(e.object.name) ?? '').replace(/^&(?:'\w+\s+)?(?:mut\s+)?/, '');
        return norm(/^(.+)\[\]$/.exec(r)?.[1] ?? /^\[\](.+)$/.exec(r)?.[1] ?? /^\[([^;\]]+)\]$/.exec(r)?.[1] ?? /^(?:Vec|List)<(.+)>$/.exec(r)?.[1]);
      }
      default: return null;
    }
  }

  /**
   * A + - * on fixed-size whole numbers: when the type is known and the parts can be worked out twice, a check in
   * front of the line stops where the answer would not fit (there it wraps around or stops). Otherwise it is written
   * down as an assumption.
   */
  /** A whole-number division's answer must fit its type too (only the smallest value divided by -1 does not). */
  overflowText(e, text) {
    const t = this.intType(e);
    const range = t && t !== 'lit' ? INT_RANGES[this.lang][t] : null;
    if (!range) return;
    if (!(this.pure(e) && this.guards && !this.noGuard)) { this.assume(`${text} fits in its whole-number type (the smallest value divided by -1 does not)`); return; }
    const lo = `smallest ${t}`, hi = `largest ${t}`;
    this.limits.set(lo, String(range[0])); this.limits.set(hi, String(range[1]));
    // (Short: the check above it already names the sum. Core stops where the original would wrap or stop.)
    this.guard(`${text} is not between ${lo} and ${hi}`, `too big for ${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${t}`);
  }

  /** C#'s decimal stops past about 7.9 × 10^28; Core's decimals have no such limit. */
  decimalLimit() {
    if (this.saidDecimal) return;
    this.saidDecimal = true;
    this.assume('decimal answers stay within C#\'s decimal: at most 79228162514264337593543950335 and 28 digits (C# stops past the limit and rounds past the digits; Core\'s decimals do neither)');
  }

  overflow(e) {
    if (this.dyn) return; // JavaScript numbers are floats; Ruby's whole numbers have no limit, as Core's
    if (this.lang === 'csharp' && this.kindOf(e) === 'decimal' && e.kind === 'binary' && ['+', '-', '*'].includes(e.op)) { this.decimalLimit(); return; }
    if (this.kindOf(e) !== 'int' && this.kindOf(e) !== 'untyped') return;
    if (e.kind === 'binary' && ['+', '-', '*'].includes(e.op)) {
      const t = this.intType(e);
      const range = t && t !== 'lit' ? INT_RANGES[this.lang][t] : null;
      if (range && this.pure(e) && this.guards && !this.noGuard) {
        const text = `${paren(this.value(e.left))} ${e.op} ${paren(this.value(e.right))}`;
        const lowOk = e.op === '+' && /^u/.test(t) === false && false;
        void lowOk;
        const lo = `smallest ${t}`, hi = `largest ${t}`;
        this.limits.set(lo, String(range[0])); this.limits.set(hi, String(range[1]));
        this.guard(`${text} is not between ${lo} and ${hi}`, `too big for ${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${t}`);
        this.guards.at(-1).fit ??= { text, t };
        return;
      }
    }
    if (this.saidOverflow) return;
    this.saidOverflow = true;
    const sizes = [...new Set([...this.intTypes].map((t) => (this.lang === 'go' && t === 'int' ? INT_RANGE.int64 : INT_RANGE[t])).filter(Boolean))];
    const range = sizes.length ? sizes.join(' or ') : 'its whole-number type';
    this.assume(`whole-number arithmetic stays within ${range} (${this.label} ${this.lang === 'go' || this.lang === 'java' || this.lang === 'csharp' ? 'wraps around' : 'stops'} past that; Core's whole numbers have no limit)`);
  }

  condition(e, line, item = null) {
    if (e?.kind === 'unary' && e.op === '!') return `not ${paren(this.condition(e.value ?? e.operand, line, item))}`;
    const k = this.kindOf(e);
    if (k === 'bool') {
      const v = this.value(e, item);
      if (this.checks?.has(e)) return v;
      // (Known to be yes/no: said as itself, `When account can withdraw`, not `When (…) is true`.)
      return v;
    }
    if (!this.dyn) {
      if (k == null) return `${paren(this.value(e, item))} is true`; // the language only allows yes/no here
      nt(`a ${k} used as a condition`);
    }
    const v = this.value(e, item);
    this.assumptions.push({ line: line ?? this.line ?? null, says: `${v} is read as yes/no (${this.label} would also accept other values here); Core stops with an error if it is not yes/no` });
    return `${paren(v)} is true`;
  }

  value(e, item = null) {
    if (!e) nt('a value Thunder did not read');
    switch (e.kind) {
      case 'literal':
        if (e.type === 'number') { const raw = String(e.raw ?? e.value); if (!/^-?\d+(\.\d+)?$/.test(raw)) nt(`the number ${raw} has no Core form`); return raw; }
        if (e.type === 'text') {
          if (e.interpolated && this.lang === 'ruby') return this.rubyText(String(e.value), item);
          if (this.lang === 'swift' && String(e.value).includes('\\')) return this.swiftText(String(e.value), item);
          if (e.interpolated || e.raw?.startsWith?.('$')) nt('interpolated text ($"…") is not read here yet');
          if (e.char || /^'.'$/.test(e.raw ?? '') && !/script$/.test(this.lang)) nt('a single character is not text in this language');
          return this.textOf(e.value);
        }
        if (e.type === 'null') {
          if (/script$/.test(this.lang)) nt('JavaScript has two empty values (null and undefined) and Core has one');
          return 'nothing';
        }
        return super.value(e, item);
      case 'name':
        if (this.itemCtx && e.name === this.itemCtx.name) return this.itemSelf();
        // Inside where, a name Core does not know as a value here would be read as each item's field.
        if (this.itemCtx && !this.locals.has(e.name) && !this.moduleNames.has(e.name) && !this.profile.nullNames.includes(e.name)) nt(`uses ${e.name}, which is not a value written in this function or file, and inside where Core would read it as each item's field`);
        if (this.profile.nullNames.includes(e.name) && !this.locals.has(e.name)) { if (e.name === 'undefined') nt('JavaScript has two empty values (null and undefined) and Core has one'); return 'nothing'; }
        if (this.own.has(e.name) && !this.locals.has(e.name)) nt(`passes the function ${e.name} itself as a value; in Core, writing a function's name calls it`);
        return this.named(e.name);
      case 'unary':
        if (e.op === '!') return `not ${paren(this.condition(e.value ?? e.operand, null, item))}`;
        if (e.op === '-') { this.numeric(e.value ?? e.operand, 'minus'); return `-${paren(this.value(e.value ?? e.operand, item))}`; }
        if (e.op === '*' && this.lang === 'rust') return this.value(e.value ?? e.operand, item); // *x reads the value x refers to
        if (e.op === '&' && this.lang === 'rust') return this.value(e.value ?? e.operand, item); // &x lends x, the value is the same
        nt(`Core has no ${e.op} here`);
        break;
      case 'not': return `not ${paren(this.condition(e.value ?? e.operand ?? e.expr, null, item))}`;
      case 'binary': return this.binary(e, item);
      case 'compare': return this.ccompare(e, item);
      case 'logic': {
        const ops = e.operands || [];
        if (ops.length < 2) nt('a logic expression Thunder did not read');
        if (!['and', 'or', '&&', '||'].includes(e.op)) nt(`Core has no ${e.op}`);
        const and = e.op === 'and' || e.op === '&&';
        return ops.map((x, i) => {
          const t = i === 0 ? this.condition(x, null, item) : this.withoutGuards(`the right side of ${and ? '&&' : '||'} is worked out only when needed`, () => this.condition(x, null, item));
          return x.kind === 'logic' && x.op !== e.op ? `(${t})` : t;
        }).join(and ? ' and ' : ' or ');
      }
      case 'conditional': nt('a ? b : c inside a larger value has no Core form yet (Thunder writes it when it is the whole value of a return or a set)'); break;
      case 'member': {
        if (this.itemCtx && isName(e.object, this.itemCtx.name) && !PLAIN_KINDS.includes(this.itemCtx.elem?.kind)) return this.itemField(e.property);
        if (this.lang === 'ruby') return this.rubyMethod(e.object, e.property, [], item);
        if (e.property === 'length' && (this.lang === 'java' || /script$/.test(this.lang))) {
          const k = this.kindOf(e.object);
          if (k === 'list' || (k == null && /script$/.test(this.lang))) { if (k == null) this.assume(`${this.owner(e.object, item)} is read as a list, or as text of letters from the basic set (.length is its count; ${this.label} counts text in UTF-16 units)`); return `the count of ${paren(this.owner(e.object, item))}`; }
          if (k === 'text') { this.assumeUnits(e.object); return `the length of ${paren(this.owner(e.object, item))}`; }
          nt('.length of a value Thunder cannot tell is a list or text');
        }
        if (this.lang === 'swift' && (e.property === 'count' || e.property === 'isEmpty')) {
          const k = this.kindOf(e.object);
          if (k !== 'list' && k !== 'text') nt(`.${e.property} of a value Thunder cannot tell is a list or text`);
          if (e.property === 'isEmpty') return `${paren(this.owner(e.object, item))} is empty`;
          if (k === 'text') this.assume(`${this.owner(e.object, item)} holds letters that are one character each (Swift counts letters as people see them, so é written as e + ´ is one; Core counts characters)`);
          return `the count of ${paren(this.owner(e.object, item))}`;
        }
        if (this.lang === 'csharp' && (e.property === 'Length' || e.property === 'Count')) {
          const k = this.kindOf(e.object);
          if (k === 'list') return `the count of ${paren(this.owner(e.object, item))}`;
          if (k === 'text' && e.property === 'Length') { this.assumeUnits(e.object); return `the length of ${paren(this.owner(e.object, item))}`; }
          nt(`.${e.property} of a value Thunder cannot tell is a list or text`);
        }
        const k = this.kindOf(e.object);
        if (k === 'text' || k === 'list' || k === 'int' || k === 'float') nt(`.${e.property} of a ${k} has no Core form`);
        const own = this.fields && isName(e.object, this.selfName);
        if (own && !this.fields.has(e.property)) nt(`reads ${e.property}, which is not a field written in ${this.method.cls} here`);
        if (e.object?.kind === 'call') nt(`reads ${e.property} of a value worked out on the same line, and Core reads a field only from a name (set the value to a name first)`);
        const known = !own && this.classFieldsOf(e.object);
        if (known && !known.has(e.property)) nt(`reads ${e.property}, which is not a field written in its class here`);
        if (!own && !known && (this.lang === 'java' || this.lang === 'csharp')) nt(`reads the field ${e.property} of an object, which Thunder does not translate from ${this.label} yet`);
        return super.value(e, item);
      }
      case 'index': {
        const k = this.kindOf(e.object);
        const key = e.index ?? e.key;
        if (k === 'text') nt('a letter of text by position: Core counts letters differently for letters outside the basic set');
        if (k === 'map') return `${this.owner(e.object, item)} at ${paren(this.value(key, item))}`;
        if (k !== 'list' && !(k == null && this.dyn)) nt('Thunder cannot tell whether this is a list position (counted from 0) or a map key');
        if (this.lang === 'ruby' && lit(key)?.type === 'number' && Number(key.value) < 0) nt('a position below 0 counts from the end in Ruby, which Core says differently');
        if (lit(key)?.type === 'text') { if (k === 'list') nt('a text key on a list'); return `${this.owner(e.object, item)} at ${paren(this.value(key, item))}`; }
        if (k == null) this.assume(`${this.owner(e.object, item)} is read as a list, so position 0 is Core's position 1`);
        if (lit(key)?.type === 'number' && /^\d+$/.test(String(key.raw ?? key.value))) return `${this.owner(e.object, item)} at ${Number(key.value) + 1}`;
        const ik = this.kindOf(key);
        if (!['int', 'untyped'].includes(ik) && !(this.dyn && (ik == null || ik === 'float'))) nt('a position that is not a whole number Thunder can tell');
        if (this.dyn) {
          if (!this.pure(key)) nt('a position worked out with a call (it would be checked twice)');
          this.guard(`${paren(this.value(key, item))} is less than 0`, `position ${this.value(key, item)} is below 0 (${this.lang === 'ruby' ? 'counted from the end' : 'undefined'} in ${this.label})`);
        }
        return `${this.owner(e.object, item)} at (${this.value(key, item)} + 1)`;
      }
      case 'call': return this.ccallValue(e, item);
      case 'array': case 'list': {
        if (e.new && this.lang === 'java' && !(e.items || e.elements || []).length) nt('a new array of a size is filled with zeros, which Core says differently');
        return `[${(e.items || e.elements || []).map((x) => this.itemValue(x, item)).join(', ')}]`;
      }
      case 'object':
        if (!/script$/.test(this.lang)) nt('an object written here has no Core form');
        if ((e.entries || []).length) nt('an object written with fields has no Core form here yet');
        return 'an empty map';
      case 'template': {
        if (!/script$/.test(this.lang)) nt(`${this.label} formatted text has no Core form here yet`);
        for (const p of e.parts || []) if (typeof p !== 'string') { const x = p.expr ?? p; this.shown(x, 'a template'); }
        return super.value(e, item);
      }
      case 'lambda': nt('a function written as a value (a lambda) has no Core form here'); break;
      case 'cast': {
        const from = this.kindOf(e.value), to = kindOfType(this.lang, e.type);
        if (from === 'int' && to === 'float') return this.value(e.value, item); // a whole number as a decimal: the same value
        if (from === 'int' && to === 'int') { this.assume(`${this.safeText(e.value)} fits in ${e.type} (as cuts it to fit; Core keeps every digit)`); return this.value(e.value, item); }
        nt(`${e.form ?? 'as'} ${e.type} from ${from ?? 'a value Thunder cannot tell'} changes the value (it may cut or round), which Core cannot say`);
        break;
      }
      default: break;
    }
    nt(`Core has no form for a ${this.label} ${e.kind}`);
    return '';
  }

  assumeUnits(obj) {
    const unit = this.lang === 'go' || this.lang === 'rust' ? 'bytes' : 'UTF-16 units';
    this.assume(`${this.value(obj)} holds only letters of the basic set (${this.label} counts ${unit}; Core counts letters)`);
  }

  binary(e, item) {
    if (this.lang === 'ruby') return this.rubyBinary(e, item);
    const a = this.kindOf(e.left), b = this.kindOf(e.right);
    const whole = (k) => k === 'int' || k === 'untyped';
    const js = /script$/.test(this.lang);
    if (e.op === '+' && (a === 'text' || b === 'text')) return this.joinText(e, item);
    if (!['+', '-', '*', '/', '%'].includes(e.op)) nt(`Core has no ${e.op} operator`);
    if (!js) for (const [x, k] of [[e.left, a], [e.right, b]]) if (!['int', 'float', 'decimal', 'untyped'].includes(k)) nt(`Thunder cannot tell that ${this.safeText(x)} is a number here`);
    if ((a === 'decimal') !== (b === 'decimal') && !whole(a) && !whole(b)) nt('C# decimal mixed with double has no single meaning');
    if (js && e.op === '+' && (a == null || b == null)) this.assume(`${this.safeText(e.left)} + ${this.safeText(e.right)} adds numbers or joins text of the same kind; Core stops if one is text and the other a number (${this.label} would join them)`);
    const L = paren(this.value(e.left, item)), R = paren(this.value(e.right, item));
    if (e.op === '/' && whole(a) && whole(b) && !js) {
      // Whole-number division drops the remainder, toward zero: Core says exactly that, for every sign.
      const text = `${L} / ${R} without the remainder`;
      // The one answer that does not fit: the smallest value divided by -1 (it wraps around or stops there).
      if (!(lit(e.right)?.type === 'number' && Number(e.right.value) !== -1)) this.overflowText(e, text);
      return text;
    }
    if (e.op === '%') {
      if ((a === 'float' || b === 'float') && !js) nt('% on decimals has no Core form yet');
      // The remainder takes the sign of the left value here, and Core's mod the sign of the divisor: the same for a ≥ 0, b > 0.
      this.signs(e, L, R, 'takes a remainder with %, which has the sign of the left value (Core\'s mod has the sign of the divisor)');
      return `${L} mod ${R}`;
    }
    if (e.op === '/' && (a === 'float' || b === 'float' || js)) {
      if (!js && whole(a) && whole(b)) nt('division');
      // Core divides exactly; a binary float rounds. Dividing by zero stops in Core and gives Infinity in Go (float)/JavaScript.
      this.zero(e.right, R);
    }
    this.overflow(e);
    return `${L} ${e.op} ${R}`;
  }
  /** Ruby: + joins or adds (and stops on mixed kinds, as Core does); / rounds down for whole numbers; % is Core's mod. */
  rubyBinary(e, item) {
    const a = this.kindOf(e.left), b = this.kindOf(e.right);
    if (!['+', '-', '*', '/', '%'].includes(e.op)) nt(`Core has no ${e.op} operator here`);
    const textOrList = (k) => k === 'text' || k === 'list';
    if (e.op !== '+' && (textOrList(a) || textOrList(b))) nt(`${e.op} on text or a list means something else in Ruby (repeat, format, or difference)`);
    if (e.op !== '+' && (a == null || b == null)) this.assume(`${this.safeText(e.left)} and ${this.safeText(e.right)} are numbers (${e.op} on text or lists means something else in Ruby)`);
    const L = paren(this.value(e.left, item)), R = paren(this.value(e.right, item));
    if (e.op === '/') {
      // Whole numbers: Ruby rounds down (-7 / 2 is -4), as Core's "rounded down" does.
      if (a === 'int' && b === 'int') return `${L} / ${R} rounded down`;
      if ((a === 'float' && ['int', 'float'].includes(b)) || (b === 'float' && ['int', 'float'].includes(a))) { this.zero(e.right, R); return `${L} / ${R}`; }
      nt("Ruby's / rounds down for whole numbers and divides exactly for decimals, and Thunder cannot tell which these are");
    }
    if (e.op === '%') return `${L} mod ${R}`; // Ruby's % and Core's mod both take the sign of the divisor
    return `${L} ${e.op} ${R}`;
  }

  /** A check in front of the line that left ≥ 0 and right > 0 (written only where the source does not already say so). */
  signs(e, L, R, what) {
    const nonNeg = (x) => lit(x)?.type === 'number';
    const positive = (x) => lit(x)?.type === 'number' && Number(x.value) > 0;
    const conds = [], wants = [];
    if (!nonNeg(e.left)) { if (!this.pure(e.left)) nt(`${what}, and the value has a call in it, so Thunder cannot check its sign first`); conds.push(`${L} is negative`); wants.push(`${this.safeText(e.left)} is not negative`); }
    if (!positive(e.right)) { if (!this.pure(e.right)) nt(`${what}, and the divisor has a call in it, so Thunder cannot check its sign first`); conds.push(`${R} is at most 0`); wants.push(`${this.safeText(e.right)} is more than 0`); }
    // One check for both signs: the two languages agree only when the value is not negative and the divisor is above 0.
    // (Short: the When above it names the signs. `wants` is what the two agree on.)
    void wants;
    if (conds.length) this.guard(conds.join(' or '), `% and Core's mod differ for these signs`);
  }
  zero(x, R) {
    if (lit(x)?.type === 'number' && Number(x.value) !== 0) return;
    if (/script$/.test(this.lang) && this.wholeCount(x)) return;
    if (this.lang === 'java' || this.lang === 'csharp') return; // a double divided by zero gives Infinity there: guard below
    if (!this.pure(x)) nt('divides by a value with a call in it, which Thunder cannot check for zero first');
    this.guard(`${R} is 0`, `${this.safeText(x)} is 0 (${this.label} would give Infinity or NaN)`);
  }
  safeText(x) { try { return this.value(x); } catch { return 'this value'; } }

  /** "Total: " + n: text joined in the source, one Core text with holes. Every other side must print as Core prints it. */
  joinText(e, item) {
    const parts = [];
    const flat = (x) => {
      if (x.kind === 'binary' && x.op === '+' && this.kindOf(x) === 'text') { flat(x.left); flat(x.right); return; }
      parts.push(x);
    };
    flat(e);
    return `"${parts.map((p) => (lit(p)?.type === 'text' ? this.value(p, item).slice(1, -1) : (this.kindOf(p) === 'text' ? `{${this.value(p, item)}}` : this.shown(p, 'joining text').inText))).join('')}"`;
  }

  ccompare(e, item) {
    if (e.chain || e.comparators) nt('a chained comparison has no Core form');
    const op = e.op;
    const a = this.kindOf(e.left), b = this.kindOf(e.right);
    const isNull = (x) => lit(x)?.type === 'null' || (x?.kind === 'name' && this.profile.nullNames.includes(x.name) && !this.locals.has(x.name));
    if (isNull(e.right) || isNull(e.left)) {
      const other = isNull(e.right) ? e.left : e.right;
      if (/script$/.test(this.lang) && (op === '===' || op === '!==')) nt('=== null tells null from undefined, and Core has one empty value');
      if (this.lang === 'go' && isName(other) && this.goNil?.has(other.name)) nt(`${other.name} was declared with var, so it starts as a nil slice; == nil asks that, and Core's empty list is not nothing`);
      if (!['==', '!=', '===', '!=='].includes(op)) nt(`${op} with null has no Core form`);
      return `${paren(this.value(other, item))} ${op.startsWith('!') ? 'is not' : 'is'} nothing`;
    }
    const words = { '==': 'is', '!=': 'is not', '===': 'is', '!==': 'is not', '>=': 'is at least', '<=': 'is at most', '>': 'is more than', '<': 'is less than' }[op];
    if (!words) nt(`Core has no ${op} comparison`);
    if (/script$/.test(this.lang) && (op === '===' || op === '!==')) {
      if ([a, b].some((k) => ['list', 'map', 'object'].includes(k))) nt(`${op} on a list or an object asks whether they are the same one, and Core compares what is in them`);
      if (a == null && b == null) this.assume(`${this.safeText(e.left)} and ${this.safeText(e.right)} are numbers, text, or yes/no (${op} on lists and objects asks whether they are the same one; Core compares what is in them)`);
    }
    if (/script$/.test(this.lang) && (op === '==' || op === '!=')) {
      if (!(a && a === b && ['float', 'text', 'bool'].includes(a))) nt(`${op} converts values of different kinds before comparing; Thunder writes === only`);
    }
    if (!this.dyn && (op === '==' || op === '!=')) {
      const prim = (k) => ['int', 'float', 'decimal', 'untyped', 'bool'].includes(k);
      const text = (k) => k === 'text';
      const boxed = (x) => this.lang === 'java' && ((x?.kind === 'name' && /^(Integer|Long|Short|Byte|Double|Float|Boolean|Character)$/.test((this.itemCtx && x.name === this.itemCtx.name ? this.itemCtx.elem?.raw : this.raw.get(x.name)) ?? '')) || (x?.kind === 'call' && x.callee?.kind === 'member' && x.callee.property === 'get'));
      if (boxed(e.left) && boxed(e.right)) nt('== on two boxed numbers (Integer, Long, …) in Java asks whether they are the same object, which depends on the value (-128 to 127 are shared)');
      if (this.lang === 'java' && (text(a) || text(b)) && !e.fromSwitch) nt('== on two Strings in Java asks whether they are the same object, not the same text (equals asks that)');
      if (this.lang === 'java' && e.fromSwitch && (text(a) || text(b))) this.assume(`${this.safeText(e.left)} is not null (a Java switch on a null String stops; Core goes on to the next case)`);
      if (!((prim(a) && prim(b)) || (text(a) && text(b) && (this.lang !== 'java' || e.fromSwitch)))) nt(`${op} on values Thunder cannot tell are numbers${this.lang === 'java' ? '' : ' or text'} (on objects it asks whether they are the same object)`);
      if (this.lang === 'swift' && text(a) && text(b)) this.assume(`${this.safeText(e.left)} and ${this.safeText(e.right)} are compared letter by letter (Swift's == also counts é and e + ´ as the same text; Core does not)`);
      if ((a === 'float' || b === 'float')) this.assume('a binary float is compared as its exact decimal (0.1 + 0.2 == 0.3 is false there and true in Core)');
    }
    if (['<', '>', '<=', '>='].includes(op)) {
      const ok = (k) => ['int', 'float', 'decimal', 'untyped'].includes(k);
      if (!(ok(a) && ok(b)) && !(this.dyn && (a == null || b == null || ok(a) || ok(b)) && a !== 'text' && b !== 'text')) nt(`${op} on values Thunder cannot tell are numbers`);
      if ((this.lang === 'ruby' ? a == null && b == null : a == null || b == null) && this.dyn) this.assume(`${this.safeText(e.left)} and ${this.safeText(e.right)} are numbers when compared with ${op}`);
    }
    return `${paren(this.value(e.left, item))} ${words} ${paren(this.value(e.right, item))}`;
  }

  /** Does this name still mean the language's own (System, Math, console, fmt), here? */
  builtinPath(path) { return !this.locals.has(path[0]) && !this.own.has(path[0]); }

  /** total(a) or Pricing.total(a) (Java/C#: the class written in this file) → the Core function. */
  ownTarget(path) {
    if (path.length === 1) return this.own.has(path[0]) && !this.locals.has(path[0]) ? path[0] : null;
    if (path.length === 2 && (this.lang === 'java' || this.lang === 'csharp') && this.own.has(path[1]) && this.src.some((l) => new RegExp(`\\bclass\\s+${path[0]}\\b`).test(l))) return path[1];
    return null;
  }
  callOwn(path, args, item = null) {
    const f = this.ownTarget(path);
    if (this.lang === 'swift') args = args.map((a) => (a.kind === 'named' ? a.value : a)); // labels are written in order
    const name = this.own.get(f);
    if (!args.length) return name;
    const vs = args.map((a) => paren(this.value(a, item)));
    return `${name} with ${vs.length === 1 ? vs[0] : `${vs.slice(0, -1).join(', ')} and ${vs.at(-1)}`}`;
  }

  /** Swift's own: max, min, abs, and the String and Array members Core has. */
  swiftCall(e, path, args, item) {
    const p = path?.join('.');
    const nums = args.every((a) => ['int', 'float'].includes(this.kindOf(a))) && args.every((a) => this.kindOf(a) === this.kindOf(args[0]));
    // Double(n) of a whole number is the same value as a decimal.
    if (p === 'Double' && args.length === 1 && this.kindOf(args[0]) === 'int' && this.builtinPath(path)) return this.value(args[0], item);
    if ((p === 'max' || p === 'min') && args.length >= 2 && nums && this.builtinPath(path)) return `the ${p === 'max' ? 'largest' : 'smallest'} of [${args.map((a) => this.itemValue(a, item)).join(', ')}]`;
    if (p === 'abs' && args.length === 1 && nums && this.builtinPath(path)) return `the absolute value of ${paren(this.value(args[0], item))}`;
    if (e.callee?.kind !== 'member') return null;
    const m = e.callee.property, obj = e.callee.object, k = this.kindOf(obj);
    const O = () => paren(this.owner(obj, item));
    if (k === 'text') {
      if (m === 'uppercased' && !args.length) { this.assume(`uppercased follows the same rules (Swift's can change the number of letters, as ß → SS; Core may not)`); return `the uppercase of ${O()}`; }
      if (m === 'lowercased' && !args.length) return `the lowercase of ${O()}`;
      if ((m === 'hasPrefix' || m === 'hasSuffix') && args.length === 1 && this.kindOf(args[0]) === 'text') return `${O()} ${m === 'hasPrefix' ? 'starts' : 'ends'} with ${paren(this.value(args[0], item))}`;
      if (m === 'contains' && args.length === 1 && this.kindOf(args[0]) === 'text') return `${O()} contains ${paren(this.value(args[0], item))}`;
    }
    if (k === 'list' && m === 'contains' && args.length === 1 && args[0].kind !== 'named') return `${paren(this.value(args[0], item))} is in ${O()}`;
    return null;
  }

  /** Rust's own: vec![…], format!(…), String::from, to_string, len, and the text and number methods Core has. */
  rustCall(e, path, args, item) {
    const p = path?.join('.');
    if (p === 'vec!' && this.builtinPath(path)) { if (e.form && e.form !== 'macro[]') nt('vec![value; count] has no Core form yet'); return `[${args.map((x) => this.itemValue(x, item)).join(', ')}]`; }
    if (p === 'format!' && this.builtinPath(path)) return this.rustFormat(args);
    if (p === 'String.from' && args.length === 1 && this.kindOf(args[0]) === 'text') return this.value(args[0], item);
    if (e.callee?.kind !== 'member' || path?.length === 2 && path[0] === 'String') return null;
    const m = e.callee.property, obj = e.callee.object, k = this.kindOf(obj);
    const O = () => paren(this.owner(obj, item));
    if (m === 'to_string' && !args.length) { if (k === 'text') return this.value(obj, item); if (k === 'int') return `"{${this.value(obj, item)}}"`; nt('to_string of a value Thunder cannot tell is text or a whole number'); }
    if (m === 'len' && !args.length) { if (k === 'list') return `the count of ${O()}`; if (k === 'text') { this.assumeUnits(obj); return `the length of ${O()}`; } nt('len of a value Thunder cannot tell is a list or text'); }
    if (m === 'is_empty' && !args.length && (k === 'list' || k === 'text')) return `${O()} is empty`;
    if (k === 'text') {
      if (m === 'to_uppercase' && !args.length) return `the uppercase of ${O()}`;
      if (m === 'to_lowercase' && !args.length) return `the lowercase of ${O()}`;
      if (m === 'trim' && !args.length) { this.assume(`Rust's trim() and Core's trimmed remove the same spaces at either end (they differ only for unusual space characters)`); return `the trimmed of ${O()}`; }
      if (m === 'starts_with' && args.length === 1 && this.kindOf(args[0]) === 'text') return `${O()} starts with ${paren(this.value(args[0], item))}`;
      if (m === 'ends_with' && args.length === 1 && this.kindOf(args[0]) === 'text') return `${O()} ends with ${paren(this.value(args[0], item))}`;
      if (m === 'contains' && args.length === 1 && this.kindOf(args[0]) === 'text') return `${O()} contains ${paren(this.value(args[0], item))}`;
    }
    if (['int', 'float'].includes(k)) {
      if (m === 'abs' && !args.length) return `the absolute value of ${O()}`;
      if ((m === 'max' || m === 'min') && args.length === 1 && this.kindOf(args[0]) === k) return `the ${m === 'max' ? 'largest' : 'smallest'} of [${this.itemValue(obj, item)}, ${this.itemValue(args[0], item)}]`;
    }
    if (k === 'list' && m === 'contains' && args.length === 1) return `${paren(this.value(args[0], item))} is in ${O()}`;
    return null;
  }

  /** Ruby's own methods (with or without parentheses) that Core has: count, text, numbers, lists. */
  rubyMethod(obj, m, args, item) {
    const k = this.kindOf(obj);
    const O = () => paren(this.owner(obj, item));
    const A = (i) => paren(this.value(args[i], item));
    const may = (kinds, what) => { if (k == null) this.assume(`${this.owner(obj, item)} is ${what} (.${m} is a ${what} method; Core stops if it is not)`); else if (!kinds.includes(k)) nt(`.${m} on a ${k} has no Core form`); };
    if (!args.length) {
      if (['length', 'size', 'count'].includes(m)) { if (k == null) this.assume(`${this.owner(obj, item)} is a list or text (Ruby and Core both count letters)`); else if (!['list', 'text'].includes(k)) nt(`.${m} on a ${k}`); return `the count of ${O()}`; }
      if (m === 'empty?') { may(['list', 'text'], 'list or text'); return `${O()} is empty`; }
      if (m === 'nil?') return `${O()} is nothing`;
      if (m === 'upcase') { may(['text'], 'text'); this.assume(`upcase follows the same rules (Ruby's upcase can change the number of letters, as ß → SS; Core may not)`); return `the uppercase of ${O()}`; }
      if (m === 'downcase') { may(['text'], 'text'); return `the lowercase of ${O()}`; }
      if (m === 'strip') { may(['text'], 'text'); this.assume(`Ruby's strip and Core's trimmed remove the same spaces at either end (Ruby also removes a NUL character)`); return `the trimmed of ${O()}`; }
      if (m === 'abs') { may(['int', 'float'], 'number'); return `the absolute value of ${O()}`; }
      if (m === 'round') { may(['int', 'float'], 'number'); return `round ${O()}`; } // both round halves away from zero
      if (m === 'even?' || m === 'odd?') { may(['int'], 'whole number'); return `${paren(`${O()} mod 2`)} is ${m === 'even?' ? 0 : 1}`; }
      if (m === 'to_s') { if (k === 'text') return this.value(obj, item); if (k === 'int') return `"{${this.value(obj, item)}}"`; nt('to_s of a value Thunder cannot tell is text or a whole number'); }
      if (['max', 'min', 'sum', 'first', 'last'].includes(m)) {
        may(['list'], 'list');
        if (m !== 'sum') this.assume(`${this.owner(obj, item)} is not empty (Ruby gives nil for an empty list; Core stops)`);
        return `the ${{ max: 'largest', min: 'smallest', sum: 'sum', first: 'first', last: 'last' }[m]} of ${O()}`;
      }
    }
    if (args.length === 1) {
      if (m === 'start_with?') { may(['text'], 'text'); return `${O()} starts with ${A(0)}`; }
      if (m === 'end_with?') { may(['text'], 'text'); return `${O()} ends with ${A(0)}`; }
      if (m === 'include?') { may(['list', 'text'], 'list or text'); return `${A(0)} is in ${O()}`; }
    }
    nt(`calls .${m}${args.length ? '(…)' : ''}, which Core does not know (in Ruby, any name after a dot is a method)`);
    return '';
  }

  // ── lists with a small function: filter / Where, map / Select, some / Any, every / All, find / First, count ──
  // xs.filter(x => x.price > 10) is "xs where price is more than 10": inside where, a bare name is each item's field.
  // Printed only when that reading is exact: the small function has one input, its body is one value, it reads only
  // fields of that input (each a plain name that is no other name of the function), and nothing in it needs a check.

  /** The shape of a list call, read from the tree only: { op, obj, lambda } or null. */
  listShape(e) {
    if (e?.kind !== 'call' || e.callee?.kind !== 'member') return null;
    const ops = LIST_OPS[this.lang];
    const op = ops?.[e.callee.property];
    if (!op) return null;
    const args = e.args || [];
    const lam = args[0]?.kind === 'lambda' ? args[0] : null;
    if (['where', 'from', 'all', 'none', 'find'].includes(op) || (op === 'any' && /script$/.test(this.lang))) return args.length === 1 && lam ? { op, obj: e.callee.object, lambda: lam } : null;
    // xs.reduce((total, x) => total + x.price, 0): the sum of each item's price, from 0.
    if (op === 'sum' && /script$/.test(this.lang)) {
      const ps = (lam?.params || []).map((p) => String(typeof p === 'string' ? p : p?.name ?? '').trim());
      const b = lam?.body;
      if (args.length !== 2 || ps.length !== 2 || !(lit(args[1])?.type === 'number' && Number(args[1].value) === 0) || b?.kind !== 'binary' || b.op !== '+' || !isName(b.left, ps[0])) return null;
      const uses = (x) => (!x || typeof x !== 'object' ? false : isName(x, ps[0]) || Object.values(x).some((v) => (Array.isArray(v) ? v.some(uses) : uses(v))));
      if (uses(b.right)) return null;
      return { op, obj: e.callee.object, lambda: { kind: 'lambda', params: [ps[1]], body: b.right } };
    }
    if (['any', 'count', 'first', 'sum', 'max', 'min'].includes(op)) return args.length === 0 || (args.length === 1 && lam) ? { op, obj: e.callee.object, lambda: lam } : null;
    if (op === 'collect') { const a = args[0]; return args.length === 1 && a?.kind === 'call' && !(a.args || []).length && calleePath(a.callee)?.join('.') === 'Collectors.toList' ? { op, obj: e.callee.object } : null; }
    return args.length === 0 ? { op, obj: e.callee.object } : null; // stream, copy (ToList, ToArray, toList)
  }

  /** What the items of a list are: their kind, and their fields when a class or record of this file says. */
  elemInfo(e) {
    const sh = this.listShape(e);
    // Core still knows what the items are after where, and after a stream or a copy of a list worked out here.
    if (sh && ['where', 'copy', 'collect', 'stream'].includes(sh.op)) { const inner = this.elemInfo(sh.obj); return { ...inner, coreTyped: inner.coreTyped && (sh.op === 'where' || sh.op === 'stream' || !!this.listShape(sh.obj)) }; }
    if (sh?.op === 'from') {
      const inner = this.elemInfo(sh.obj);
      const f = this.lambdaFieldName(sh.lambda, inner);
      const t = f && inner.fields?.get(f);
      return { kind: t ? kindOfType(this.lang, t) : null, fields: t ? this.recordFields(elemTypeName(this.lang, t) ?? t) : null, coreTyped: false };
    }
    let raw = null;
    if (isName(e) && this.locals.has(e.name)) raw = this.raw.get(e.name) ?? null;
    else if (e?.kind === 'member' && this.fields && isName(e.object, this.selfName)) raw = this.fields.get(e.property) ?? null;
    const cls = raw ? elemTypeName(this.lang, raw) : null;
    const fields = cls ? this.recordFields(cls) : null;
    return { kind: this.elemOf(e), raw: cls, fields, record: cls ? !!this.javaRecords?.has(cls) : false, coreTyped: isName(e) && !!this.coreLists?.has(e.name) };
  }

  /** The fields of a class, struct, or record written in this file (Java, C#), name → written type; null if none. */
  recordFields(cls) {
    if (!cls || !/^[A-Za-z_]\w*$/.test(cls) || !(this.lang === 'java' || this.lang === 'csharp')) return null;
    this.recordCache ??= new Map();
    if (this.recordCache.has(cls)) return this.recordCache.get(cls);
    let out = null;
    const i = this.src.findIndex((l) => new RegExp(`\\b(class|record|struct)\\s+${cls}\\b`).test(l));
    if (i >= 0) {
      const pos = new RegExp(`\\brecord\\s+(?:struct\\s+|class\\s+)?${cls}\\s*\\(([^)]*)\\)`).exec(this.src[i]);
      if (pos) {
        out = new Map();
        for (const p of splitTop(pos[1])) { const m = /^(?:final\s+)?(.+?)\s+([A-Za-z_]\w*)$/.exec(p); if (!m) { out = null; break; } out.set(m[2], m[1].trim()); }
        // Its body ({ … } after the list): an accessor or property written again for a field, or a constructor that
        // changes the values (Java's compact one, P { … }), makes the stored value differ from what is read. Refused.
        if (out) {
          let body = this.src[i].slice(pos.index + pos[0].length), depth = 0, k = i, started = false;
          const text = [];
          for (;;) {
            for (const ch of body) { if (ch === '{') { depth++; started = true; } else if (ch === '}') depth--; }
            text.push(body);
            if ((started && depth <= 0) || /^\s*;/.test(body) || k + 1 >= this.src.length || (!started && /;\s*$/.test(body))) break;
            body = this.src[++k];
          }
          const t = text.join('\n');
          for (const f of out.keys()) if (new RegExp(`\\b${f}\\s*(\\(\\s*\\)\\s*\\{|\\{|=>)`).test(t)) { out = null; break; }
          if (out && new RegExp(`\\b${cls}\\s*(\\{|\\()`).test(t)) out = null;
        }
        if (out && this.lang === 'java') (this.javaRecords ??= new Set()).add(cls);
      } else if (!/\b(extends|implements)\b|:\s*\w/.test(this.src[i].replace(new RegExp(`^.*\\b${cls}\\b`), ''))) {
        const cind = indentOf(this.src[i]);
        let end = i + 1; while (end < this.src.length && !(this.src[end].trim() && indentOf(this.src[end]) <= cind && /^\s*}/.test(this.src[end]))) end++;
        const inner = this.src.slice(i + 1, end).find((l) => l.trim() && !/^\s*(\/\/|\/\*|\*|[{}]\s*$)/.test(l));
        if (inner) out = fieldsIn(this.lang, this.src, i + 1, end, indentOf(inner)).fields;
      }
    }
    this.recordCache.set(cls, out);
    return out;
  }

  /**
   * Java, C#: the stored fields of the class a value is an object of, when a class of this file says (a name declared
   * with that class, or the item First gives back); null otherwise. Its fields are read as Core reads a record's.
   */
  classFieldsOf(e) {
    if (!(this.lang === 'java' || this.lang === 'csharp') || !e) return null;
    if (isName(e) && this.locals.has(e.name) && !(this.fields && e.name === this.selfName)) { const t = this.raw.get(e.name); return t && /^[A-Za-z_]\w*$/.test(t) ? this.recordFields(t) : null; }
    const sh = this.listShape(e);
    if (sh && (sh.op === 'first' || sh.op === 'find')) return this.elemInfo(sh.obj).fields;
    return null;
  }

  /** The one input of a small function, by name. */
  lambdaParam(lam) {
    const ps = lam.params || [];
    if (ps.length !== 1) nt('a small function with other than one input has no Core form inside where');
    const p = String(typeof ps[0] === 'string' ? ps[0] : ps[0]?.name ?? '').trim().replace(/^\((.*)\)$/, '$1').trim();
    const m = /script$/.test(this.lang) ? /^([A-Za-z_$][\w$]*)(?:\s*:\s*.+)?$/.exec(p) : /^(?:(?:final\s+)?[\w<>[\].?]+\s+)?([A-Za-z_]\w*)$/.exec(p);
    if (!m) nt(`the input of this small function (${p}) has a form Core does not have`);
    if (lam.async || lam.generator) nt('an async small function has no Core form');
    if (!lam.body || lam.body.kind === 'block') nt('a small function written with { } (several steps) has no Core form inside where yet');
    return m[1];
  }
  /** x => x.name: the field name, or null when the body is anything else. */
  lambdaFieldName(lam, elem) {
    const ps = lam?.params || [];
    if (ps.length !== 1 || !lam.body) return null;
    let p; try { p = this.lambdaParam(lam); } catch { return null; }
    const b = lam.body;
    if (b.kind === 'member' && isName(b.object, p)) return b.property;
    if (this.lang === 'java' && elem?.record && b.kind === 'call' && !(b.args || []).length && b.callee?.kind === 'member' && isName(b.callee.object, p)) return b.callee.property;
    return null;
  }

  /** Work out fn with the small function's input as "each item"; afterwards no field read may be another name. */
  withItem(lam, elem, fn) {
    if (this.itemCtx) nt('a small function inside another one has no Core form here yet');
    const name = this.lambdaParam(lam);
    // Calls to the file's own functions could print or change something; where works every item out.
    const own = (x) => { if (!x || typeof x !== 'object') return false; if (x.kind === 'call') { const p = calleePath(x.callee); if (x.selfCall || (p && this.ownTarget(p))) return true; } return Object.values(x).some((v) => (Array.isArray(v) ? v.some(own) : own(v))); };
    if (own(lam.body)) nt('the small function calls a function of this file, which where would run for every item');
    this.itemCtx = { name, elem, used: new Set() };
    try {
      const out = this.withoutGuards('it is worked out once for each item, inside where', fn);
      const taken = new Set(['it', ...[...this.locals].map((n) => (this.renames.get(n) ?? coreName(n)).toLowerCase()), ...[...this.moduleNames.keys()].map((n) => coreName(n).toLowerCase()), ...[...this.own.values()].map((n) => String(n).toLowerCase()), ...this.fnNames]);
      for (const f of this.itemCtx.used) {
        if (!taken.has(f.toLowerCase())) continue;
        // An input or a name set in this function: called "wanted …" in Core, as Core's own advice for this says (TC219).
        const mine = [...this.locals].find((n) => coreName(n).toLowerCase() === f.toLowerCase() && !this.renames.has(n));
        const to = mine ? `wanted ${coreName(mine)}` : null;
        if (mine && /^[A-Za-z]+( [A-Za-z]+)*$/.test(to) && !taken.has(to.toLowerCase()) && !this.locals.has(to)) throw new Rename(mine, to);
        nt(`each item's ${f} has the name of another value here, and inside where Core would read that value instead`);
      }
      return out;
    } finally { this.itemCtx = null; }
  }
  /** A field of each item, inside where: written as its bare name. */
  itemField(f) {
    const ctx = this.itemCtx;
    if (ctx.elem?.fields && !ctx.elem.fields.has(f)) nt(`reads ${f}, which is not a field written in the item's class here`);
    if (!ctx.elem?.fields && !this.dyn) nt(`reads ${f} of each item, and Thunder cannot tell what the items are (their class is not written in this file)`);
    if (['int', 'float', 'decimal', 'text', 'bool'].includes(ctx.elem?.kind)) nt(`reads .${f} of a ${ctx.elem.kind}, which has no Core form`);
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(f) || coreName(f) !== f) nt(`the field name ${f} has no plain Core form inside where`);
    ctx.used.add(f);
    return f;
  }
  /** The item itself, inside where: Core's "it", when Core knows the items are numbers, text, or yes/no. */
  itemSelf() {
    const ctx = this.itemCtx;
    if (!ctx.elem?.coreTyped || !['int', 'float', 'decimal', 'text', 'bool'].includes(ctx.elem.kind)) nt('the item itself is used here, and Core says that ("it") only for a list whose items it knows are numbers, text, or yes/no');
    if (this.locals.has('it')) nt('the item itself is used here, and "it" is already a name of this function');
    return 'it';
  }

  /** A list made from another: { text, elem, lazy } (lazy: a C# query or Java stream not yet worked out), or null. */
  seq(e, item) {
    const sh = this.listShape(e);
    if (sh && ['where', 'from', 'copy', 'collect', 'stream'].includes(sh.op)) {
      const b = this.seq(sh.obj, item);
      if (!b) return null;
      if (sh.op === 'stream') { if (b.stream) return null; return { ...b, stream: true, lazy: true }; }
      if (this.lang === 'java' && !b.stream) return null;
      const elem = this.elemInfo(sh.obj);
      if (sh.op === 'where') return { text: `${paren(b.text)} where ${this.withItem(sh.lambda, elem, () => this.condition(sh.lambda.body, this.line))}`, elem, lazy: this.lang !== 'javascript' && this.lang !== 'typescript', stream: b.stream, fresh: true };
      if (sh.op === 'from') {
        const f = this.lambdaFieldName(sh.lambda, elem);
        if (!f) nt(`${e.callee.property} with a small function other than x => x.field has no Core form ("field from list") yet`);
        return { text: `${this.withItem(sh.lambda, elem, () => this.itemField(f))} from ${paren(b.text)}`, elem: this.elemInfo(e), lazy: this.lang !== 'javascript' && this.lang !== 'typescript', stream: b.stream, fresh: true };
      }
      // ToList, ToArray, toList(), collect(Collectors.toList()): the query worked out into a new list.
      if (sh.op === 'copy' && this.lang === 'java') this.assume(`the list from toList() is not changed later (Java's cannot be changed; Core's can)`);
      if (sh.op === 'copy' && e.callee.property === 'ToArray') this.assume('the array from ToArray() is used as a list');
      return { text: b.fresh ? b.text : `${paren(b.text)} as list`, elem, lazy: false, fresh: true };
    }
    if (sh) return null;
    const k = this.kindOf(e);
    if (k !== 'list' && !(k == null && this.dyn)) return null;
    const text = this.owner(e, item);
    if (k == null) this.assume(`${text} is a list (an array)`);
    return { text, elem: this.elemInfo(e), lazy: false, fresh: false };
  }

  /** The value of a list call, or null when it is not one Thunder reads. */
  listValue(e, item) {
    const sh = this.listShape(e);
    if (!sh) return null;
    const lazyWhy = this.lang === 'java' ? 'a Java stream is worked out only when something reads it, and Core makes the list at once' : 'a C# query (Where, Select) is worked out again each time it is read, so it would see later changes to the list; Core makes the list at once';
    if (['where', 'from', 'copy', 'collect', 'stream'].includes(sh.op)) {
      const s = this.seq(e, item);
      if (!s) return null;
      if (s.lazy) nt(`${lazyWhy} (add ToList() or collect the stream to say when)`);
      return s.text;
    }
    const b = this.seq(sh.obj, item);
    if (!b) return null;
    if (this.lang === 'java' && !b.stream) return null;
    const elem = this.elemInfo(sh.obj);
    const cond = () => this.withItem(sh.lambda, elem, () => this.condition(sh.lambda.body, this.line));
    const some = ['sum', 'max', 'min', 'all'].includes(sh.op) ? null : sh.lambda ? `${paren(b.text)} where ${cond()}` : b.text;
    switch (sh.op) {
      case 'any': return this.checkValue(e, `not (${paren(some)} is empty)`);
      case 'all': return this.checkValue(e, `${paren(`${paren(b.text)} where not (${cond()})`)} is empty`);
      case 'none': return this.checkValue(e, `${paren(some)} is empty`);
      case 'count': return `the count of ${paren(some)}`;
      case 'first': return `the first of ${paren(some)}`; // C# First stops on an empty list, as Core does
      case 'sum': case 'max': case 'min': {
        // The sum (0 for no items, in both), or the largest or smallest (C#'s stops on an empty list, as Core's does).
        let over = b.text, k = elem.kind;
        if (sh.lambda) {
          const f = this.lambdaFieldName(sh.lambda, elem);
          if (f) { over = `${this.withItem(sh.lambda, elem, () => this.itemField(f))} from ${paren(b.text)}`; k = this.withItem(sh.lambda, elem, () => this.kindOf(sh.lambda.body)); }
          else if (elem.coreTyped && isName(sh.lambda.body, this.lambdaParam(sh.lambda))) k = elem.kind;
          else nt(`${e.callee.property} with a small function other than x => x.field has no Core form yet`);
        }
        if (!['int', 'float', 'decimal'].includes(k) && !(k == null && this.dyn)) nt(`${e.callee.property} of values Thunder cannot tell are numbers`);
        if (k == null) this.assume(`every item added is a number (${this.label}'s + would join text)`);
        if (k === 'decimal' && sh.op === 'sum' && this.lang === 'csharp') this.decimalLimit();
        if (k === 'int' && sh.op === 'sum') this.assume(`the sum stays within its whole-number type (${this.label} ${this.lang === 'csharp' ? 'stops' : 'wraps around'} past that; Core's whole numbers have no limit)`);
        if ((k === 'float' || (k == null && this.dyn)) && sh.op === 'sum') this.assume(`a sum of binary floats is read as the exact sum (${this.label} rounds each step, so 0.1 + 0.2 is 0.30000000000000004 there)`);
        return `the ${{ sum: 'sum', max: 'largest', min: 'smallest' }[sh.op]} of ${paren(over)}`;
      }
      case 'find': {
        // JavaScript's find gives undefined when no item matches; Core has no undefined, so that case stops here.
        if (!this.pure(sh.obj)) nt('find on a list worked out with a call (Thunder checks it first, so it would be worked out twice)');
        this.guard(`${paren(some)} is empty`, `finds no item (${this.label} would give undefined)`);
        return `the first of ${paren(some)}`;
      }
      default: return null;
    }
  }

  ccallValue(e, item) {
    const path = calleePath(e.callee);
    const args = e.args || [];
    if (e.selfCall && e.selfOverridable) this.assume(`${this.method.self}.${e.selfCall}() is read as ${this.method.cls}'s own ${e.selfCall}; a subclass that replaces it would run its own version`);
    // Swift: a method of the same object may change it; a copy of it (or of a field) made before would keep the old
    // values in Swift and would be the same record in Core.
    if (e.selfCall && this.lang === 'swift' && this.aliases().has(this.selfName)) nt(`calls ${e.selfCall}, which may change ${this.selfName}, and a copy of ${this.selfName} or of its field is held by another name here (in Swift it keeps the old values; in Core it would change too)`);
    if (this.lang === 'ruby' && e.callee?.kind === 'member' && !(path && this.ownTarget(path))) return this.rubyMethod(e.callee.object, e.callee.property, args, item);
    if (this.lang === 'rust') { const r = this.rustCall(e, path, args, item); if (r != null) return r; }
    if (path && this.ownTarget(path) && this.lang === 'swift') return this.callOwn(path, args, item);
    if (args.some((a) => a.kind === 'spread' || a.kind === 'named')) nt('a call with ...spread or name: value inputs has no Core form yet');
    if (path && this.ownTarget(path)) return this.callOwn(path, args, item);
    if (this.itemAccessor(e)) return this.itemField(e.callee.property);
    { const lv = this.listValue(e, item); if (lv != null) return lv; }
    if (this.lang === 'swift') { const r = this.swiftCall(e, path, args, item); if (r != null) return r; }
    const p = path?.join('.');
    const k0 = args[0] ? this.kindOf(args[0]) : null;
    const nums = args.every((a) => ['int', 'float', 'decimal', 'untyped'].includes(this.kindOf(a)) || (this.kindOf(a) == null && /script$/.test(this.lang)));
    const MATH = { java: 'Math', csharp: 'Math', javascript: 'Math', typescript: 'Math' }[this.lang];
    if (path?.length === 2 && path[0] === MATH && this.builtinPath(path)) {
      const fn = path[1].toLowerCase();
      if ((fn === 'max' || fn === 'min') && args.length === 2 && nums) return `the ${fn === 'max' ? 'largest' : 'smallest'} of [${args.map((a) => this.itemValue(a, item)).join(', ')}]`;
      if (fn === 'abs' && args.length === 1 && nums) return `the absolute value of ${paren(this.value(args[0], item))}`;
      // JavaScript: Math.trunc(a / b) and Math.floor(a / b) on whole numbers are Core's whole-number divisions.
      if ((fn === 'trunc' || fn === 'floor') && /script$/.test(this.lang) && args.length === 1 && args[0].kind === 'binary' && args[0].op === '/') {
        const d = args[0];
        // (n / 2 / 2: the first answer can have something after the point, so only the last one is made whole.)
        const divides = (x) => !!x && typeof x === 'object' && ((x.kind === 'binary' && x.op === '/') || Object.values(x).some((y) => (Array.isArray(y) ? y.some(divides) : divides(y))));
        if (divides(d.left) || divides(d.right)) return fn === 'trunc' ? `the whole part of (${this.value(d, item)})` : `(${this.value(d, item)}) rounded down`;
        this.assume(`${this.safeText(d.left)} and ${this.safeText(d.right)} are whole numbers (below 2^53; Core stops if either is not)`);
        return `${paren(this.value(d.left, item))} / ${paren(this.value(d.right, item))} ${fn === 'trunc' ? 'without the remainder' : 'rounded down'}`;
      }
      if (fn === 'round') nt(`${p} rounds halves up (toward the larger number: -2.5 gives -2) or to even, and Thunder rounds halves away from zero`);
      nt(`calls ${p}, which Core does not know`);
    }
    // C# string.IsNullOrEmpty(s): nothing, or empty text. Core's or stops at the first yes, as C# does.
    if (this.lang === 'csharp' && path?.length === 2 && /^(string|String)$/.test(path[0]) && /^IsNullOr(Empty|WhiteSpace)$/.test(path[1]) && args.length === 1 && this.builtinPath(path)) {
      if (this.kindOf(args[0]) !== 'text') nt(`${p} on a value Thunder cannot tell is text`);
      if (!this.pure(args[0])) nt(`${p} on a value worked out with a call (Core would work it out twice)`);
      const S = paren(this.value(args[0], item));
      if (path[1] === 'IsNullOrWhiteSpace') {
        this.assume(`C#'s white space and Core's trimmed are the same spaces (they differ only for unusual space characters)`);
        return this.checkValue(e, `(${S} is nothing or (the trimmed of ${S}) is empty)`);
      }
      return this.checkValue(e, `(${S} is nothing or ${S} is empty)`);
    }
    // Rust: an Option's is_none() and is_some() are Core's is nothing and is not nothing.
    if (this.lang === 'rust' && e.callee?.kind === 'member' && /^is_(none|some)$/.test(e.callee.property) && !args.length) {
      const obj = e.callee.object;
      if (!/^Option\s*</.test(this.rawTypeOf(obj) ?? '')) nt(`${e.callee.property}() on a value Thunder cannot tell is an Option`);
      return this.checkValue(e, `${paren(this.owner(obj, item))} is ${e.callee.property === 'is_none' ? '' : 'not '}nothing`);
    }
    if (this.lang === 'go' && path?.length === 1 && this.builtinPath(path)) {
      if (path[0] === 'len' && args.length === 1) {
        const k = k0;
        if (k === 'list') return `the count of ${paren(this.value(args[0], item))}`;
        if (k === 'text') { this.assumeUnits(args[0]); return `the length of ${paren(this.value(args[0], item))}`; }
        nt('len of a value Thunder cannot tell is a slice or text');
      }
      // make([]int, 0) and make([]int, 0, n): an empty slice (n is only room kept for later).
      if (path[0] === 'make' && (args.length === 2 || args.length === 3) && args[0]?.type && /^\[\]/.test(args[0].name ?? '')) {
        if (!(lit(args[1])?.type === 'number' && Number(args[1].value) === 0)) nt('make with a length above 0 fills the slice with zero values, which Core says differently');
        if (args[2] && !this.pure(args[2])) nt('make with a room worked out by a call');
        return 'an empty list';
      }
      if ((path[0] === 'max' || path[0] === 'min') && args.length >= 2 && args.every((a) => ['int', 'untyped'].includes(this.kindOf(a)))) return `the ${path[0] === 'max' ? 'largest' : 'smallest'} of [${args.map((a) => this.itemValue(a, item)).join(', ')}]`;
    }
    if (this.lang === 'go' && path?.length === 2 && path[0] === 'strings' && this.builtinPath(path)) {
      const s = args[0];
      if (this.kindOf(s) !== 'text') nt(`strings.${path[1]} on a value Thunder cannot tell is text`);
      const S = () => paren(this.value(s, item));
      if (path[1] === 'ToUpper' && args.length === 1) return `the uppercase of ${S()}`;
      if (path[1] === 'ToLower' && args.length === 1) return `the lowercase of ${S()}`;
      if (path[1] === 'HasPrefix' && args.length === 2) return `${S()} starts with ${paren(this.value(args[1], item))}`;
      if (path[1] === 'HasSuffix' && args.length === 2) return `${S()} ends with ${paren(this.value(args[1], item))}`;
      if (path[1] === 'Contains' && args.length === 2) return `${S()} contains ${paren(this.value(args[1], item))}`;
      nt(`calls strings.${path[1]}, which Core does not know`);
    }
    if (e.callee?.kind === 'member' && !(path && this.ownTarget(path))) {
      const m = e.callee.property;
      const obj = e.callee.object;
      const k = this.kindOf(obj);
      const O = () => paren(this.owner(obj, item));
      const A = (i) => paren(this.value(args[i], item));
      const textLike = k === 'text' || (k == null && /script$/.test(this.lang) && /^(toUpperCase|toLowerCase|trim|startsWith|endsWith)$/.test(m));
      if (k == null && textLike) this.assume(`${this.owner(obj, item)} is text (${m} is a text method; Core stops if it is not text)`);
      if (textLike) {
        if (/^(toUpperCase|ToUpper)$/.test(m) && !args.length) { this.assume(`uppercase follows the same rules (${this.label}'s ${m} can change the number of letters, as ß → SS; Core may not)`); return `the uppercase of ${O()}`; }
        if (/^(toLowerCase|ToLower)$/.test(m) && !args.length) return `the lowercase of ${O()}`;
        if (/^(trim|Trim)$/.test(m) && !args.length) { this.assume(`${this.label}'s ${m}() and Core's trimmed remove the same spaces at either end (they differ only for unusual space characters)`); return `the trimmed of ${O()}`; }
        if (/^(equals|Equals)$/.test(m) && args.length === 1) {
          if (this.kindOf(args[0]) !== 'text') nt('equals with a value Thunder cannot tell is text');
          if (this.lang === 'java' || this.lang === 'csharp') this.assume(`${this.owner(obj, item)} is not null (${m} on null stops in ${this.label}; Core compares nothing as a different value)`);
          return `${O()} is ${A(0)}`;
        }
        if (/^(startsWith|StartsWith)$/.test(m) && args.length === 1) return `${O()} starts with ${A(0)}`;
        if (/^(endsWith|EndsWith)$/.test(m) && args.length === 1) return `${O()} ends with ${A(0)}`;
        if (/^(contains|Contains|includes)$/.test(m) && args.length === 1) { if (this.kindOf(args[0]) !== 'text') nt(`${m} with a value Thunder cannot tell is text`); return `${O()} contains ${A(0)}`; }
        if (m === 'isEmpty' && !args.length) return `${O()} is empty`;
        if (m === 'length' && !args.length && this.lang === 'java') { this.assumeUnits(obj); return `the length of ${O()}`; }
      }
      if (k === 'list' || (k == null && /script$/.test(this.lang))) {
        if (m === 'size' && !args.length && this.lang === 'java' && k === 'list') return `the count of ${O()}`;
        if (m === 'get' && args.length === 1 && this.lang === 'java' && k === 'list') {
          if (!['int', 'untyped'].includes(this.kindOf(args[0]))) nt('get() with a position Thunder cannot tell is a whole number');
          return lit(args[0])?.type === 'number' ? `${this.owner(obj, item)} at ${Number(args[0].value) + 1}` : `${this.owner(obj, item)} at (${this.value(args[0], item)} + 1)`;
        }
        if (m === 'isEmpty' && !args.length && k === 'list') return `${O()} is empty`;
        if (m === 'includes' && args.length === 1 && /script$/.test(this.lang)) { if (k == null) this.assume(`${this.owner(obj, item)} is read as a list (includes asks whether an item is in it)`); return `${A(0)} is in ${O()}`; }
        if (m === 'join' && args.length === 1 && /script$/.test(this.lang) && this.kindOf(args[0]) === 'text') { this.assume(`every item of ${this.owner(obj, item)} is text (JavaScript's join turns other values into text; Core stops)`); return `${O()} joined with ${A(0)}`; }
      }
    }
    nt(`calls ${p ?? (e.callee?.kind === 'member' ? `.${e.callee.property}()` : 'a computed function')}, which Core does not know`);
    return '';
  }
}

export { NotTranslated };
export { briefAssumption } from './assume-words.mjs';
