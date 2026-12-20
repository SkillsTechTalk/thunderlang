// Color for terminal blocks in the docs (```sh / ```bash / ```console, and ```text output), matching the thunder CLI's
// own colors (compiler/src/term.mjs): commands to type in cyan, ✓ green, ✗ red, ! and ◆ yellow, labels in bold,
// comments dimmed. Display only: the text is unchanged, and every mark also has its words.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const span = (cls: string, s: string) => `<span class="${cls}">${esc(s)}</span>`;

const SHELL = new Set(["sh", "bash", "shell", "zsh", "console", "terminal"]);
const OUTPUT = new Set(["text", "txt", "output"]);

/**
 * One shell line: `$ ` prompt, the command and its sub-command, --flags, "quoted text", and a trailing # comment.
 * `open` is the quote a line above left open (text over several lines); every character of the line is kept.
 */
function shellLine(line: string, open: string | null = null): { html: string; open: string | null } {
  // Where the quote that starts at `from` (inside it) ends, or -1. In double quotes a backslash keeps the next quote.
  const closes = (quote: string, from: number) => { for (let i = from; i < line.length; i++) { if (quote === '"' && line[i] === "\\") i++; else if (line[i] === quote) return i; } return -1; };
  let lead = "";
  let start = 0;
  if (open) {
    const end = closes(open, 0);
    if (end < 0) return { html: span("tok-str", line), open };
    lead = span("tok-str", line.slice(0, end + 1));
    start = end + 1;
  }
  let left: string | null = null;
  // The comment starts at a " #" that is not inside quotes.
  let q: string | null = null, cut = -1;
  for (let i = start; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && q !== "'") { i++; continue; }
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) { cut = i; break; }
  }
  const code = line.slice(start, cut >= 0 ? cut : undefined);
  const comment = cut >= 0 ? line.slice(cut) : "";
  let out = "";
  const parts = code.match(/\s+|"(?:\\[^]|[^"\\])*"|'[^']*'|["'][^]*$|(?:\\[^]|[^\s"'\\])+|\\/g) ?? [];
  let word = open ? 1 : 0, first = "";
  for (const p of parts) {
    if (/^\s+$/.test(p)) { out += p; continue; }
    if (word === 0 && p === "$") { out += span("term-dim", p); continue; }
    word++;
    if (word === 1) first = p;
    if (/^["']/.test(p)) { out += span("tok-str", p); if (p.length < 2 || closedQuote(p) === false) left = p[0]; }
    else if (/^--?[A-Za-z]/.test(p)) out += span("term-flag", p);
    else if (word === 1) out += span(p === "thunder" ? "term-cmd" : "term-prog", p);
    else if (word === 2 && first === "thunder" && /^[a-z][a-z-]*$/.test(p)) out += span("term-sub", p);
    else out += esc(p);
  }
  return { html: lead + out + (comment ? span("tok-comment", comment) : ""), open: left };
}

/** Does a quoted part end with its own quote (one that no backslash keeps)? */
const closedQuote = (p: string) => new RegExp(p[0] === '"' ? '^"(?:\\\\[^]|[^"\\\\])*"$' : "^'[^']*'$").test(p);

/** One line of output: marks, labels, thunder commands, money and numbers, quoted text. */
function outputLine(line: string): string {
  if (/^\s*\$ /.test(line)) return shellLine(line).html;
  let m: RegExpMatchArray | null;
  // A leading mark.
  const lead = line.match(/^(\s*)([✓✗!◆■▶⏱⚡·→])(?=\s|$)/);
  let out = "";
  let rest = line;
  if (lead) {
    const cls = { "✓": "term-ok", "■": "term-ok", "✗": "term-bad", "!": "term-warn", "◆": "term-warn", "⚡": "term-warn", "▶": "term-cmd", "⏱": "term-cmd", "·": "term-dim", "→": "term-dim" }[lead[2]] ?? "";
    out += esc(lead[1]) + span(cls, lead[2]);
    rest = line.slice(lead[0].length);
  }
  // A result word or a [tag] at the start: PASS and OK green, FAIL and BLOCK red, [warning] yellow.
  const word = rest.match(/^(\s*)(PASS|OK|FAIL|BLOCK|ERROR|\[(?:warning|error|info|note)\])(?=\s|:|$)/);
  if (word) {
    out += esc(word[1]) + span(/PASS|OK/.test(word[2]) ? "term-ok" : /warning|info|note/.test(word[2]) ? "term-warn" : "term-bad", word[2]);
    rest = rest.slice(word[0].length);
  }
  // "name = …" at the start, as in a grammar or a setting: the name is a label.
  const named = rest.match(/^(\s*)([a-z][\w-]*)(?=\s+=\s)/);
  if (named) { out += esc(named[1]) + span("tok-field", named[2]); rest = rest.slice(named[0].length); }

  if ((m = rest.match(/^(\s*)([A-Z][A-Za-z ]{1,22}:)(?=\s|$)/))) { out += esc(m[1]) + span("term-label", m[2]); rest = rest.slice(m[0].length); }
  // Inline: thunder commands, quoted text, money and numbers.
  // A command is "thunder <verb>" and the words after it, one space apart; box-drawing and two spaces end it, and a
  // sentence's closing punctuation is left out of it.
  const re = /(thunder (?:new|run|build|test|check|format|read|try|why|help|doctor|completion|replay|init|review|same|trace|write|verify|repo|thunderize)(?!\w)(?: [^\s─│▶◀┘└┌┐├┤]+)*)|("[^"\n]*")|(\$-?\d[\d,]*(?:\.\d+)?|(?<![\w.])-?\d+(?:\.\d+)?%?(?![\w.]))|([─│┌┐└┘├┤┬┴┼═║▶◀►◄▼▲→←↓↑]+|-+>(?=\s|$)|(?<=\s|^)<-+)/g;
  let last = 0;
  for (const x of rest.matchAll(re)) {
    out += esc(rest.slice(last, x.index));
    if (x[1]) {
      const trail = x[1].match(/[.?!,;)]+$/)?.[0] ?? "";
      out += span("term-cmd", x[1].slice(0, x[1].length - trail.length)) + esc(trail);
    } else out += x[2] ? span("tok-str", x[2]) : x[3] ? span("tok-num", x[3]) : span("term-line", x[4]); // (a drawing's lines and arrows have their own color)
    last = (x.index ?? 0) + x[0].length;
  }
  out += esc(rest.slice(last));
  // A heading-like first line ("What happened", "Thunder™ doctor") is bold.
  return /^[A-Z][^:.]{0,58}$/.test(line) && !lead && !/\d/.test(line) ? `<span class="term-label">${out}</span>` : out;
}

/** Markdown (marked) code renderer for terminal blocks; false for anything else. */
export function terminalCodeRenderer({ text, lang }: { text: string; lang?: string }): string | false {
  const label = (lang || "").trim().toLowerCase();
  const kind = SHELL.has(label) ? "shell" : OUTPUT.has(label) ? "output" : null;
  if (!kind) return false;
  let open: string | null = null;
  const lines = text.replace(/\n$/, "").split("\n").map((l) => {
    if (kind !== "shell") return outputLine(l);
    const r = shellLine(l, open);
    open = r.open;
    return r.html;
  });
  return `<pre class="terminal-code"><code>${lines.join("\n")}</code></pre>\n`;
}
