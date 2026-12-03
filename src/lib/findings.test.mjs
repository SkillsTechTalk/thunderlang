// Review findings on the site's pure parts. Each test names the finding it covers. Run with: npm run site:test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { memberRefAt, findMemberByRef, pastedFileName, isReadablePath } from "./share-link.mjs";
import { targetRefusals } from "./core-targets.mjs";
import { convert } from "./convert.mjs";
import { thunderModel } from "../../compiler/src/model.mjs";
import { compileCore } from "../../compiler/src/core/index.mjs";

/** A .ts file with no imports, as a module (the browser gets it the same way, types removed). */
const load = (name) => import(`data:text/javascript;base64,${Buffer.from(ts.transpileModule(readFileSync(new URL(name, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText).toString("base64")}`);
const unescape = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

test("F159: pasted code gets a file name Thunder reads as its language", () => {
  for (const lang of ["python", "typescript", "go", "sql", "r", "powershell", "dockerfile", "terraform"]) assert.ok(isReadablePath(pastedFileName(lang)), lang);
  const code = "def fee(days):\n    if days > 3:\n        return 5\n    return 0\n";
  assert.equal(thunderModel([{ path: pastedFileName("python"), source: code }], { name: "x" }).members.length, 1);
  assert.equal(thunderModel([{ path: "shared-code", source: code }], { name: "x" }).members.length, 0);
});

test("F160: a link to a selected function names that one, when others have the same name", () => {
  const source = "class A:\n    def send(self):\n        return 1\n\n\nclass B:\n    def send(self):\n        return 2\n\n\ndef send():\n    return 3\n";
  const { members } = thunderModel([{ path: "a.py", source }], { name: "a.py" });
  for (const line of [2, 7, 11]) assert.equal(findMemberByRef(members, memberRefAt(members, "send", line)).lines[0], line);
  assert.equal(memberRefAt(members, "send", 99), null);
});

test("F254: a program is written only in the languages that have what it uses", () => {
  const uses = (source) => { const c = compileCore(source, { file: "main.thunder" }); assert.ok(c.ok, JSON.stringify(c.diagnostics)); return ["python", "typescript", "csharp", "java", "go", "rust"].filter((t) => targetRefusals(c, t).length); };
  assert.deepEqual(uses('Use math\nsay math.sqrt(9)\n'), ["typescript", "csharp", "java", "go", "rust"]);
  assert.deepEqual(uses('A Habit has:\n  Name is text\n\nStore habits as a list of Habit\nsay "hi"\n'), ["csharp", "java", "rust"]);
  assert.deepEqual(uses('say "hi"\n'), []);
  const r = convert("Use math\nsay math.sqrt(9)\n", "thunder", "go");
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /"math" is a Python module.*\[TC405\]/);
  assert.equal(convert("Use math\nsay math.sqrt(9)\n", "thunder", "python").ok, true);
});

test("F230: a shell block keeps every character, with escaped quotes and text over several lines", async () => {
  const { terminalCodeRenderer } = await load("./terminal-tokens.ts");
  for (const text of [
    'echo "a \\"quoted\\" word" # note', "git commit -m \"first line\nsecond # not a comment\nlast\" --no-verify", "echo 'it' \"two\" three", "echo it\\'s fine", "echo don't\nstill open' done", 'printf "%s\\n" "$x"', "a\\", '"', "curl -d '{\"a\": 1}' http://x # c", "cat <<'EOF'\n$ x \"y\nEOF",
  ]) assert.equal(unescape(terminalCodeRenderer({ text, lang: "sh" })).trimEnd(), text.trimEnd());
  const multi = terminalCodeRenderer({ text: 'echo "a\nb # c" --flag # end', lang: "sh" });
  assert.match(multi, /<span class="tok-str">b # c"<\/span> <span class="term-flag">--flag<\/span> <span class="tok-comment"># end<\/span>/);
});

test("F252, F253: Remove, Sort, Reverse and print are statements, and {holes} are colored in every surface", async () => {
  const { tokenizeLine, highlightToHtml } = await import("../../compiler/src/thunder-tokens.mjs");
  for (const line of ["Remove \"a\" from names", "Sort names", "Reverse names", "print total"]) assert.deepEqual(tokenizeLine(line)[0], { text: line.split(" ")[0], cls: "tok-key" }, line);
  assert.equal(tokenizeLine('Remove "a" from names').find((t) => t.text === "from").cls, "tok-key-soft");
  assert.deepEqual(tokenizeLine('say "Hello, {name}!"').slice(2), [{ text: '"Hello, ', cls: "tok-str" }, { text: "{name}", cls: "tok-interp" }, { text: '!"', cls: "tok-str" }]);
  assert.match(highlightToHtml('say "Hello, {name}!"'), /<span class="tok-interp">\{name\}<\/span>/);
});
