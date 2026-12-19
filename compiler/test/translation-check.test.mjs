// Random programs, run in their own language and as Thunder, print the same (translation-check/check.mjs: run it with
// more programs and other seeds after changing a translator). A difference is all right only when the translation says
// what it takes for granted on that function. Then the faults this check found, each kept as its own small program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { check, expected } from './translation-check/check.mjs';
import { originals, thunder, differs } from './translation-check/run.mjs';
import { PY, TS } from './core-engines.mjs';

const skip = { python: !!PY.error && PY.error, typescript: !!TS.error && TS.error };
try { (await import('node:module')).stripTypeScriptTypes || (skip.typescript = 'this Node cannot strip types'); } catch { skip.typescript = 'this Node cannot strip types'; }
for (const language of ['python', 'typescript']) test(`400 random programs in ${language} print the same as Thunder`, { skip: skip[language] }, () => {
  const r = check(language, { seed: 20261218, programs: 400 });
  assert.ok(r.same > 150, `only ${r.same} were compared`);
  assert.deepEqual(r.differences.filter((d) => !expected(d)).map((d) => `${d.what}\n${d.source}\n${d.t.core}`), []);
});
const agrees = (language, source, { refused = false } = {}) => { const t = thunder(source, language), [o] = originals[language]([source]); assert.equal(o.invalid, undefined); assert.equal(!!t.refused, refused, JSON.stringify(t.refused ?? t.core)); assert.equal(differs(o, t), null, t.core); };
test('what the check found in Python', { skip: skip.python }, () => {
  agrees('python', 'def f(x):\n    return (-x) ** 2 + (-1) ** 2 - 2 ** 2 + -x ** 2\nprint(f(3))\n');
  agrees('python', 'def f(x, last):\n    x.pop()\n    x.pop(0)\n    return x\nprint(f([1, 2, 5], 1))\n');
  agrees('python', 'def f(it):\n    return it[-1].split(",")\nprint(f(["a,b"]))\n');
  agrees('python', 'def g():\n    print("hi")\n    return [1, 2]\ndef f():\n    end: list = g()\n    return 3\ndef h():\n    end, x = g()\n    return end\nprint(f(), h())\n');
  agrees('python', 'def f(xs):\n    return [max(["12", "ab"], key=len) for y in xs]\nprint(f([1]))\n');
  agrees('python', 'def f(a, b, c):\n    return a or b or c\nprint(f(0, 0, 7), f(0, 3, 7), f(2, 3, 7))\n');
  agrees('python', 'def f(xs):\n    return sorted(xs)[:0] or [0]\nprint(f([3]))\n', { refused: true });
  agrees('python', 'def f(a, b):\n    return a <= b\nprint(f({1}, {1, 2}))\n', { refused: true });
});
test('what the check found in Python: ends, sources and names', { skip: skip.python }, () => {
  agrees('python', 'def f(b, p, q):\n    out = []\n    for c in p if b else q:\n        out.append(c)\n    return out\nprint(f(True, [1], [2]), f(False, [1], [2]))\n');
  agrees('python', 'def f(xs, n):\n    return [xs[-n:], xs[:-n], xs[1:-n], xs[-n:-1], [xs[-n]]]\nprint(f([1, 2, 3, 4, 5], 2), f([1, 2, 3], 3))\n');
  agrees('python', 'def f(xs, it):\n    return sorted(xs, key=lambda n: n * it)\nprint(f([1, 2, 3], -1))\n');
});
test('what the check found in TypeScript', { skip: skip.typescript }, () => { agrees('typescript', 'function f(n: number): number { return (-1) ** 2 + (-n) ** 2 }\nconsole.log(f(3));\n'); });
const JAVA = !spawnSync(process.env.THUNDER_JAVA_HOME ? join(process.env.THUNDER_JAVA_HOME, 'bin', 'javac') : 'javac', ['-version']).error, DOTNET = !spawnSync('dotnet', ['--version']).error;
const java = (body, main) => `import java.util.*;\nimport java.util.stream.*;\npublic class Work {\n  static ${body}\n  public static void main(String[] args) { ${main} }\n}\n`;
const cs = (body, main) => `using System;\nusing System.Collections.Generic;\nusing System.Linq;\npublic static class Work\n{\n  static ${body}\n  public static void Main() { ${main} }\n}\n`;
for (const [language, there] of [['java', JAVA], ['csharp', DOTNET]]) test(`150 random programs in ${language} print the same as Thunder`, { skip: !there && `${language} is not installed` }, () => {
  const r = check(language, { seed: 20261218, programs: 150 });
  assert.ok(r.same > 60, `only ${r.same} were compared`);
  assert.deepEqual(r.differences.filter((d) => !expected(d)).map((d) => `${d.what}\n${d.source}\n${d.t.core}`), []);
});
test('what the check found in Java', { skip: !JAVA && 'java is not installed' }, () => {
  agrees('java', java('List<Integer> f(List<Integer> xs) { xs.remove(Integer.valueOf(1)); xs.remove(0); return xs; }', 'System.out.println(f(new ArrayList<>(List.of(5, 6, 1, 7))));'));
  agrees('java', java('PriorityQueue<Integer> f(List<Integer> xs) { return new PriorityQueue<Integer>(xs.stream().distinct().toList()); }', 'System.out.println(f(List.of(2, 5, 2)).size());'), { refused: true });
  agrees('java', java('String f(int[] xs) { return Arrays.toString(xs); }', 'System.out.println("<" + f(new int[] {1, 2}) + ">"); System.out.println(Arrays.toString(new int[] {3}));'));
  agrees('java', java('int f(int n) { return 7 % -3 + -7 % 3 + n % -2; }', 'System.out.println(f(5));'));
});
test('what the check found in C#', { skip: !DOTNET && 'dotnet is not installed' }, () => {
  agrees('csharp', cs('List<int> f(Stack<int> xs) { return xs.ToList(); }', 'Console.WriteLine(string.Join(" ", f(new Stack<int>(new[] { 1, 2, 3 }))));'));
  agrees('csharp', cs('List<int> f(List<int> xs, int x) { return xs.OrderBy(v => x).ThenByDescending(v => v).ToList(); }', 'Console.WriteLine(string.Join(" ", f(new List<int> { 1, 5, 3 }, 0)));'));
  agrees('csharp', cs('int[] f(int[] xs, int n) { return xs[1..^n]; }', 'Console.WriteLine(string.Join(" ", f(new[] { 1, 2, 3, 4, 5 }, 2)));'));
});
