// Every code block in the docs is shown in editor colors: a block drawn in one flat color reads as plain grey
// text. This renders each fenced block of every doc with the docs' own renderer (src/lib/doc-code.ts) and counts
// the colors it comes out in.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { marked } = await import("marked");

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(SRC, "..");
const dir = mkdtempSync(join(tmpdir(), "doc-colors-"));
const url = (p) => pathToFileURL(p).href;
function emit(name, file, imports) {
  let code = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const [from, to] of Object.entries(imports)) code = code.split(`"${from}"`).join(`"${to}"`);
  const out = join(dir, name);
  writeFileSync(out, code);
  return out;
}
test.after(() => rmSync(dir, { recursive: true, force: true }));

const terminal = emit("terminal-tokens.mjs", join(SRC, "lib/terminal-tokens.ts"), {});
const docCode = emit("doc-code.mjs", join(SRC, "lib/doc-code.ts"), {
  "./thunder-tokens": url(join(ROOT, "compiler/src/thunder-tokens.mjs")), "./terminal-tokens": url(terminal),
  "./source-tokens.mjs": url(join(SRC, "lib/source-tokens.mjs")), "../../compiler/src/guess-language.mjs": url(join(ROOT, "compiler/src/guess-language.mjs")),
});
const { docCodeRenderer } = await import(url(docCode));

/** How many colors a rendered block is drawn in: one per token class, plus one when some text has no class. */
export function colorsOf(html) {
  const pre = html.slice(html.indexOf("<pre"), html.lastIndexOf("</pre>"));
  // (term-label is bold in the text's own color, so it is not a color.)
  const classes = new Set([...pre.matchAll(/<span class="([^"]+)"/g)].map((m) => m[1]).filter((c) => c !== "term-label"));
  const bare = pre.replace(/<span[^>]*>[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").trim();
  return classes.size + (bare ? 1 : 0);
}
const blocksOf = (file) => marked.lexer(readFileSync(join(ROOT, "docs", file), "utf8")).flatMap(function walk(t) {
  return t.type === "code" ? [t] : (t.tokens ?? t.items ?? []).flatMap(walk);
});

test("every code block in the docs comes out in more than one color", () => {
  const flat = [];
  let seen = 0;
  for (const file of readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md")).sort()) {
    for (const b of blocksOf(file)) {
      // One word or one number has only one color to be in.
      if (b.text.trim().split(/\s+/).length < 2) continue;
      seen++;
      const html = docCodeRenderer({ text: b.text, lang: b.lang });
      if (colorsOf(html) < 2) flat.push(`docs/${file}: ${JSON.stringify(b.lang ?? "")} ${JSON.stringify(b.text.trim().split("\n")[0].slice(0, 60))}`);
    }
  }
  assert.ok(seen > 400, `only ${seen} blocks were checked`);
  assert.deepEqual(flat, []);
});

test("the text a block shows is the text the doc wrote", () => {
  const unescape = (s) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  for (const file of ["export-adapters.md", "outcome-contracts.md", "syntax-overview.md", "intent-tests.md", "adopting-thunderlang.md", "thunder-write.md", "core.md"]) {
    for (const b of blocksOf(file)) {
      const html = docCodeRenderer({ text: b.text, lang: b.lang });
      const pre = html.slice(html.indexOf("<pre"), html.lastIndexOf("</pre>"));
      assert.equal(unescape(pre).trimEnd(), b.text.replace(/\n$/, "").trimEnd(), `docs/${file}: ${b.text.slice(0, 40)}`);
    }
  }
});
