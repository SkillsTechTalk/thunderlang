// Code as tokens, without spacing and comments, so "only the form changed" can be shown, not guessed. Spacing that
// carries meaning is never dropped: it is kept as a token, or, where it cannot be told apart safely (JSX text, a
// heredoc, a string that does not end where it should), the code carries its exact text and only identical text is
// the same. Pure and browser-safe.

const HASH_COMMENTS = new Set(['python', 'ruby', 'php', 'r', 'shell', 'powershell']);
const SLASH_COMMENTS = new Set(['typescript', 'javascript', 'go', 'rust', 'csharp', 'java', 'kotlin', 'php', 'c', 'cpp', 'swift']);
// A line break inside braces ends a statement.
const LINES_IN_BRACES = new Set(['go', 'kotlin', 'swift', 'ruby', 'r', 'shell', 'powershell']);
// A space can change what the code means (`foo -1` and `foo - 1` in Ruby, `x =1` in a shell).
const SPACES_MATTER = new Set(['ruby', 'r', 'shell', 'powershell', 'swift']);
// Strings here cannot run over a line; one that does means the code was not split correctly.
const ONE_LINE_STRINGS = new Set(['typescript', 'javascript', 'python', 'java', 'csharp', 'go', 'kotlin', 'swift', 'c', 'cpp']);
const JS = new Set(['typescript', 'javascript']);
// Operators of more than one sign, longest first, so `a + +b` and `a ++b` are not the same tokens.
const OPS = '>>>= ... === !== **= <<= >>= >>> &&= ||= ??= //= <=> ..= ..< ?-> => == != <= >= && || ?? ?. !! ++ -- += -= *= /= %= &= |= ^= << >> ** -> :: := .. =~ !~ <> |> ?:'.split(' ').sort((a, b) => b.length - a.length);
const BEFORE_REGEX = new Set('return typeof instanceof in of new delete void throw case do else yield await'.split(' '));
const ENDS_LINE = new Set('return throw break continue yield async'.split(' '));

/** The code as tokens ({ t, k }: k is id, str, num, op, nl, indent, dedent). `exact` on the list: the code's own text.
 *  `places`: each token also says where it starts (`at`). */
export function codeTokens(src, language, { places = false } = {}) {
  if (language === 'rattle') language = 'rust'; // (the same words and signs)
  const out = [];
  const s = String(src ?? '');
  const py = language === 'python', js = JS.has(language);
  const stack = [0], open = [];
  let lineStart = true, exact = false, gap = false;
  if (SPACES_MATTER.has(language) && (/<<[-~]?\s*["'`]?[A-Za-z_]/.test(s) || /%[qQwWiIrxs]?[[({<|!]/.test(s) && language === 'ruby' || /@["']/.test(s) && language === 'powershell' || /#"/.test(s) && language === 'swift')) exact = true;
  if (language === 'php' && /<<<|\?>/.test(s)) exact = true;
  if (language === 'sql' && /\\'|"""/.test(s)) exact = true;
  if (language === 'cpp' && /R"/.test(s)) exact = true;
  if (js && /<\/|\/>/.test(s)) exact = true; // JSX: its text is not code, and its spaces show
  let here = 0; // (where the token being read starts)
  const push = (t, k) => { out.push({ t, k, ...(gap && SPACES_MATTER.has(language) && k !== 'nl' ? { gap: true } : {}), ...(places ? { at: here } : {}) }); gap = false; };
  const nl = () => { if (out.length && !['nl', 'indent', 'dedent'].includes(out.at(-1).k)) push('\n', 'nl'); };
  for (let i = 0; i < s.length;) {
    const c = s[i]; here = i;
    if (lineStart && py && !open.length) {
      // Python: indentation is meaning, so it is kept as indent / dedent tokens (blank and comment lines skipped).
      let j = i, w = 0;
      while (s[j] === ' ' || s[j] === '\t') { w += s[j] === '\t' ? 8 : 1; j++; }
      if (s[j] !== '\n' && s[j] !== '\r' && s[j] !== '#' && j < s.length) {
        if (w > stack.at(-1)) { stack.push(w); push('', 'indent'); }
        while (w < stack.at(-1)) { stack.pop(); push('', 'dedent'); }
      }
      lineStart = false; i = j; continue;
    }
    if (c === '\n') {
      const inner = open.at(-1);
      if (!inner || (inner === '{' && LINES_IN_BRACES.has(language))) nl();
      // JavaScript ends a statement at a line break after `return` and around ++ and --.
      else if (js && inner === '{' && (ENDS_LINE.has(out.at(-1)?.t) || /^\s*(\+\+|--)/.test(s.slice(i, i + 200)) || ['++', '--'].includes(out.at(-1)?.t))) nl();
      lineStart = true; gap = false; i++; continue;
    }
    if (/\s/.test(c)) { i++; gap = true; continue; }
    if ((language === 'c' || language === 'cpp' || language === 'csharp') && c === '#' && lineStart) { // a preprocessor line
      let e = i;
      while (e < s.length && (s[e] !== '\n' || s[e - 1] === '\\')) e++;
      push(s.slice(i, e).trim(), 'op'); push('\n', 'nl'); i = e; continue;
    }
    lineStart = false;
    if (SLASH_COMMENTS.has(language) && c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (SLASH_COMMENTS.has(language) && c === '/' && s[i + 1] === '*') {
      const e = s.indexOf('*/', i + 2), stop = e < 0 ? s.length : e + 2;
      // A comment that runs over a line counts as a line break (it ends a `return` too).
      if (s.slice(i, stop).includes('\n') && js && ENDS_LINE.has(out.at(-1)?.t)) nl();
      gap = true; i = stop; continue;
    }
    if (HASH_COMMENTS.has(language) && c === '#' && !(language === 'php' && s[i + 1] === '[') && (!/^(shell|powershell)$/.test(language) || i === 0 || /[\s;]/.test(s[i - 1]))) { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (language === 'sql' && c === '-' && s[i + 1] === '-') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (language === 'sql' && c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; continue; }
    // Rust: 'a is a lifetime, 'a' is a character; r"…" and r#"…"# have no escapes.
    if (language === 'rust' && c === "'") {
      const ch = s.slice(i).match(/^'(?:\\(?:u\{[^}]*\}|x[0-9a-fA-F]{2}|.)|[^\\'\n])'/u);
      if (ch) { push(ch[0], 'str'); i += ch[0].length; } else { push("'", 'op'); i++; }
      continue;
    }
    const raw = language === 'rust' && s.slice(i, i + 40).match(/^b?r(#*)"/);
    if (raw) { const e = s.indexOf(`"${raw[1]}`, i + raw[0].length); const stop = e < 0 ? s.length : e + 1 + raw[1].length; push(s.slice(i, stop), 'str'); i = stop; continue; }
    // C#: @"…" has no escapes, and "" inside it is a quote.
    const verbatim = language === 'csharp' && s.slice(i, i + 4).match(/^(?:@\$?|\$@)"/);
    if (verbatim) {
      let j = i + verbatim[0].length;
      while (j < s.length && (s[j] !== '"' || s[j + 1] === '"')) j += s[j] === '"' ? 2 : 1;
      push(s.slice(i, j + 1), 'str'); i = j + 1; continue;
    }
    if (c === '`' && js) { // a template can hold code with templates of its own
      let j = i + 1; const inner = [];
      for (; j < s.length; j++) {
        if (s[j] === '\\') { j++; continue; }
        if (!inner.length || inner.at(-1) === '`') {
          if (s[j] === '`') { if (!inner.length) break; inner.pop(); } else if (s[j] === '$' && s[j + 1] === '{') { inner.push('{'); j++; }
        } else if (s[j] === '`') inner.push('`');
        else if (s[j] === '{') inner.push('{');
        else if (s[j] === '}') inner.pop();
        else if (s[j] === '"' || s[j] === "'") exact = true;
      }
      if (j >= s.length) exact = true;
      push(s.slice(i, j + 1), 'str'); i = j + 1; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const triple = (py || /^(kotlin|swift|java|csharp)$/.test(language ?? '') && c === '"') && s.slice(i, i + 3) === c.repeat(3);
      const q = triple ? c.repeat(3) : c;
      const escapes = !(language === 'go' && c === '`') && language !== 'sql' && !(language === 'kotlin' && triple) && !(language === 'shell' && c === "'") && language !== 'powershell';
      let j = i + q.length;
      while (j < s.length && s.slice(j, j + q.length) !== q) j += escapes && s[j] === '\\' ? 2 : 1;
      const t = s.slice(i, j + q.length);
      if (j >= s.length || (!triple && c !== '`' && ONE_LINE_STRINGS.has(language) && /[^\\]\n/.test(t))) exact = true;
      // Code inside a string ("${…}", f"{…}", "\(…)") that has quotes of its own can end the string too early.
      const count = (ch) => t.split(ch).length;
      if ((py && /^[rb]?f[rb]?$/i.test(out.at(-1)?.t ?? '') || language === 'csharp' && out.at(-1)?.t === '$' || /[$#]\{/.test(t) && /^(kotlin|ruby|php|shell)$/.test(language ?? '')) && count('{') !== count('}')) exact = true;
      if ((language === 'swift' && /\\\(/.test(t) || /^(shell|powershell)$/.test(language ?? '') && /\$\(/.test(t)) && count('(') !== count(')')) exact = true;
      push(t, 'str'); i = j + q.length; continue;
    }
    if (c === '/' && (js || language === 'ruby')) {
      const prev = out.at(-1);
      const value = prev && (prev.k === 'num' || prev.k === 'str' || (prev.k === 'id' && !BEFORE_REGEX.has(prev.t)) || prev.t === ')' || prev.t === ']' || prev.t === '}' || prev.t === '++' || prev.t === '--');
      // After ) or } it can be either (`if (x) /re/.test(y)`): not told apart, so the exact text is kept.
      if (value && (prev.t === '}' || (prev.t === ')' && /^\/[^\n]*\/[a-z]*\s*\./.test(s.slice(i, i + 300))))) exact = true;
      // Ruby: `puts /a b/` is a regular expression after a name.
      if (value && language === 'ruby' && prev.k === 'id' && gap && !/\s/.test(s[i + 1] ?? ' ')) exact = true;
      if (!value) {
        let j = i + 1, cls = false;
        while (j < s.length && s[j] !== '\n' && (cls || s[j] !== '/')) { if (s[j] === '\\') j++; else if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false; j++; }
        if (s[j] !== '/') exact = true;
        else { while (/[a-z]/i.test(s[j + 1] ?? '')) j++; push(s.slice(i, j + 1), 'str'); i = j + 1; continue; }
      }
    }
    const num = s.slice(i, i + 80).match(/^\d[\w.]*/);
    if (num) { const t = num[0].replace(/\.{2,}.*$/, ''); push(t, 'num'); i += t.length; continue; }
    const id = s.slice(i, i + 400).match(/^[\p{L}_$@][\p{L}\p{M}\p{N}_$]*/u);
    if (id) { push(id[0], 'id'); i += id[0].length; continue; }
    if ('([{'.includes(c)) open.push(c);
    else if (')]}'.includes(c)) open.pop();
    const op = OPS.find((x) => s.startsWith(x, i));
    // `//` and `<-` are one sign only where the language has them.
    const two = s.slice(i, i + 2);
    const t = op ?? ((two === '//' && py) || (two === '<-' && (language === 'go' || language === 'r')) ? two : c);
    push(t, 'op'); i += t.length;
  }
  nl();
  // A Python string standing alone on its line is a docstring: a note for people, not something the code does.
  const list = py ? out.filter((tk, i) => !(tk.k === 'str' && (i === 0 || ['nl', 'indent', 'dedent'].includes(out[i - 1].k)) && (!out[i + 1] || out[i + 1].k === 'nl'))) : out;
  if (exact) Object.defineProperty(list, 'exact', { value: s.trim(), enumerable: false });
  return list;
}

/** The values written in a function's list of inputs (its defaults), so a changed default is seen. */
export function headValues(tokens) {
  const at = tokens.findIndex((t) => t.t === '(');
  const out = [];
  for (let i = at, d = 0; at >= 0 && i < tokens.length; i++) {
    const t = tokens[i];
    if (t.t === '(') d++;
    else if (t.t === ')' && --d === 0) break;
    if (t.k === 'str' || t.k === 'num' || t.t === '=' || tokens[i - 1]?.t === '=' || t.t === '-') out.push(t.t);
  }
  return out.join(' ');
}

/** Whether two token lists are the same code apart from spacing and comments. */
export const sameTokens = (a, b) => a.exact === b.exact && a.length === b.length && a.every((x, i) => x.t === b[i].t && !x.gap === !b[i].gap);

// A line that only brings in something from another file (import, require, use, using, package).
export const IMPORT_LINE = /^\s*(import\b|from\s+\S+\s+import\b|export\s+(\*|\{[^}]*\})\s+from\b|(const|let|var)\s+[\w${}\s,:]+=\s*require\(|require(_relative)?\s*\(?['"]|use\s+[\w:\\]+|using\s+[\w.]+\s*;|package\s+[\w.]+)/;
// A line that only frames what is inside it (a class or module heading, an annotation).
export const FRAME_LINE = /^\s*(?:@|#\[|\[[A-Z]|(?:(?:export|default|public|private|protected|internal|static|abstract|sealed|final|open|data|partial|pub|readonly)\s+)*(?:class|interface|struct|enum|trait|impl|namespace|module|object|protocol|extension|record)\b)/;

/**
 * Where a function's body ends, from the code itself: the matching close brace, or (Python) the last line indented
 * under it. Null when it cannot tell. The model's own range can stop early; the review must see the whole body.
 */
export function bodyEnd(lines, start, language) {
  if (language === 'python') {
    const indent = (l) => l.match(/^[ \t]*/)[0].length;
    let i = start - 1;
    // The header may span lines: it ends at the line ending with ':' outside brackets.
    let depth = 0;
    for (; i < lines.length; i++) {
      for (const c of lines[i].replace(/#.*$/, '')) depth += '([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0;
      if (depth <= 0 && /:\s*(#.*)?$/.test(lines[i])) break;
    }
    const base = indent(lines[start - 1]);
    let last = i + 1;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indent(lines[j]) <= base) break;
      last = j + 1;
    }
    return last;
  }
  if (language === 'ruby' || language === 'sql') return null;
  const text = lines.slice(start - 1).join('\n');
  // Count lines as we go: walk the text and the brace depth together.
  let depth = 0, line = start, opened = false, q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') { line++; continue; }
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i + 1] !== '\n') i++; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); if (e < 0) return null; line += text.slice(i, e).split('\n').length - 1; i = e + 1; continue; }
    if (c === '{') { depth++; opened = true; } else if (c === '}') { depth--; if (opened && depth === 0) return line; }
    if (!opened && c === ';' && depth === 0) return line; // a declaration with no body
  }
  return null;
}
