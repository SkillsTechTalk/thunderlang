// Literals whose inside looks like code: a JavaScript pattern (`/["{]/`), a text block, a raw string, a heredoc, a digit
// separator (`1'000`). The reader counts quotes and brackets; inside these they are only text, and one of them could
// make the rest of a function (or the next one) vanish. Before code is read, those characters are held aside: each is
// replaced by a stand-in of the same length (a private-use character), so every offset and line stays where it was.
// After reading, every text in the reading is put back as it was written (unmask). Linear in the size of the source.

const BASE = 0xe100;
const standIn = (c) => (c.charCodeAt(0) < 128 && c !== '\n' && c !== '\r' ? String.fromCharCode(BASE + c.charCodeAt(0)) : c);
const STAND_IN = /[\ue100-\ue17f]/g;
export const isStandIn = (c) => c >= '\ue100' && c <= '\ue17f';
const STANDS_IN = /[\ue100-\ue17f]/;
/** A text with every stand-in put back as it was written. */
export const unmaskText = (t) => (/[\ue100-\ue17f]/.test(t) ? t.replace(STAND_IN, (c) => String.fromCharCode(c.charCodeAt(0) - BASE)) : t);

/**
 * A reading with every text put back as it was written. A part that changes is copied, never changed where it is: the
 * trees in a reading are remembered (meaning.mjs), and a changed one made the next reading of the same code differ.
 */
export function unmask(value, done = new Map()) {
  if (typeof value === 'string') return unmaskText(value);
  if (!value || typeof value !== 'object') return value;
  const known = done.get(value);
  if (known) return known;
  done.set(value, value);
  let out = value;
  for (const k of Object.keys(value)) {
    const v = value[k];
    if (typeof v === 'string') { if (!STANDS_IN.test(v)) continue; } else if (!v || typeof v !== 'object') continue;
    const u = unmask(v, done);
    if (u === v) continue;
    if (out === value) out = Array.isArray(value) ? [...value] : Object.defineProperties(Object.create(Object.getPrototypeOf(value)), Object.getOwnPropertyDescriptors(value));
    out[k] = u;
  }
  if (out !== value) done.set(value, out);
  return out;
}

const QUOTES = /["'`]/;
const bracketsBalance = (t) => {
  const st = [];
  const pair = { __proto__: null, ')': '(', ']': '[', '}': '{' };
  for (const c of t) { if ('([{'.includes(c)) st.push(c); else if (pair[c] && st.pop() !== pair[c]) return false; }
  return !st.length;
};

/** True when a `/` at `i` starts a JavaScript pattern, not a division: judged by what comes before it. */
function patternStarts(src, i) {
  let j = i - 1;
  while (j >= 0 && (src[j] === ' ' || src[j] === '\t' || src[j] === '\n' || src[j] === '\r')) j--;
  if (j < 0) return true;
  if ('(,=:[!&|?{;+-*%~^>'.includes(src[j])) return !(src[j] === '>' && src[j - 1] !== '=') && !((src[j] === '+' || src[j] === '-') && src[j - 1] === src[j]);
  if (/[\w$]/.test(src[j])) {
    let k = j;
    while (k >= 0 && /[\w$]/.test(src[k])) k--;
    return src[k] !== '.' && /^(?:return|typeof|case|in|of|do|else|void|delete|throw|yield|await|instanceof)$/.test(src.slice(k + 1, j + 1));
  }
  return false;
}
function patternEnd(src, i) {
  let set = false;
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j];
    if (c === '\n') return -1;
    if (c === '\\') { j++; continue; }
    if (c === '[') set = true;
    else if (c === ']') set = false;
    else if (c === '/' && !set) return j;
  }
  return -1;
}

const BRACE_LANGS = new Set(['javascript', 'typescript', 'java', 'kotlin', 'csharp', 'go', 'rust', 'swift', 'php', 'c', 'cpp', 'ruby']);

/** The source with the inside of every such literal held aside (same length, same lines); the source itself when it has none. */
export function maskLiterals(src, lang) {
  if (!BRACE_LANGS.has(lang)) return src;
  const js = lang === 'javascript' || lang === 'typescript';
  const tripled = /^(?:java|kotlin|csharp|swift)$/.test(lang);
  const parts = [];
  let last = 0;
  // Hold aside the characters of src[from, to) that `pick` names.
  const hold = (from, to, pick) => {
    if (to <= from) return;
    parts.push(src.slice(last, from));
    let out = '';
    for (let k = from; k < to; k++) out += pick(src[k]) ? standIn(src[k]) : src[k];
    parts.push(out);
    last = to;
  };
  const textual = (from, to, escapes = false) => {
    const inner = src.slice(from, to);
    const even = bracketsBalance(inner);
    if (even && !QUOTES.test(inner) && !(escapes && inner.includes('\\')) && !inner.includes('//') && !inner.includes('/*')) return;
    hold(from, to, (c) => QUOTES.test(c) || c === '/' || (!even && '()[]{}'.includes(c)) || (escapes && c === '\\'));
  };
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const c = src[i];
    // Comments.
    if (lang !== 'ruby') {
      if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 1; continue; }
      if (lang === 'php' && c === '#' && src[i + 1] !== '[') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    } else if (c === '#' && (i === 0 || /\s/.test(src[i - 1]))) { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (js && c === '/' && patternStarts(src, i)) {
      const e = patternEnd(src, i);
      if (e > 0) {
        const inner = src.slice(i + 1, e);
        if (QUOTES.test(inner) || !bracketsBalance(inner) || /\/\/|\/\*/.test(inner)) hold(i + 1, e, (x) => QUOTES.test(x) || x === '/' || '()[]{}'.includes(x));
        i = e;
      }
      continue;
    }
    if (c === '`') {
      if (js) { // A template: its text runs to its own closing backtick (values inside can hold templates).
        let d = 0, j = i + 1;
        for (; j < n; j++) {
          if (src[j] === '\\') { j++; continue; }
          if (d === 0 && src[j] === '`') break;
          if (src[j] === '$' && src[j + 1] === '{') { d++; j++; continue; }
          if (d > 0 && src[j] === '{') d++;
          else if (d > 0 && src[j] === '}') d--;
        }
        i = j; continue;
      }
      if (lang === 'go') { const e = src.indexOf('`', i + 1); if (e < 0) return src; textual(i + 1, e, true); i = e; continue; }
      if (lang === 'kotlin' || lang === 'swift') { const e = src.indexOf('`', i + 1); if (e > 0 && !src.slice(i, e).includes('\n')) i = e; }
      continue;
    }
    if (c === '"') {
      // Rust r"…", r#"…"#, br#"…"#; Swift #"…"#; C and C++ R"x(…)x"; C# @"…" and """…"""; Java, Kotlin, Swift """…""".
      let m;
      if (lang === 'rust' && (m = /(?:^|[^\w])(?:b|c)?r(#*)$/.exec(src.slice(Math.max(0, i - 12), i)))) {
        const e = src.indexOf(`"${m[1]}`, i + 1);
        if (e < 0) return src;
        textual(i + 1, e, true); i = e + m[1].length; continue;
      }
      if (lang === 'rust') { let j = i + 1; for (; j < n && src[j] !== '"'; j++) if (src[j] === '\\') j++; i = j; continue; }
      if (lang === 'swift' && (m = /(#+)$/.exec(src.slice(Math.max(0, i - 8), i)))) {
        const q = src.startsWith('"""', i) ? '"""' : '"';
        const e = src.indexOf(q + m[1], i + q.length);
        if (e < 0) return src;
        textual(i + q.length, e, true); i = e + q.length - 1; continue;
      }
      if ((lang === 'cpp' || lang === 'c') && /(?:^|[^\w])(?:u8|u|U|L)?R$/.test(src.slice(Math.max(0, i - 4), i)) && (m = /^"([^\s()\\]{0,16})\(/.exec(src.slice(i, i + 20)))) {
        const e = src.indexOf(`)${m[1]}"`, i + m[0].length);
        if (e < 0) return src;
        textual(i + 1, e + 1 + m[1].length, true); i = e + 1 + m[1].length; continue;
      }
      if (lang === 'csharp' && /[@]\$?$|\$@$/.test(src.slice(Math.max(0, i - 2), i)) && !src.startsWith('"""', i)) {
        let j = i + 1;
        while (j < n && !(src[j] === '"' && src[j + 1] !== '"')) j += src[j] === '"' ? 2 : 1;
        textual(i + 1, Math.min(j, n), true); i = j; continue;
      }
      if (tripled && src.startsWith('"""', i)) {
        let q = 3;
        if (lang === 'csharp') while (src[i + q] === '"') q++;
        const close = '"'.repeat(q);
        let e = src.indexOf(close, i + q);
        // (Java and Swift can escape a quote inside; Kotlin's text ends at the last of a run of quotes.)
        if (lang === 'java' || lang === 'swift') while (e > 0 && src[e - 1] === '\\' && src[e - 2] !== '\\') e = src.indexOf(close, e + 1);
        if (e < 0) return src;
        if (lang === 'kotlin' || lang === 'csharp') while (src[e + q] === '"') e++;
        if (q > 3) hold(i + 3, i + q, () => true);
        textual(i + q, e, lang !== 'swift');
        if (q > 3) hold(e, e + q - 3, () => true);
        i = e + q - 1; continue;
      }
    }
    // PHP heredoc and nowdoc: from the line after `<<<NAME` to the line that starts with NAME.
    if (lang === 'php' && c === '<' && src.startsWith('<<<', i)) {
      const m = /^<<<[ \t]*(["']?)([A-Za-z_]\w*)\1[ \t]*\r?\n/.exec(src.slice(i, i + 200));
      if (m) {
        const from = i + m[0].length;
        const end = new RegExp(`^[ \\t]*${m[2]}\\b`, 'm').exec(src.slice(from));
        if (!end) return src;
        hold(from, from + end.index + end[0].length, () => true);
        i = from + end.index + end[0].length - 1;
        continue;
      }
    }
    // Ruby heredoc: the lines after the one that opens it, up to the line that is only its name.
    if (lang === 'ruby' && c === '<' && src[i + 1] === '<') {
      const m = /^<<(?:[~-](["'`]?)([A-Za-z_]\w*)\1|(["'`])([A-Z_]\w*)\3|()([A-Z][A-Z0-9_]+)\b)/.exec(src.slice(i, i + 80));
      const name = m && (m[2] ?? m[4] ?? m[6]);
      if (name && !/[\w)\]]\s*$/.test(/[~-]/.test(m[0][2]) ? '' : src.slice(Math.max(0, i - 2), i))) {
        const nl = src.indexOf('\n', i);
        const end = nl < 0 ? null : new RegExp(`^[ \\t]*${name}[ \\t]*\\r?$`, 'm').exec(src.slice(nl + 1));
        if (end && end.index > 0) { hold(nl + 1, nl + 1 + end.index, (x) => !/\s/.test(x)); i = nl + end.index; continue; }
      }
    }
    // A digit separator: 1'000'000 (C++14, C23).
    if (c === "'" && (lang === 'c' || lang === 'cpp') && /[\da-fA-F]/.test(src[i - 1] || '') && /[\da-fA-F]/.test(src[i + 1] || '') && /(?:^|[^\w'])(?:\d[\w']*)$/.test(src.slice(Math.max(0, i - 24), i))) { hold(i, i + 1, () => true); continue; }
    // An everyday text or character: read past it.
    if (c === '"' || c === "'") {
      if (c === "'" && lang === 'rust' && !/^'(?:\\[^\n]{1,10}?|[^\\'\n])'/.test(src.slice(i, i + 14))) continue; // a lifetime
      let j = i + 1;
      for (; j < n; j++) { if (src[j] === '\\') { j++; continue; } if (src[j] === c) break; if (src[j] === '\n' && lang !== 'php' && lang !== 'ruby') break; }
      i = j;
    }
  }
  if (!parts.length) return src;
  parts.push(src.slice(last));
  return parts.join('');
}
