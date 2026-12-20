// Code blocks in the docs, shown as small editor windows: a title bar that says what the block is (Thunder, Terminal,
// Output, Python, thunder.toml, Diagram…) and a Copy button, over the colored code. Display only: the code text is
// unchanged, so what you copy is exactly what the doc says.
import { thunderCodeRenderer, tokenizeLine } from "./thunder-tokens";
import { terminalCodeRenderer } from "./terminal-tokens";
import { sourceLang, tokenizeSource } from "./source-tokens.mjs";
import { guessLanguage } from "../../compiler/src/guess-language.mjs";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const span = (cls: string, s: string) => `<span class="${cls}">${esc(s)}</span>`;

const tokensHtml = (tokens: { text: string; cls?: string }[]) => tokens.map((t) => (t.cls ? span(t.cls, t.text) : esc(t.text))).join("");

const NAMES: Record<string, string> = {
  python: "Python", py: "Python", typescript: "TypeScript", ts: "TypeScript", tsx: "TypeScript", javascript: "JavaScript",
  js: "JavaScript", jsx: "JavaScript", java: "Java", csharp: "C#", cs: "C#", go: "Go", rust: "Rust", rattle: "Rattle", kotlin: "Kotlin",
  sql: "SQL", ruby: "Ruby", php: "PHP", swift: "Swift", lua: "Lua", css: "CSS", json: "JSON", yaml: "YAML", yml: "YAML",
  toml: "TOML", markdown: "Markdown", md: "Markdown",
};

/** JSON, YAML, and TOML: keys, strings, numbers and true/false, [sections], and # comments. */
function configLine(line: string): string {
  const m = line.match(/^(\s*)(\[[^\]]*\])(\s*(#.*)?)$/);
  if (m) return esc(m[1]) + span("syn-type", m[2]) + (m[4] ? esc(m[3].slice(0, m[3].length - m[4].length)) + span("syn-com", m[4]) : esc(m[3]));
  let out = "";
  const re = /("(?:[^"\\]|\\.)*"|'[^']*')(\s*:)?|((?<=^\s*(?:- )?)[A-Za-z_][\w.-]*)(?=\s*[:=])|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b|(\s#.*$|^#.*$)/g;
  let last = 0;
  for (const x of line.matchAll(re)) {
    out += esc(line.slice(last, x.index));
    if (x[1]) out += x[2] ? span("syn-var", x[1]) + esc(x[2]) : span("syn-str", x[1]);
    else if (x[3]) out += span("syn-var", x[3]);
    else if (x[4]) out += span("syn-num", x[4]);
    else if (x[5]) out += span("syn-const", x[5]);
    else out += span("syn-com", x[6]);
    last = (x.index ?? 0) + x[0].length;
  }
  return out + esc(line.slice(last));
}

/** How many colors a rendered block is drawn in: one per token class, plus one when some text has no class. */
const colorCount = (html: string) => new Set([...html.matchAll(/<span class="([^"]+)"/g)].map((m) => m[1]).filter((c) => c !== "term-label")).size + (html.replace(/<span[^>]*>[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").trim() ? 1 : 0);

const COMMAND_LINE = /^\s*(?:\$ )?(?:thunder|openthunder|npm|npx|node|git|gh|pip3?|python3?|cd|brew|curl|dotnet|go|cargo|java|javac|mvn|gradle|yarn|pnpm|bun|deno|z3|mkdir|ls|cat|echo|export)(?:\s|$)/;
/** Every line is a command to type (or a # comment, or a line a backslash continues): a terminal, though unlabeled. */
function allCommands(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim());
  let continued = false, commands = 0;
  for (const l of lines) {
    const ok = continued || /^\s*#/.test(l) || (COMMAND_LINE.test(l) && !/^\s*[a-z0-9-]+(?: [a-z0-9.-]+)?: /.test(l));
    if (!ok) return false;
    if (!continued && !/^\s*#/.test(l)) commands++;
    continued = /\\\s*$/.test(l);
  }
  return commands > 0;
}

/** One line of a diff: added green, removed red, the @@ and file lines dimmed; the rest in the code's own colors. */
function diffLine(line: string): string {
  if (/^(?:\+\+\+|---|@@|diff |index )/.test(line)) return span("term-dim", line);
  if (line.startsWith("+")) return span("term-ok", line);
  if (line.startsWith("-")) return span("term-bad", line);
  const g = guessLanguage(line);
  return tokensHtml(tokenizeSource(line, g.language && sourceLang(g.language) ? g.language : "python"));
}

/** One line that is only names: `a, b, c`, `group.member  group.other`, or `word word word`. */
function namesLine(line: string): string {
  const listed = /[,.]/.test(line);
  let first = true;
  return line.replace(/[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*/g, (name) => {
    const parts = name.split(".");
    const html = parts.length > 1 ? parts.map((p, i) => span(i < parts.length - 1 ? "syn-type" : "syn-var", p)).join(".") : span(first && !listed ? "syn-kw" : "syn-var", name);
    first = false;
    return html;
  });
}

/** One line of a form or a list of parts: "Label:" at the start, and a (note) at the end. */
function notedLine(line: string): string {
  const m = line.match(/^(\s*)([^:()]{1,80}:)?(.*?)(\s*\([^()]*\))?$/);
  if (!m) return esc(line);
  return esc(m[1]) + (m[2] ? span("tok-field", m[2]) : "") + esc(m[3]) + (m[4] ? span("tok-comment", m[4]) : "");
}

/** One line of CSS: selectors and at-rules, properties, numbers and colors, quoted text, comments. */
function cssLine(line: string): string {
  let out = "", last = 0;
  const re = /(\/\*.*?\*\/|\/\*.*$)|("[^"]*"|'[^']*')|(--[\w-]+|[a-z-]+(?=\s*:))|(#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|deg)?)|(@[\w-]+|[.:#]?[A-Za-z][\w-]*(?=[^;]*\{))/g;
  for (const x of line.matchAll(re)) {
    out += esc(line.slice(last, x.index));
    out += x[1] ? span("syn-com", x[1]) : x[2] ? span("syn-str", x[2]) : x[3] ? span("syn-var", x[3]) : x[4] ? span("syn-num", x[4]) : span("syn-type", x[5]);
    last = (x.index ?? 0) + x[0].length;
  }
  return out + esc(line.slice(last));
}

/** One line of Markdown: headings, list marks, `code`, and links. */
function markdownLine(line: string): string {
  if (/^\s*#{1,6}\s/.test(line)) return span("syn-kw", line);
  let out = "", last = 0;
  for (const x of line.matchAll(/(^\s*(?:[-*+]|\d+\.)(?=\s))|(`[^`]*`)|(\[[^\]]*\]\([^)]*\))|(\*\*[^*]+\*\*)/g)) {
    out += esc(line.slice(last, x.index));
    out += x[1] ? span("syn-kw", x[1]) : x[2] ? span("syn-str", x[2]) : x[3] ? span("syn-var", x[3]) : span("syn-type", x[4]);
    last = (x.index ?? 0) + x[0].length;
  }
  return out + esc(line.slice(last));
}

const looksLikeDiagram = (t: string) => /[─│┌┐└┘├┤▶◀►→←↓↑]|-->|──|\|\s*$/m.test(t);

/** The title bar's words for a block, from its fence label and, for thunder.toml and the like, its first lines. */
function titleFor(lang: string, text: string, kind: string): string {
  if (kind === "thunder") return "Thunder";
  if (kind === "shell") return "Terminal";
  if (kind === "output") return "Output";
  if (kind === "diagram") return "Diagram";
  if (lang === "toml" && /^\[project\]/m.test(text)) return "thunder.toml";
  return NAMES[lang] ?? (lang ? lang : "Text");
}

/** marked's code renderer: every fenced block becomes a code window. */
export function docCodeRenderer({ text, lang }: { text: string; lang?: string }): string {
  let label = (lang || "").trim().toLowerCase().split(/\s+/)[0];
  const body = text.replace(/\n$/, "");
  let kind = "code";
  let pre = thunderCodeRenderer({ text, lang: label });
  if (pre) kind = "thunder";
  // A block labeled as text that is only commands to type is a terminal.
  if (!pre && /^(text|txt)$/.test(label) && allCommands(body)) { pre = terminalCodeRenderer({ text, lang: "sh" }) || ""; if (pre) kind = "shell"; }
  if (!pre) {
    pre = terminalCodeRenderer({ text, lang: label });
    if (pre) kind = /^(text|txt|output)$/.test(label) ? (looksLikeDiagram(body) && /[─│┌└]|──/.test(body) ? "diagram" : "output") : "shell";
  }
  if (!pre && ["json", "yaml", "yml", "toml"].includes(label)) {
    pre = `<pre class="config-code"><code>${body.split("\n").map(configLine).join("\n")}</code></pre>`;
  }
  if (!pre && label && sourceLang(label)) {
    const html = tokenizeSource(body, label).map((t) => (t.cls ? span(t.cls, t.text) : esc(t.text))).join("");
    pre = `<pre class="source-code"><code>${html}</code></pre>`;
  }
  // No label: name the language from the code itself (only when sure), so an unlabeled fence still gets its colors.
  if (!pre && !label && !looksLikeDiagram(body)) {
    const g = guessLanguage(body);
    if (g.sure && g.language) {
      pre = g.language === "shell" ? terminalCodeRenderer({ text, lang: "sh" }) || "" : `<pre class="source-code"><code>${tokenizeSource(body, g.language).map((t) => (t.cls ? span(t.cls, t.text) : esc(t.text))).join("")}</code></pre>`;
      if (pre) { kind = g.language === "shell" ? "shell" : "code"; label = g.language === "shell" ? "" : g.language; }
    }
  }
  // What is left has no label, or one with no colors of its own. Nothing is shown in one flat color when it can be
  // read: a changed file as a diff, CSS and Markdown in their own colors, commands as a terminal, older Thunder
  // blocks as Thunder, and drawings and printed results with their lines, marks, numbers, and quoted text picked out.
  if (!pre && (label === "diff" || label === "patch")) pre = `<pre class="source-code"><code>${body.split("\n").map(diffLine).join("\n")}</code></pre>`;
  if (!pre && (label === "css" || label === "scss")) pre = `<pre class="source-code"><code>${body.split("\n").map(cssLine).join("\n")}</code></pre>`;
  if (!pre && (label === "markdown" || label === "md")) pre = `<pre class="source-code"><code>${body.split("\n").map(markdownLine).join("\n")}</code></pre>`;
  if (!pre && label === "lua") pre = `<pre class="source-code"><code>${tokensHtml(tokenizeSource(body, "javascript"))}</code></pre>`;
  if (!pre && !label && allCommands(body)) {
    pre = terminalCodeRenderer({ text, lang: "sh" }) || "";
    if (pre) kind = "shell";
  }
  // (Only the colors: a block nobody labeled may be a printed result or a list, so its title does not claim Thunder.)
  if (!pre && !label && !looksLikeDiagram(body)) {
    const asThunder = thunderCodeRenderer({ text, lang: "thunder" });
    if (asThunder && /class="tok-key/.test(asThunder) && colorCount(asThunder) > 1) pre = asThunder;
  }
  // Settings written as "name: value" lines (no label): names and values in their colors.
  if (!pre && !label && /^\s+[a-z_][\w-]*:\s+\S/m.test(body) && !looksLikeDiagram(body)) pre = `<pre class="config-code"><code>${body.split("\n").map(configLine).join("\n")}</code></pre>`;
  if (!pre && !label) {
    pre = terminalCodeRenderer({ text, lang: "text" }) || "";
    if (pre) kind = looksLikeDiagram(body) ? "diagram" : "code"; // (titled and copied as before: only the colors are new)
  }
  // Only names are left (a list of words, a statement with no values): the word a line opens with is its keyword,
  // and a dotted name is its group and its member.
  if (pre && colorCount(pre) < 2 && !label && /^[\w.,\s-]+$/.test(body)) pre = `<pre class="source-code"><code>${body.split("\n").map(namesLine).join("\n")}</code></pre>`;
  // Still one color (a form to fill in, a list of parts with notes): the label a line opens with and the note in
  // brackets it ends with each get their own.
  if (pre && colorCount(pre) < 2 && (!label || /^(text|txt)$/.test(label))) {
    const lines = body.split("\n").map(notedLine).join("\n");
    if (colorCount(lines) > 1) pre = `<pre class="source-code"><code>${lines}</code></pre>`;
  }
  if (!pre) {
    kind = !label && looksLikeDiagram(body) ? "diagram" : "code";
    pre = `<pre class="plain-code"><code>${esc(body)}</code></pre>`;
  }
  const title = titleFor(label, body, kind);
  const copy = kind === "diagram" || kind === "output" ? "" : `<button type="button" class="code-copy" data-copy aria-label="Copy this ${esc(title)} code">Copy</button>`;
  return `<figure class="code-window code-${kind}"><figcaption class="code-bar"><span class="code-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="code-title">${esc(title)}</span>${copy}</figcaption>${pre.trim()}</figure>\n`;
}

/** A heading's anchor id: lower-case words joined by dashes, made unique within the page. */
export function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}

const COMMAND = /^(thunder|npm|npx|node|git|gh|pip3?|python3?|cd|brew|curl|code|dotnet|go|cargo|java|javac|mvn|gradle|yarn|pnpm|bun|deno|ruby|php|swift|kotlinc|rustc)\s/;
const PATH = /^(?:[\w@~.-]*\/[\w@~./-]*|[\w@~-][\w@~.-]*\.[A-Za-z][A-Za-z0-9]{0,7})$/;

/** Inline code (`like this`) in the editor's colors: commands as in a terminal, Thunder in Thunder's colors, file
 * names and paths as names, anything else in the colors of the language it reads as. The text itself is unchanged. */
export function inlineCodeHtml(text: string): string {
  const t = text.trim();
  if (!t) return esc(text);
  if (COMMAND.test(t)) {
    const html = terminalCodeRenderer({ text, lang: "sh" }) || "";
    const inner = html.replace(/^\s*<pre[^>]*>\s*<code[^>]*>/, "").replace(/<\/code>\s*<\/pre>\s*$/, "").replace(/\n$/, "");
    if (inner) return inner;
  }
  const flag = t.match(/^(--?[a-z][\w-]*)((?:=|\s+)\S+)?$/);
  if (flag) return span("syn-kw", flag[1]) + (flag[2] ? esc(flag[2]) : "");
  if (PATH.test(t) && !/^\d/.test(t) && !/\(\)$/.test(t)) return span("syn-str", text);
  if (/^(?:[A-Z][a-z]+|say|use)\b/.test(t) && !/[;{}()=]|=>/.test(t)) {
    const toks = tokenizeLine(text);
    if (toks[0]?.cls === "tok-key") return tokensHtml(toks);
  }
  if (/^[A-Za-z_$][\w$]*$/.test(t)) return /^[A-Z]{2,}\d+$/.test(t) ? span("syn-const", text) : /^[A-Z][a-z]/.test(t) ? span("syn-type", text) : span("syn-var", text);
  const g = guessLanguage(t);
  return tokensHtml(tokenizeSource(text, g.sure && g.language && sourceLang(g.language) ? g.language : "javascript"));
}

/** marked's codespan renderer for inline code. */
export function docCodespanRenderer({ text }: { text: string }): string {
  return `<code class="inline-code">${inlineCodeHtml(text)}</code>`;
}
