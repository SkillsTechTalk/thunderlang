// Problems a person would want pointed out in a pasted snippet, before Thunder reads it: brackets that never close,
// text (strings) and comments that never end, and a few mistakes that change what code does without an error, such
// as `if (x = 1)` storing instead of comparing, or a loop header written after `if`.
//
// It is not a compiler: it says only what it can see for certain from the text, never guesses at types or names, and
// each problem names its line and what to write instead. A clean result means none of these were found, not that the
// code is right. Browser-safe, linear-time, deterministic.

const C_LIKE = new Set(['javascript', 'typescript', 'java', 'csharp', 'c', 'cpp', 'php', 'kotlin', 'swift', 'go', 'rust']);
const HASH_COMMENTS = new Set(['python', 'ruby', 'shell', 'php', 'r', 'powershell']);
const SLASH_COMMENTS = new Set([...C_LIKE, 'sql']);
const BACKTICK_STRINGS = new Set(['javascript', 'typescript', 'go', 'shell']);
const NAMES = { javascript: 'JavaScript', typescript: 'TypeScript', java: 'Java', csharp: 'C#', c: 'C', cpp: 'C++', php: 'PHP', kotlin: 'Kotlin', swift: 'Swift', go: 'Go', rust: 'Rust', python: 'Python', ruby: 'Ruby', shell: 'shell', sql: 'SQL' };

/**
 * The source with every string and comment replaced by spaces (newlines kept, so lines and columns still line up),
 * plus the strings and comments that never end.
 */
export function blankLiterals(src, language) {
  const out = src.split('');
  const open = [];
  const hash = HASH_COMMENTS.has(language);
  const slash = SLASH_COMMENTS.has(language);
  const lineOf = (i) => { let n = 1; for (let k = 0; k < i; k++) if (src.charCodeAt(k) === 10) n++; return n; };
  let i = 0;
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '; };
  while (i < src.length) {
    const c = src[i];
    if ((slash && c === '/' && src[i + 1] === '/') || (hash && c === '#' && !(language === 'php' && src[i + 1] === '[')) || (language === 'sql' && c === '-' && src[i + 1] === '-')) {
      // Shell: `#` starts a comment only at a word start ($# and a#b are not comments).
      if (language === 'shell' && i > 0 && !/\s/.test(src[i - 1])) { i++; continue; }
      const end = src.indexOf('\n', i);
      const stop = end < 0 ? src.length : end;
      blank(i, stop); i = stop; continue;
    }
    if (slash && c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) { open.push({ kind: 'comment', line: lineOf(i) }); blank(i, src.length); break; }
      blank(i, end + 2); i = end + 2; continue;
    }
    // JavaScript regular expressions: a / where a value cannot end (after ( , = : [ ! & | ? { } ; or return).
    if ((language === 'javascript' || language === 'typescript') && c === '/' && src[i + 1] !== '/' && src[i + 1] !== '*') {
      let p = i - 1; while (p >= 0 && (src[p] === ' ' || src[p] === '\t')) p--;
      if (p < 0 || /[(,=:[!&|?{};\n]/.test(src[p]) || /\b(?:return|typeof|case|of|in)$/.test(src.slice(Math.max(0, p - 6), p + 1))) {
        let j = i + 1, cls = false;
        while (j < src.length && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++; }
        if (src[j] === '/') { blank(i, j + 1); i = j + 1; continue; }
      }
    }
    // C# verbatim text (@"…", $@"…"): no escapes, "" is a quote.
    if (language === 'csharp' && (src.startsWith('@"', i) || src.startsWith('$@"', i) || src.startsWith('@$"', i))) {
      let j = src.indexOf('"', i) + 1;
      while (j < src.length) { if (src[j] === '"') { if (src[j + 1] === '"') { j += 2; continue; } break; } j++; }
      if (j >= src.length) { open.push({ kind: 'text', line: lineOf(i), quote: '@"' }); blank(i, src.length); break; }
      blank(i, j + 1); i = j + 1; continue;
    }
    // PHP heredoc and nowdoc: <<<ID … ID
    if (language === 'php' && src.startsWith('<<<', i)) {
      const m = src.slice(i).match(/^<<<\s*['"]?(\w+)['"]?\n/);
      if (m) {
        const end = src.slice(i + m[0].length).search(new RegExp(`^\\s*${m[1]}\\b`, 'm'));
        const stop = end < 0 ? src.length : i + m[0].length + end + src.slice(i + m[0].length + end).indexOf(m[1]) + m[1].length;
        if (end < 0) open.push({ kind: 'text', line: lineOf(i), quote: '<<<' });
        blank(i, stop); i = stop; continue;
      }
    }
    const triple = (language === 'python' || language === 'kotlin' || language === 'swift' || language === 'java' || language === 'csharp') && (src.startsWith('"""', i) || (language === 'python' && src.startsWith("'''", i)));
    if (triple) {
      const q = src.slice(i, i + 3);
      const end = src.indexOf(q, i + 3);
      if (end < 0) { open.push({ kind: 'text', line: lineOf(i) }); blank(i, src.length); break; }
      blank(i, end + 3); i = end + 3; continue;
    }
    // Rust lifetimes ('a) and character-free apostrophes in Rust/Swift generics are not strings.
    const isQuote = c === '"' || (c === "'" && !(language === 'rust' && /^'[A-Za-z_]\w*(?!')/.test(src.slice(i, i + 40)) && src[i + 2] !== "'")) || (c === '`' && BACKTICK_STRINGS.has(language));
    if (isQuote) {
      const multiline = c === '`' || (language === 'shell') || (language === 'ruby') || (language === 'php') || (language === 'sql');
      let j = i + 1;
      let closed = false;
      while (j < src.length) {
        if (src[j] === '\\' && !(language === 'sql')) { j += 2; continue; }
        if (src[j] === c) { if (language === 'sql' && src[j + 1] === c) { j += 2; continue; } closed = true; break; }
        if (src[j] === '\n' && !multiline) break;
        j++;
      }
      if (!closed) { open.push({ kind: 'text', line: lineOf(i), quote: c }); blank(i, j); i = j; continue; }
      blank(i, j + 1); i = j + 1; continue;
    }
    i++;
  }
  return { code: out.join(''), open };
}

const PAIRS = { '(': ')', '[': ']', '{': '}' };
const CLOSERS = { ')': '(', ']': '[', '}': '{' };
const WORD = { '(': 'parenthesis', '[': 'square bracket', '{': 'brace', ')': 'parenthesis', ']': 'square bracket', '}': 'brace' };

/** The problems found, each { line, message, severity: 'error' | 'warning' }, in line order, at most `max`. */
export function codeProblems(source, language, { max = 8 } = {}) {
  const src = String(source).replace(/\r\n?/g, '\n');
  const problems = [];
  const add = (line, message, severity = 'error') => { if (!problems.some((p) => p.line === line && p.message === message)) problems.push({ line, message, severity }); };
  const { code, open } = blankLiterals(src, language);
  for (const o of open) {
    if (o.kind === 'comment') add(o.line, 'This comment starts with /* but never ends with */, so everything after it is ignored.');
    else add(o.line, o.quote === '`' ? 'This text starts with ` but never ends.' : `This text starts with ${o.quote ?? '"""'} but never ends: close it with the same quote on this line.`);
  }

  // Brackets (shell `case` patterns use a lone `)`, so shell is skipped).
  if (language !== 'shell') {
    const stack = [];
    let line = 1;
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c === '\n') { line++; continue; }
      if (PAIRS[c]) stack.push({ c, line });
      else if (CLOSERS[c]) {
        const top = stack[stack.length - 1];
        if (!top) { add(line, `This closing ${WORD[c]} ${c} has nothing to close.`); continue; }
        if (top.c !== CLOSERS[c]) {
          add(line, `This ${c} closes the ${WORD[top.c]} ${top.c} opened on line ${top.line}, which needs ${PAIRS[top.c]}.`);
          // Recover: pop to a matching opener if there is one, else drop this closer.
          const k = stack.map((s) => s.c).lastIndexOf(CLOSERS[c]);
          if (k >= 0) stack.length = k;
          continue;
        }
        stack.pop();
      }
    }
    if (stack.length > 3) add(stack[0].line, `${stack.length} brackets are never closed; the first is this ${WORD[stack[0].c]} ${stack[0].c}.`);
    else for (const s of stack) add(s.line, `This ${WORD[s.c]} ${s.c} is never closed with ${PAIRS[s.c]}.`);
  }

  const lines = code.split('\n');
  const raw = src.split('\n');
  const defined = (name) => new RegExp(`\\b(?:function|def|fn|func|fun|void|static)\\s+${name}\\b|\\b${name}\\s*=\\s*(?:function|\\(|async)`).test(src);

  if (C_LIKE.has(language)) {
    lines.forEach((l, k) => {
      const n = k + 1;
      // if/while header: take the balanced (...) after the keyword.
      for (const m of l.matchAll(/\b(if|while)\s*\(/g)) {
        let depth = 0, j = m.index + m[0].length - 1, end = -1;
        for (; j < l.length; j++) { if (l[j] === '(') depth++; else if (l[j] === ')' && --depth === 0) { end = j; break; } }
        if (end < 0) continue;
        const cond = l.slice(m.index + m[0].length, end);
        if ((cond.match(/;/g) ?? []).length >= 2) add(n, `\`${m[1]}\` takes one condition, but this one has three parts split by ;, like a loop header. To repeat the block, write \`for (${cond.trim()})\`.`);
        else if (/(?:^|[^=!<>+\-*/%&|^?:])=(?![=>])/.test(cond.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '')) && !/^\s*(?:let|var|const|val)\b/.test(cond) && language !== 'go' && language !== 'rust') {
          const op = language === 'javascript' || language === 'typescript' || language === 'php' ? '===' : '==';
          add(n, `\`${cond.trim()}\` stores a value instead of comparing. To compare, write ${op}.`, 'warning');
        }
      }
      if (/(?:^|[;{}]\s*)elif\b/.test(l.trim()) || /^\s*elif\b/.test(l)) add(n, `${NAMES[language]} writes \`else if\`, not \`elif\`.`);
    });
    // Output: the word for "print" in this language.
    const SAY = { javascript: 'console.log(…)', typescript: 'console.log(…)', java: 'System.out.println(…)', csharp: 'Console.WriteLine(…)', c: 'printf(…)', cpp: 'std::cout << …', rust: 'println!(…)' };
    if (SAY[language] && !defined('print') && !defined('println')) {
      lines.forEach((l, k) => {
        const m = l.match(/(?<![.\w$!])(print|println|puts|echo)\s*\(/);
        if (!m) return;
        if (language === 'rust' && m[1] === 'print') return;
        if ((language === 'javascript' || language === 'typescript') && m[1] === 'print') add(k + 1, 'In JavaScript, print(…) opens the browser\'s print dialog (and does not exist in Node). To show a value, write console.log(…).', 'warning');
        else if (language === 'rust') add(k + 1, `In Rust, ${m[1]} is a macro: write ${m[1]}!(…).`);
        else add(k + 1, `${NAMES[language]} has no ${m[1]}(…) of its own. To show a value, write ${SAY[language]}.`, 'warning');
      });
    }
  }

  if (language === 'python') {
    lines.forEach((l, k) => {
      const n = k + 1;
      const t = l.trim();
      const head = t.match(/^(if|elif|else|for|while|def|class|try|except|finally|with|async\s+def|async\s+for|async\s+with)\b/);
      if (head) {
        const next = lines.slice(k + 1).find((x) => x.trim());
        const indentNext = next ? next.match(/^\s*/)[0].length : 0;
        const indentHere = l.match(/^\s*/)[0].length;
        const continues = /[\\,(\[{]$/.test(t) || (t.match(/\(/g) ?? []).length > (t.match(/\)/g) ?? []).length;
        if (!t.endsWith(':') && !continues && !/:\s*\S/.test(t.replace(/\blambda\b[^:]*:/g, '')) && (indentNext > indentHere || !next)) add(n, `\`${head[1]}\` starts a block, so this line must end with a colon (:).`);
      }
      if (/^else\s+if\b/.test(t)) add(n, 'Python writes `elif`, not `else if`.');
      const cond = t.match(/^(?:if|elif|while)\s+(.*?):?\s*$/);
      if (cond && /(?:^|[^=!<>+\-*/%&|^:])=(?!=)/.test(cond[1]) && !/:=/.test(cond[1])) add(n, `\`${cond[1].replace(/:$/, '').trim()}\` stores a value instead of comparing. To compare, write ==.`);
      if (/^print\s+["'\w]/.test(t) && !/^print\s*\(/.test(t) && !/^print\s*=/.test(t)) add(n, 'In Python 3, print is a function: write print(…).');
      if (/[;{]\s*$/.test(t) && /^(?:if|for|while|def|else|elif)\b/.test(t)) add(n, 'Python marks blocks with a colon and indentation, not { or ;.');
      if (/&&|\|\|/.test(raw[k]) && /&&|\|\|/.test(l)) add(n, 'Python writes `and` and `or`, not && and ||.');
    });
  }

  // Blocks closed by a word: Ruby's `end`, and the shell's fi / done / esac.
  if (language === 'ruby') {
    const stack = [];
    lines.forEach((l, k) => {
      const t = l.trim();
      // A block opens with one of these at the start of the line (a trailing `if` is a modifier), or with `do`.
      if (/^def\s+[\w.?!]+(?:\([^)]*\))?\s*=(?!=)/.test(t)) return; // an endless def (Ruby 3) has no end
      if (/^(?:def|class|module|if|unless|while|until|case|begin|for)\b/.test(t) || /(?:^|=\s*)(?:if|unless|case|begin)\b/.test(t) && /=\s*(?:if|unless|case|begin)\b/.test(t) || /\bdo(?:\s*\|[^|]*\|)?\s*$/.test(t)) {
        if (!/\bend\s*$/.test(t) || /\bdo\b/.test(t) && !/\bend\b/.test(t)) stack.push({ word: t.split(/\s+/)[0], line: k + 1 });
      }
      if (/^end\b/.test(t)) { if (!stack.pop()) add(k + 1, 'This `end` has no block to close.'); }
    });
    if (stack.length > 3) add(stack[0].line, `${stack.length} blocks are never closed with \`end\`; the first is this \`${stack[0].word}\`.`);
    else for (const o of stack) add(o.line, `This \`${o.word}\` block is never closed with \`end\`.`);
  }
  if (language === 'shell') {
    const CLOSE = { if: 'fi', for: 'done', while: 'done', until: 'done', case: 'esac' };
    const stack = [];
    lines.forEach((l, k) => {
      for (const m of l.matchAll(/(?:^|[;&|]\s*|\bthen\s+|\bdo\s+|\belse\s+)(if|for|while|until|case|fi|done|esac)\b/g)) {
        const w = m[1];
        if (CLOSE[w]) stack.push({ word: w, line: k + 1 });
        else {
          const top = stack[stack.length - 1];
          if (!top) add(k + 1, `This \`${w}\` has no block to close.`);
          else if (CLOSE[top.word] !== w) add(k + 1, `This \`${w}\` closes the \`${top.word}\` on line ${top.line}, which needs \`${CLOSE[top.word]}\`.`);
          else stack.pop();
        }
      }
    });
    if (stack.length > 3) add(stack[0].line, `${stack.length} blocks are never closed; the first is this \`${stack[0].word}\`, which needs \`${CLOSE[stack[0].word]}\`.`);
    else for (const o of stack) add(o.line, `This \`${o.word}\` is never closed with \`${CLOSE[o.word]}\`.`);
  }

  return problems.sort((a, b) => a.line - b.line).slice(0, max);
}
