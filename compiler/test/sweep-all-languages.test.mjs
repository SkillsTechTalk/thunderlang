// Every language Thunder reads: reading time follows the size of the code, names that JavaScript objects have of their
// own (`constructor`, `valueOf`) are names like any other, and code nested too deeply is refused in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCode } from '../src/read.mjs';
import { extractFacts } from '../src/lift.mjs';
import { compileCore } from '../src/core/index.mjs';

const cpu = (fn) => { const a = process.cpuUsage().user; fn(); return (process.cpuUsage().user - a) / 1000; };
/** Generous: each of these took from 2 seconds to many minutes before. */
const quick = (name, fn, ms = 1500) => { const t = Math.min(cpu(fn), cpu(fn)); assert.ok(t < ms, `${name} took ${Math.round(t)} ms`); };
const type = (fill) => `public class K {\npublic int f(int a) {\n return 1;\n}\n${fill}\n}`;
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');

test('spaces, blank lines, and long names are read in one pass (C#, Java)', () => {
  for (const language of ['csharp', 'java']) {
    quick(`${language} spaces`, () => readCode(type(' '.repeat(60000)), { language }));
    quick(`${language} blank lines`, () => readCode(type('\n'.repeat(60000)), { language }));
    quick(`${language} a long name`, () => readCode(type('a'.repeat(60000)), { language }));
  }
});

test('blank lines and comments are read in one pass (JavaScript, TypeScript, shell, SQL, PHP)', () => {
  const two = (head) => `${head}\n${'\n'.repeat(40000)}${head.replace('f', 'g')}`;
  for (const language of ['javascript', 'typescript']) {
    quick(`${language} blank lines`, () => readCode(two('function f(a) {\n return 1;\n}'), { language }));
    quick(`${language} comments`, () => readCode(`${lines(9000, (i) => `// it's a "note" ${i} (x`)}\nfunction f() {\n return 1;\n}`, { language }));
  }
  quick('shell blank lines', () => readCode(two('f() {\n return 1\n}'), { language: 'shell' }));
  quick('sql blank lines', () => readCode(`SELECT 1;${'\n'.repeat(40000)}SELECT 2;`, { language: 'sql' }));
  quick('php spaces', () => extractFacts(`<?php ${' '.repeat(80000)}x`, 'php', 'x.php'));
});

test('many ifs (Python), long sums (Ruby, PowerShell, R) are read without slowing down', () => {
  quick('python ifs', () => readCode(`def f(a):\n${lines(4000, (i) => `    if a > ${i}:\n        return ${i}`)}\n    return 0`, { language: 'python' }), 3000);
  quick('ruby sum', () => readCode(`def f(a)\n  y = ${Array(16000).fill('a').join(' + ')}\nend`, { language: 'ruby' }));
  quick('powershell sum', () => readCode(`function F {\n $y = ${Array(8000).fill('$a').join(' + ')}\n}`, { language: 'powershell' }));
  quick('r comparisons', () => readCode(`f <- function(a, b) {\n  return(0)\n}\n${'a<'.repeat(6000)}`, { language: 'r' }));
});

test('C# and Java methods are found as before, with modifiers, type parameters, and generic types', () => {
  const names = (src, language) => readCode(src, { language }).items.filter((i) => i.kind === 'function' || i.kind === 'decision').map((i) => `${i.name}:${i.line}`);
  assert.deepEqual(names('class A {\n  public <T extends B & C> T f(T a) {\n    g(a);\n    return a;\n  }\n\n  static Map<String, List<int[]>>\n  g(int a) {\n    return null;\n  }\n}', 'java'), ['f:2', 'g:8']);
  // A `<` that compares, and a later `>`, are not type parameters.
  assert.deepEqual(names('class A {\n  int f(int p) {\n    if (p < 3) { h(p); }\n    return p;\n  }\n  int g(int a) {\n    while (a > b(a)) { a--; }\n    return a;\n  }\n}', 'java'), ['f:2', 'g:6']);
  assert.deepEqual(names('class A {\n  public async Task<int?> F(int a) {\n    await G();\n    return a;\n  }\n}', 'csharp'), ['F:2']);
});

test('a name that every JavaScript object has is a name like any other, in every language', () => {
  const code = {
    shell: (n) => `f() {\n  local ${n}\n  ${n}="$1"\n  echo "$${n}"\n}`,
    r: (n) => `f <- function(x) {\n  ${n} <- sort(x)\n  return(${n})\n}`,
    powershell: (n) => `function F {\n  param($a)\n  $${n} = $a.${n}\n  Write-Output $${n}\n}`,
    php: (n) => `<?php\nfunction f($x) {\n  foreach ($x->${n} as $${n}) { echo $${n}; }\n  return $x;\n}`,
    python: (n) => `def f(x):\n    for ${n} in x.${n}:\n        print(${n})\n    return x`,
    ruby: (n) => `def f(x)\n  ${n} = x.${n}\n  puts ${n}\nend`,
    go: (n) => `package p\nfunc f(x T) int {\n\t${n} := x.${n}\n\treturn ${n} + 1\n}`,
    rust: (n) => `fn f(x: T) -> i64 {\n    let ${n} = x.${n};\n    ${n} + 1\n}`,
    java: (n) => `class A {\n  int f(T x) {\n    int ${n} = x.${n};\n    return ${n} + 1;\n  }\n}`,
    csharp: (n) => `class A {\n  int F(T x) {\n    var ${n} = x.${n};\n    return ${n} + 1;\n  }\n}`,
    kotlin: (n) => `fun f(x: T): Int {\n    val ${n} = x.${n}\n    return ${n} + 1\n}`,
    swift: (n) => `func f(x: T) -> Int {\n    let ${n} = x.${n}\n    return ${n} + 1\n}`,
    c: (n) => `int f(struct T *x) {\n  int ${n} = x->${n};\n  return ${n} + 1;\n}`,
    cpp: (n) => `int f(T x) {\n  int ${n} = x.${n};\n  return ${n} + 1;\n}`,
    typescript: (n) => `function f(x: any) {\n  const y = x.${n};\n  return y + 1;\n}`,
    javascript: (n) => `function f(x) {\n  const y = x.${n};\n  return y + 1;\n}`,
    sql: (n) => `CREATE TABLE t (\n  ${n} text CHECK (${n} <> ''),\n  b int\n);`,
    terraform: (n) => `resource "aws_${n}" "${n}" {\n  ${n} = var.${n}\n}\nvariable "${n}" {\n  type = string\n}`,
    bicep: (n) => `param ${n} string = resourceGroup().${n}\nresource r 'Microsoft.Storage/${n}@2021-01-01' = {\n  name: ${n}\n}`,
    dockerfile: (n) => `FROM golang:1\nARG ${n}\nRUN go ${n} x\nRUN npm ${n}\n`,
    'github-actions': (n) => `on:\n  ${n}:\n    types: [${n}]\npermissions:\n  ${n}: read\njobs:\n  ${n}:\n    runs-on: ubuntu-latest\n    steps:\n      - run: git ${n} -m x`,
    kubernetes: (n) => `apiVersion: v1\nkind: ${n}\nmetadata:\n  name: ${n}\nspec:\n  ${n}: 1`,
    'docker-compose': (n) => `services:\n  ${n}:\n    image: x\n    restart: ${n}\n    depends_on:\n      ${n}:\n        condition: ${n}`,
  };
  for (const [language, f] of Object.entries(code)) {
    for (const n of ['constructor', 'valueOf', 'hasOwnProperty', '__proto__', 'toString', 'isPrototypeOf']) {
      const text = JSON.stringify(readCode(f(n), { language }));
      assert.doesNotMatch(text, /native code|\[object Object\]/, `${language}: ${n}`);
    }
  }
});

test('a shell line that carries on reads the same with Windows line ends', () => {
  const src = 'deploy() {\n  az deployment group create \\\n    --name "$1" \\\n    --template-file "main.bicep"\n  curl -X POST "$URL" \\\n    -o /dev/null\n}\n';
  const says = (s) => readCode(s, { language: 'shell' }).items[0].steps.map((x) => x.says);
  assert.deepEqual(says(src.replace(/\n/g, '\r\n')), says(src));
});

test('code nested too deeply is refused in words, and a very long condition is read without its rule', () => {
  assert.throws(() => readCode(`f() {\n ${'{ '.repeat(20000)}\n}`, { language: 'shell' }), /nested too deeply/);
  const cond = lines(8000, (i) => `a > ${i}`).replace(/\n/g, ' && ');
  const code = {
    javascript: `function f(a) {\n if (${cond}) {\n return 1;\n }\n return 0;\n}`,
    go: `package p\nfunc f(a int) int {\n if ${cond} {\n  return 1\n }\n return 0\n}`,
    csharp: `class A {\n int F(int a) {\n if (${cond}) {\n return 1;\n }\n return 0;\n }\n}`,
  };
  for (const [language, src] of Object.entries(code)) assert.ok(readCode(src, { language }).items.some((i) => /^f$/i.test(i.name)), language);
  const deep = compileCore(`say 1\nSet x to ${'('.repeat(20000)}1${')'.repeat(20000)}`);
  assert.deepEqual([deep.ok, deep.diagnostics.map((d) => [d.code, d.line])], [false, [['TC105', 2]]]);
});

test('Windows line ends change no reading, and each step is found at its own place in the text', () => {
  const code = {
    kotlin: 'fun f(a: Int): Int {\n    var ms = a / 1_000L\n    val client = base\n        .newBuilder()\n        .build()\n    return ms\n}\n',
    ruby: 'def f(a)\n  b = a + 1\n\n  # note\n  puts b\n  b\nend\n',
    swift: 'func f() {\n    var a: String?\n    var b: Int?\n    go(a, b)\n}\n',
    rust: 'fn f(a: &str) {\n    panic!("one \\\n        two");\n}\n',
    typescript: 'const f = (\n  a: number,\n  b: string,\n) => {\n  run(a)\n  return b\n}\n',
    python: 'def f(a):\n    b = a + 1\n    run(b)\n    return b\n',
  };
  const placed = (r, src) => { const out = []; const walk = (x) => { if (!x || typeof x !== 'object') return; if (x.span?.exact === 'offset') out.push(src.slice(x.span.start, x.span.end).replace(/\r/g, '')); for (const y of Object.values(x)) walk(y); }; walk(r.items); return out; };
  const plain = (r) => JSON.stringify(r, (k, v) => ((k === 'start' || k === 'end') && typeof v === 'number' ? undefined : v));
  for (const [language, src] of Object.entries(code)) {
    const win = src.replace(/\n/g, '\r\n');
    const a = readCode(src, { language }), b = readCode(win, { language });
    assert.equal(plain(b), plain(a), language);
    assert.deepEqual(placed(b, win), placed(a, src), language);
  }
});

test('a reading does not depend on which language was read before it', () => {
  const rust = 'fn f() {\n    for body in [r#"{"foo":"bar"}"#, "{\\"foo\\":\\"bar\\"} \\t\\r\\n"] {\n        go(body);\n    }\n}\n';
  const others = { javascript: 'const a = `x${y}`;\nfunction f() { return `"`; }', php: '<?php\nfunction f($a) { return "x$a"; }', python: "def f(a):\n    return '''x'''", go: 'package p\nfunc f() int { return 1 }' };
  const first = JSON.stringify(readCode(rust, { language: 'rust' }));
  for (const [language, src] of Object.entries(others)) {
    const before = JSON.stringify(readCode(src, { language }));
    assert.equal(JSON.stringify(readCode(rust, { language: 'rust' })), first, `rust after ${language}`);
    assert.equal(JSON.stringify(readCode(src, { language })), before, `${language} after rust`);
  }
});
