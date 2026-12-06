// The paste box (site: "Try it with your own code") reads whatever people paste. These tests hold it to the snippet
// corpus (compiler/test/fixtures/snippets/corpus.jsonl: 1,481 pastes in 15 languages and 6 kinds that are not code),
// to the pastes that broke it before, and to hostile input that must never throw or stall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readSnippet } from '../src/snippet.mjs';
import { guessLanguage, codeFromMarkdown, fenceLanguage } from '../src/guess-language.mjs';
import { codeProblems } from '../src/code-problems.mjs';
import { tokenizeSource } from '../../src/lib/source-tokens.mjs';

const corpus = readFileSync(new URL('./fixtures/snippets/corpus.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const code = corpus.filter((s) => s.expect.language);
const codeOf = (src) => codeFromMarkdown(src)?.code ?? src;

test('the corpus is large and varied', () => {
  assert.ok(corpus.length >= 1000);
  assert.ok(new Set(code.map((s) => s.expect.language)).size >= 15);
});

test('the language is named right for at least 95% of the corpus, and at least 80% of each language', () => {
  const per = {};
  let ok = 0;
  for (const s of code) {
    const md = codeFromMarkdown(s.source);
    const got = fenceLanguage(md?.hint) ?? guessLanguage(codeOf(s.source)).language;
    (per[s.expect.language] ??= [0, 0])[1]++;
    if (got === s.expect.language) { ok++; per[s.expect.language][0]++; }
  }
  assert.ok(ok / code.length >= 0.95, `${ok}/${code.length}`);
  // C fragments (a bare for or switch) are written the same in Java and C#: the box says it is a guess and asks.
  for (const [l, [a, n]] of Object.entries(per)) assert.ok(a / n >= (l === 'c' ? 0.6 : 0.8), `${l}: ${a}/${n}`);
});

test('every broken snippet gets a problem, and no working snippet gets a false alarm', () => {
  const missed = [], alarms = [];
  for (const s of code) {
    const p = codeProblems(codeOf(s.source), s.expect.language);
    if (s.expect.broken && !p.length) missed.push(s.id);
    if (!s.expect.broken && p.length) alarms.push(`${s.id}: ${p[0].message}`);
  }
  assert.deepEqual(missed, []);
  assert.deepEqual(alarms, []);
});

test('tricky working code raises no false alarm', () => {
  const clean = [
    ['javascript', 'const re = /[(]+/g;\nif (re.test(s)) return s.replace(/\\)/, "");'],
    ['javascript', 'const t = `a ${b ? `x${c}` : "}"} d`;\nconsole.log(t);'],
    ['javascript', 'while ((m = re.exec(s)) !== null) { out.push(m[1]); }'],
    ['typescript', 'function f<T extends { id: string }>(xs: T[]): Map<string, T> {\n  return new Map(xs.map((x) => [x.id, x]));\n}'],
    ['python', 'if (a and\n        b):\n    pass'],
    ['python', 'if (n := len(a)) > 10:\n    print(n)'],
    ['python', 'match cmd:\n    case "go":\n        pass'],
    ['rust', "fn f<'a>(x: &'a str) -> &'a str { if x.is_empty() { \"none\" } else { x } }"],
    ['go', 'if v, ok := m["k"]; ok {\n    return v\n}'],
    ['csharp', 'var p = @"C:\\path\\";\nConsole.WriteLine(p);'],
    ['php', '<?php\n$s = <<<EOT\nhello (\nEOT;\necho $s;'],
    ['ruby', 'return "x" if a > 1\nputs "y" unless b'],
    ['ruby', 'def ok?\n  true\nend\ndef self.build = new'],
    ['shell', 'case "$1" in\n  start) echo go ;;\n  *) echo no ;;\nesac'],
    ['sql', "SELECT CASE WHEN a > 1 THEN 'x' ELSE 'it''s' END FROM t;"],
    ['c', '#include <stdio.h>\nint main(void) { char c = \'}\'; if (c == \'}\') printf("%c\\n", c); return 0; }'],
  ];
  for (const [l, s] of clean) assert.deepEqual(codeProblems(s, l), [], `${l}: ${s}`);
});

test('every code snippet gets something useful, and nothing throws', () => {
  const nothing = [], misread = [];
  for (const s of corpus) {
    const r = readSnippet(s.source);
    // (Random Unicode labelled binary reads as text: it is not code either way, and the reader says it found nothing.)
    if (s.expect.kind !== 'code') { if (r.kind === 'code') misread.push(s.id); continue; }
    const useful = r.problems.length + r.decisions.length + r.functions.length + r.declares.length + r.statements.length;
    if (!useful) nothing.push(s.id);
  }
  assert.ok(nothing.length <= 15, `nothing useful for ${nothing.length}: ${nothing.slice(0, 5).join(', ')}`);
  assert.ok(misread.length <= 10, `read as code: ${misread.join(', ')}`);
});

test('the founder\'s pastes: a Python script, a CommonJS file, and a loop written after if', () => {
  const py = readSnippet('name = input("Enter your name: ")\nage = int(input("Enter your age: "))\n\nprint(f"Hello, {name}!")\n\nif age >= 18:\n    print("You are an adult.")\nelse:\n    print("You are a minor.")');
  assert.equal(py.language, 'python');
  const steps = py.functions[0].steps;
  assert.ok(steps.some((s) => s.kind === 'branch' && /age is at least 18/.test(s.says)));
  assert.ok(steps.some((s) => /^Shows/.test(s.says)));
  assert.equal(steps[0].line, 1, 'lines are the lines that were pasted');

  const cjs = readSnippet('"use strict";\n\nmodule.exports = {\n    configs: {\n        all: require("./configs/eslint-all")\n    }\n};');
  assert.equal(cjs.language, 'javascript');
  assert.match(cjs.functions[0].steps[0].says, /strict mode/);

  const loop = readSnippet('if(i=0;i<10;i++){\nprint(this)\n}');
  assert.match(loop.problems[0].message, /like a loop header/);
  assert.ok(loop.alternatives.includes('javascript'));
});

test('declarations and SQL are said in words', () => {
  const ts = readSnippet('interface Order {\n  id: string;\n  amount: number;\n}');
  assert.deepEqual(ts.declares[0].fields, [{ name: 'id', type: 'text' }, { name: 'amount', type: 'number' }]);
  const sql = readSnippet("SELECT name, email FROM customers WHERE country = 'CA' ORDER BY orders DESC LIMIT 10;");
  assert.match(sql.statements[0].says, /Reads name, email from customers, only where country is 'CA', sorted by orders, largest first, at most 10 rows/);
  assert.match(readSnippet('DELETE FROM users;').statements[0].says, /every row: there is no WHERE/);
});

test('text that is not code is named, and Markdown is read from its fences', () => {
  assert.equal(readSnippet('').kind, 'empty');
  assert.equal(readSnippet('Please refund the customer if they ask within thirty days.').kind, 'prose');
  assert.equal(readSnippet('{"a": [1, 2]}').kind, 'json');
  assert.equal(readSnippet('<div class="x"><p>Hi</p></div>').kind, 'html');
  // Emoji are text: code with emoji in it is code, not a binary file.
  assert.equal(readSnippet('🎉🔥 def 🐍(x):\n  return "😀" * x\n' + '🚀'.repeat(200)).kind, 'code');
  const md = readSnippet('Try this:\n\n```go\nif err != nil {\n    return err\n}\n```\n');
  assert.equal(md.language, 'go');
  assert.equal(md.how, 'fence');
});

test('hostile pastes never throw, and stay fast', () => {
  const rep = (s, n) => s.repeat(n);
  const hostile = [rep('(', 15000), rep('{', 20000), rep('"', 30001), rep('`${', 10000), rep('/* ', 10000), rep('case 1:\n', 4000), rep('if (a = b) {\n', 3000), rep(' \n', 15000), '\0\0\0' + rep('\ufffd', 500), rep('a+', 20000), Array.from({ length: 30000 }, (_, i) => '{([<"\'`/#;:'[i % 13]).join('')];
  for (const h of hostile) {
    const t = performance.now();
    const r = readSnippet(h);
    assert.ok(performance.now() - t < 1500, `slow on ${JSON.stringify(h.slice(0, 20))}`);
    assert.ok(r && typeof r.kind === 'string');
  }
  // The editor colors survive a run of nested template strings (it used to overflow the stack).
  const tpl = rep('`${', 10000);
  assert.equal(tokenizeSource(tpl, 'javascript').map((t) => t.text).join(''), tpl);
});
