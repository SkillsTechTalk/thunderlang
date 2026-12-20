// Which language is this pasted snippet, and is it code at all?
//
// detectLanguage (read.mjs) recognises whole files and functions by their declarations. People also paste snippets:
// a loop, two lines of a script, one call. This scores every language by the words and marks only it uses
// (`System.out.println` is Java, `fmt.Println` is Go, `elif` is Python, `let mut` is Rust), so a snippet with no
// declaration still gets a language, with how sure the guess is and the runner-up.
//
// It also says when the text is not code a reader can read: nothing, prose, JSON, HTML, YAML, or binary. A Markdown
// paste (a chat answer, a README) is reduced to the code inside its ``` fences, with the fence's language as a hint.
//
// Browser-safe, deterministic, and linear-time: each pattern is a plain regular expression with no nested
// repetition, run over text that is capped in length first (MAX_SCAN), so a hostile paste cannot stall a page.

/** Only this much of a paste is scored: the language is clear long before. */
export const MAX_SCAN = 20000;

// [language, weight, pattern]. Strong marks (only one language writes them) weigh 5 to 10; shared ones 1 to 3.
const SIGNALS = [
  // Python
  ['python', 5, /^[ \t]*(?:async[ \t]+)?def[ \t]+\w+[ \t]*\([^)\n]*\)[^:\n]*:[ \t]*$/m],
  ['python', 4, /^[ \t]*(?:if|elif|while|with|try|else|except|finally)\b[^{};\n]*:[ \t]*(?:#[^\n]*)?$/m],
  ['python', 5, /\bfor[ \t]+\w+(?:[ \t]*,[ \t]*\w+)*[ \t]+in[ \t]+[^:{};\n]+:[ \t]*$/m],
  ['python', 5, /^[ \t]*from[ \t]+[\w.]+[ \t]+import\b/m],
  ['python', 2, /^[ \t]*import[ \t]+[\w.]+(?:[ \t]+as[ \t]+\w+)?[ \t]*$/m],
  ['python', 5, /\belif\b|\basync[ \t]+def\b|\bself\.\w+[ \t]*=|__init__|__name__/],
  ['python', 5, /\[[^\]\n]*\bfor[ \t]+\w+[ \t]+in\b[^\]\n]*\]/],
  ['python', 3, /\b(?:None|True|False)\b/],
  ['python', 2, /\bprint\([^)]*\)[ \t]*$/m],
  ['python', 3, /\brange\(\d|\blen\(\w+\)|\b(?:not|and|or)[ \t]+\w/],
  ['python', 3, /^[ \t]*#(?![!\[{]|include|define|region)[^\n]*$/m],
  ['python', 3, /^[ \t]*def[ \t]+\w+[ \t]*\([^)\n]*\)[ \t]*$/m], // a def missing its colon is still Python
  // JavaScript (TypeScript shares these: see below)
  ['javascript', 2, /\b(?:const|let|var)[ \t]+[\w$]+[ \t]*=/],
  ['javascript', 6, /\bconsole\.(?:log|error|warn|info|table)\(/],
  ['javascript', 5, /\bdocument\.\w|\bwindow\.\w|\bmodule\.exports\b|\brequire\(['"]/],
  ['javascript', 4, /===|!==/],
  ['javascript', 3, /\bfunction\b[ \t]*[\w$]*[ \t]*\([^)]*\)[ \t]*\{/],
  ['javascript', 3, /\bundefined\b|\.addEventListener\(|\bJSON\.(?:parse|stringify)\(|\bawait[ \t]+fetch\(/],
  ['javascript', 3, /\bfor[ \t]*\([ \t]*(?:const|let|var)\b/],
  ['javascript', 2, /\([^()\n]*\)[ \t]*=>|\b\w+[ \t]*=>/],
  ['javascript', 4, /\bconstructor[ \t]*\([^)]*\)[ \t]*\{|\bthis\.\w+[ \t]*=[^=]/],
  // TypeScript
  ['typescript', 6, /[\w)][ \t]*\??:[ \t]*(?:number|string|boolean|any|unknown|void|never)\b/],
  ['typescript', 5, /^[ \t]*(?:export[ \t]+)?type[ \t]+\w+(?:<[^>\n]*>)?[ \t]*=/m],
  ['typescript', 4, /^[ \t]*(?:export[ \t]+)?interface[ \t]+\w+[^{\n]*\{[^}]*\w\??:/m],
  ['typescript', 4, /\bas[ \t]+(?:const|string|number|unknown|any)\b|\breadonly[ \t]+\w+[ \t]*:/],
  ['typescript', 5, /\b(?:const|let|var)[ \t]+\w+[ \t]*:[ \t]*[\w<>[\]|. ]+=/],
  // Java
  ['java', 8, /\bSystem\.(?:out|err)\.print/],
  ['java', 5, /\bnew[ \t]+(?:ArrayList|HashMap|HashSet|LinkedList|Scanner|StringBuilder)\b/],
  ['java', 5, /@Override\b|\bString\[\][ \t]+\w|\bextends[ \t]+\w+[ \t]+implements\b/],
  ['java', 4, /\b(?:public|private|protected)[ \t]+(?:static[ \t]+)?(?:final[ \t]+)?(?:void|String|boolean|int|long|double)[ \t]+\w+[ \t]*\(/],
  ['java', 3, /\bString[ \t]+\w+[ \t]*[=;,)]|\bList<String>|\bMap<String,|\bboolean\b|\bfinal[ \t]+\w/],
  ['java', 2, /\bfor[ \t]*\([ \t]*int[ \t]+\w+[ \t]*=/],
  ['java', 5, /\bInteger\.parseInt\(|\bNumberFormatException\b|\.equals\(|\.length\(\)|\bScanner\(/],
  // C#
  ['csharp', 8, /\bConsole\.(?:WriteLine|Write|ReadLine)\(|\busing[ \t]+System\b|\{[ \t]*get;[ \t]*(?:private[ \t]+)?set;/],
  ['csharp', 6, /\bforeach[ \t]*\([ \t]*(?:var|string|int)\b/],
  ['csharp', 5, /\b(?:public|private|internal|protected)[ \t]+(?:static[ \t]+)?(?:async[ \t]+)?(?:override[ \t]+)?(?:string|bool|decimal|Task|void|int|var)[ \t?]+\w+[ \t]*(?:\(|=>)/],
  ['csharp', 5, /\bswitch[ \t]*\{|=>[ \t]*\w+[ \t]+switch\b|\$"[^"\n]*\{/],
  ['csharp', 4, /\bnamespace[ \t]+[\w.]+|\bList<string>|\bDictionary<|\bstring[ \t]+\w+[ \t]*[=;,)]|\bvar[ \t]+\w+[ \t]*=[ \t]*new\b/],
  ['csharp', 2, /\bfor[ \t]*\([ \t]*int[ \t]+\w+[ \t]*=/],
  ['csharp', 5, /\b(?:int|decimal|double)\.(?:Parse|TryParse)\(|\bFormatException\b|\.Length\b|\bstring\.(?:IsNullOrEmpty|Join|Format)\(/],
  // Go
  ['go', 8, /\bfmt\.(?:Print|Sprint|Fprint|Errorf)\w*\(|\bif[ \t]+err[ \t]*!=[ \t]*nil\b/],
  ['go', 6, /^[ \t]*package[ \t]+\w+[ \t]*$/m],
  ['go', 5, /\bfunc[ \t]+(?:\([^)]*\)[ \t]*)?\w+[ \t]*\(|\bfor[ \t]+[\w, ]+:=/],
  ['go', 4, /[\w)\]][ \t]*:=[ \t]*\S/],
  ['go', 3, /\bnil\b|\bmake\(\[\]|\bchan[ \t]+\w|\bgo[ \t]+func\b|\bdefer[ \t]+\w/],
  // Rust
  // Rattle: Rust with contracts (requires { … }, ensures { … }, ghost, prove!)
  ['rattle', 16, /^[ \t]*(?:requires|ensures)\*?[ \t]*(?:\w+[ \t]*)?\{/m],
  ['rattle', 16, /\bprove![ \t]*\{|^[ \t]*ghost[ \t]+(?:\w+[ \t]*[:=][ \t]*)?\{|^#!?\[(?:dialect\(Rust\)|total|never_panics|unconfined)\]/m],
  ['rust', 6, /\b(?:println|print|format|vec|panic|assert|assert_eq|eprintln|write|writeln)!\(|\blet[ \t]+mut\b/],
  ['rust', 6, /\b(?:pub[ \t]+)?fn[ \t]+\w+|\bimpl\b[^\n{]*\{|\buse[ \t]+(?:std|crate)::/],
  ['rust', 4, /&str\b|\bString::from\(|\bOption<|\bResult<|\bSome\(|\bOk\(|\bErr\(|\bSelf\b|&mut[ \t]/],
  ['rust', 3, /\bmatch[ \t]+[\w.]+[ \t]*\{[^}]*=>/],
  ['rust', 6, /\d\.\.=\d|=[ \t]*if[ \t]+[^({\n]+\{[^}\n]*\}[ \t]*else[ \t]*\{/],
  // Ruby
  ['ruby', 6, /\bdo[ \t]*\|[^|\n]*\||\belsif\b|\bputs\b|\battr_(?:reader|accessor|writer)\b/],
  ['ruby', 4, /^[ \t]*def[ \t]+[\w.?!]+(?:\([^)]*\))?[ \t]*$/m],
  ['ruby', 3, /^[ \t]*end[ \t]*$/m],
  ['ruby', 3, /#\{[^}\n]*\}|\bunless\b|\.each\b|\brequire[ \t]+['"]|@\w+[ \t]*=/],
  ['ruby', 6, /\{[ \t]*\|\w+(?:,[ \t]*\w+)*\|/],
  ['ruby', 6, /^[ \t]*when\b[^\n]*\bthen\b/m],
  // PHP
  ['php', 10, /<\?php/],
  ['php', 6, /\$this->|\bfunction[ \t]+\w+[ \t]*\([ \t]*(?:\??\w+[ \t]+)?\$/],
  ['php', 4, /\$\w+[ \t]*(?:=|->|\.=)|\becho\b[^\n]*;[ \t]*$|\(\s*\$\w+|\.[ \t]*\$\w+/m],
  // Kotlin
  ['kotlin', 6, /\bfun[ \t]+(?:<[^>]*>[ \t]*)?[\w.]+[ \t]*\(|\bdata[ \t]+class\b|\?\.let\b/],
  ['kotlin', 5, /\bwhen[ \t]*(?:\([^)\n]*\))?[ \t]*\{[^}]*->/],
  ['kotlin', 3, /\bval[ \t]+\w+|\bvar[ \t]+\w+[ \t]*:[ \t]*[A-Z]\w*|\bprintln\(/],
  ['kotlin', 6, /=[ \t]*if[ \t]*\([^)\n]*\)[ \t]*[^{\n]+\belse\b/],
  // Swift
  ['swift', 8, /\bimport[ \t]+(?:Foundation|UIKit|SwiftUI)\b|\bguard[ \t]+let\b|\bif[ \t]+let\b/],
  ['swift', 6, /\bfunc[ \t]+\w+[ \t]*\([^)\n]*\w[ \t]*:[ \t]*\w|\bfunc[ \t]+\w+[ \t]*\([^)\n]*\)[ \t]*->/],
  ['swift', 3, /\\\(\w+\)|\blet[ \t]+\w+[ \t]*(?::[ \t]*[A-Z]\w*)?[ \t]*=[^=\n;]*$/m],
  ['swift', 2, /\bprint\([^)]*\)[ \t]*$/m],
  ['swift', 6, /\d\.\.\.\d|\d\.\.<\d/],
  // C and C++
  ['c', 6, /^[ \t]*#[ \t]*include[ \t]*<(?:stdio|stdlib|string|math|stdbool|stdint)\.h>/m],
  ['c', 5, /\bprintf\(|\bmalloc\(|\bfree\(|\bscanf\(/],
  ['c', 3, /\bint[ \t]+main[ \t]*\(|\bchar[ \t]*\*/],
  ['c', 5, /^[ \t]*(?:typedef[ \t]+)?struct[ \t]+\w+[ \t]*\{/m],
  ['cpp', 8, /\bstd::|\bcout[ \t]*<<|\bcin[ \t]*>>|#[ \t]*include[ \t]*<(?:iostream|vector|string|map|memory|algorithm)>/],
  ['cpp', 4, /\btemplate[ \t]*<|\bnullptr\b|\bauto[ \t]+\w+[ \t]*=/],
  ['cpp', 6, /^[ \t]*(?:public|private|protected):[ \t]*$|\bexplicit[ \t]+\w+\(|\)[ \t]*:[ \t]*\w+_\(/m],
  // SQL
  ['sql', 6, /^[ \t]*(?:SELECT|INSERT[ \t]+INTO|UPDATE|DELETE[ \t]+FROM|CREATE[ \t]+(?:TABLE|VIEW|INDEX)|ALTER[ \t]+TABLE|WITH)\b/im],
  ['sql', 3, /\bFROM[ \t]+\w+|\bWHERE\b|\bGROUP[ \t]+BY\b|\bORDER[ \t]+BY\b|\bJOIN\b|\bSET[ \t]+\w+[ \t]*=/],
  // Shell
  ['shell', 10, /^#!/],
  ['shell', 6, /^[ \t]*(?:done|fi|esac)[ \t]*$|;[ \t]*(?:then|do)[ \t]*$/m],
  ['shell', 5, /\|[ \t]*(?:grep|sort|head|tail|wc|awk|sed|xargs|cut|uniq)\b/],
  ['shell', 4, /^[ \t]*(?:echo|ls|cd|grep|cat|export|sudo|apt(?:-get)?|brew|mkdir|rm|chmod|curl|wget|source)\b(?![ \t]*[=(:.])/m],
  ['shell', 2, /\$\{\w+\}|\$\w+/],
];

// Marks that rule a language out (a Python file has no `;` line ends or `{` blocks; Go and Python no `;`).
const AGAINST = [
  ['python', 4, /[;{][ \t]*$/m],
  ['python', 3, /\b(?:const|let|var)[ \t]+\w+[ \t]*=|===/],
  ['ruby', 3, /[;{][ \t]*$/m],
  ['ruby', 5, (t) => /^[ \t]*def\b/m.test(t) && !/^[ \t]*end\b/m.test(t)], // Ruby closes every def with end
  ['ruby', 3, /^[ \t]*def[^\n]*:[ \t]*$/m],
  ['python', 5, /^[ \t]*when\b|^[ \t]*end[ \t]*$|=[ \t]*if[ \t]*\(/m],
  ['go', 2, /;[ \t]*$/m],
  ['javascript', 3, /^[ \t]*(?:def|fn|func|fun)[ \t]/m],
  ['javascript', 4, /\bSystem\.out\.|\bConsole\.Write|\bfmt\.Print/],
  ['shell', 4, (t) => /[;{][ \t]*$/m.test(t) && !/\b(?:then|do|fi|done|esac)\b/.test(t)],
];

/** The languages this guesser can name. */
export const GUESSABLE = [...new Set(SIGNALS.map(([l]) => l))];

/**
 * The code inside a Markdown paste: the ``` (or ~~~) fenced blocks, joined, and the first fence's language word
 * ("```python"). Null when the text has no fences.
 */
export function codeFromMarkdown(text) {
  const blocks = [...String(text).matchAll(/^[ \t]*(```|~~~)[ \t]*([\w#+-]*)[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm)];
  if (!blocks.length) return null;
  return { code: blocks.map((b) => b[3]).join('\n').replace(/\n+$/, ''), hint: blocks.find((b) => b[2])?.[2]?.toLowerCase() || null, blocks: blocks.length };
}

const FENCE_WORDS = { py: 'python', python: 'python', js: 'javascript', javascript: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', typescript: 'typescript', java: 'java', cs: 'csharp', csharp: 'csharp', 'c#': 'csharp', go: 'go', golang: 'go', rs: 'rust', rt: 'rattle', rattle: 'rattle', rust: 'rust', rb: 'ruby', ruby: 'ruby', php: 'php', kt: 'kotlin', kotlin: 'kotlin', swift: 'swift', c: 'c', cpp: 'cpp', 'c++': 'cpp', sql: 'sql', sh: 'shell', bash: 'shell', shell: 'shell', zsh: 'shell' };
/** A ```fence word as a language name, or null. */
export const fenceLanguage = (word) => (word && FENCE_WORDS[word.toLowerCase()]) || null;

/**
 * What kind of text this is: 'empty', 'binary', 'json', 'html', 'yaml', 'prose', or 'code'. Only 'code' is worth
 * reading; each other kind gets its own plain explanation.
 */
export function textKind(text) {
  const s = String(text).slice(0, MAX_SCAN);
  const t = s.trim();
  if (!t) return 'empty';
  let odd = 0;
  // Control characters, replacement characters, and lone halves of a surrogate pair count; emoji (whole pairs) do not.
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const d = s.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) { i++; continue; } odd++; continue; }
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 0xfffd || (c >= 0xdc00 && c <= 0xdfff)) odd++;
  }
  if (odd > Math.max(2, s.length * 0.02)) return 'binary';
  if (/^[{[]/.test(t) && /[}\]]$/.test(t) && String(text).length <= 2_000_000) { try { JSON.parse(String(text)); return 'json'; } catch { /* not JSON: object literal or code */ } }
  if (/^<(?:!doctype\s+html|html|head|body|div|span|p|a|ul|table|section|main|nav|header|footer|form|template)\b/i.test(t) && /<\/\w+>/.test(t) && !/<\?php/.test(t)) return 'html';
  const lines = t.split('\n').filter((l) => l.trim() && !/^\s*#/.test(l));
  if (lines.length >= 2 && lines.filter((l) => /^\s*(?:-\s+)?[\w"'.-]+:(?:\s|$)/.test(l) || /^\s*-\s+\S/.test(l)).length / lines.length > 0.8 && !/[;{}()]\s*$/m.test(t)) return 'yaml';
  // Prose: sentences of words with almost none of the marks code is made of.
  const marks = (t.match(/[{}()[\];=<>]/g) ?? []).length;
  const words = (t.match(/[A-Za-z]{2,}/g) ?? []).length;
  if (words >= 4 && marks / t.length < 0.01 && /[A-Za-z][.!?](?:\s|$)/.test(t) && guessLanguage(t).score < 5) return 'prose';
  return 'code';
}

/**
 * The most likely language of a snippet: { language, score, sure, runnerUp, ranked }. `sure` is false when the top score is
 * low or close to the runner-up; the page then says it is a guess and asks. language is null when nothing matched.
 */
export function guessLanguage(text) {
  const s = String(text).slice(0, MAX_SCAN);
  const score = Object.fromEntries(GUESSABLE.map((l) => [l, 0]));
  for (const [lang, w, re] of SIGNALS) if (re.test(s)) score[lang] += w;
  for (const [lang, w, re] of AGAINST) if (score[lang] > 0 && (typeof re === 'function' ? re(s) : re.test(s))) score[lang] -= w;
  // TypeScript is JavaScript plus types: only types make it TypeScript, and then JavaScript's marks count for it too.
  if (score.typescript > 0) score.typescript += Math.max(0, score.javascript);
  // C++ is C plus its own marks.
  if (score.cpp > 0) score.cpp += Math.max(0, score.c);
  const ranked = Object.entries(score).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { language: null, score: 0, sure: false, runnerUp: null, ranked: [] };
  const [[language, top], second] = ranked;
  return { language, score: top, sure: top >= 4 && (!second || top - second[1] >= 3), runnerUp: second?.[0] ?? null, ranked: ranked.map(([l]) => l) };
}
