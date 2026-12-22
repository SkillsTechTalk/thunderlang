// Where a number or a text means something else in the source language than in Core, the translation works the
// difference out, says what it takes for granted, or refuses: it is never plainly "exact" and wrong. Each row is one
// small program. Inside what is taken for granted the Core prints what the original prints (the original is run where
// its language is installed). Outside it, the row shows the two really differ, and that the translation said so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore, runInProcess } from '../src/program.mjs';
import { originals, thunder, compared } from './translation-check/run.mjs';
import { YES_NO_SAID, DECIMAL_SAID, TUPLE_SAID, QUOTES_SAID, SET_SAID } from '../src/core/py-printer.mjs';

const PRINT_SAID = new Set([YES_NO_SAID, DECIMAL_SAID, TUPLE_SAID, QUOTES_SAID, SET_SAID]);

const can = (cmd, args = ['--version']) => spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
const here = { python: can('python3'), typescript: Number(process.versions.node.split('.')[0]) >= 22, java: can('javac', ['-version']), csharp: can('dotnet') };
const PROGRAM = {
  python: (fn, calls) => `${fn}\n\n${calls.map((c) => `print(f(${c}))`).join('\n')}\n`,
  typescript: (fn, calls) => `${fn}\n${calls.map((c) => `console.log(f(${c}));`).join('\n')}\n`,
  java: (fn, calls) => `import java.util.*;\npublic class Work {\n  ${fn}\n  public static void main(String[] args) { ${calls.map((c) => `System.out.println(f(${c}));`).join(' ')} }\n}\n`,
  csharp: (fn, calls) => `using System;\nusing System.Collections.Generic;\nusing System.Linq;\npublic static class Work\n{\n  ${fn}\n  public static void Main() { ${calls.map((c) => `Console.WriteLine(f(${c}));`).join(' ')} }\n}\n`,
};
const lines = (out) => out.trimEnd().split('\n');

/**
 * rows: [fn, calls, want, { says, beyond: [calls, original, core] }] or [fn, /refused for this reason/].
 * `want` is what both print for `calls`. `says`: what must be listed as taken for granted (null: nothing may be).
 * `beyond`: calls outside it, with what the original prints and what the Core prints there.
 */
function table(language, rows) {
  const made = rows.flatMap(([fn, calls, , more]) => (calls instanceof RegExp ? [] : [PROGRAM[language](fn, calls), ...(more?.beyond ? [PROGRAM[language](fn, more.beyond[0])] : [])]));
  const real = here[language] ? originals[language](made) : null; let at = 0;
  for (const [fn, calls, want, more = {}] of rows) {
    if (calls instanceof RegExp) {
      const r = codeToCore(PROGRAM[language](fn, []), language), why = r.functions.flatMap((f) => f.notTranslated);
      assert.ok(why.some((n) => calls.test(n.why) && n.line > 0), `${fn}\nshould be refused (${calls}): ${JSON.stringify(why)}\n${r.core}`);
      assert.equal(r.functions.find((f) => f.name === 'f').exact, false);
      continue;
    }
    const t = thunder(made[at], language), o = real?.[at]; at++;
    assert.equal(t.refused, undefined, `${fn}\nwas refused: ${t.refused}`); assert.equal(t.crash, undefined, t.crash);
    assert.equal(t.failed, undefined, `${fn}\n${t.core}\n${t.failed}`);
    assert.deepEqual(lines(t.out), want, `${fn}\n${t.core}`);
    if (o) { assert.equal(o.invalid, undefined, `${fn}\nis not a ${language} program: ${o.invalid}`); assert.ok(compared(o.out, t.out).same, `${fn}\nthe ${language} itself prints ${JSON.stringify(o.out)}, Thunder ${JSON.stringify(t.out)}`); }
    // (How the row's own print(f(…)) writes a value, True as yes, is said for the file's lines and is not about f.)
    if (more.says === null) assert.deepEqual(t.assumes.filter((x) => !PRINT_SAID.has(x)), [], fn);
    else if (more.says) assert.ok(t.assumes.some((a) => more.says.test(a)), `${fn}\nsays only: ${JSON.stringify(t.assumes)}`);
    // The function is conditional exactly when something is taken for granted.
    const f = codeToCore(made[at - 1], language).functions.find((x) => x.name === 'f'); assert.deepEqual([f.exact, f.conditional], [true, f.assumptions.length > 0], fn);
    if (more.beyond) {
      const [, original, core] = more.beyond, tb = thunder(made[at], language), ob = real?.[at]; at++;
      assert.ok(more.says, 'a difference is allowed only where something is said');
      assert.notDeepEqual(original, core);
      assert.deepEqual(tb.failed ? ['stops'] : lines(tb.out), core, `${fn}\n${tb.core}`);
      if (ob) assert.deepEqual(ob.failed ? ['stops'] : lines(ob.out).map((l) => (/^(True|true)$/.test(l) ? 'yes' : /^(False|false)$/.test(l) ? 'no' : l)), original, `${fn}\nthe ${language} itself prints ${JSON.stringify(ob.out)}`);
    }
  }
}

test('TypeScript: decimals, 32-bit operators, the order of text and trimming', () => {
  const n = (body, p = 'x: number') => `function f(${p}): number { return ${body}; }`, b = (body, p) => `function f(${p}): boolean { return ${body}; }`;
  table('typescript', [
    [b('a + b === 0.3', 'a: number, b: number'), ['1, 2', '0.3, 0'], ['no', 'yes'], { says: /decimal numbers are exact here/, beyond: [['0.1, 0.2'], ['no'], ['yes']] }],
    [b('a === b', 'a: number, b: number'), ['1, 2', '0.5, 0.5'], ['no', 'yes']],
    [n('x | 0'), ['7', '-7', '7.9', '-7.9', '0'], ['7', '-7', '7', '-7', '0'], { says: /within 32 bits/, beyond: [['3000000000'], ['-1294967296'], ['3000000000']] }],
    [n('x >> 1'), ['9', '-9', '0'], ['4', '-5', '0'], { says: /within 32 bits/, beyond: [['4294967298'], ['1'], ['2147483649']] }],
    [n('~x'), ['5', '-1'], ['-6', '0'], { says: /within 32 bits/, beyond: [['4294967296'], ['-1'], ['-4294967297']] }],
    [n('x & 255'), ['511', '-1'], ['255', '255'], { says: /within 32 bits/ }],
    [n('x << k', 'x: number, k: number'), ['1, 3', '5, 0'], ['8', '5'], { says: /bits are moved by 0 to 31 places/, beyond: [['1, 33'], ['2'], ['8589934592']] }],
    [n('x >> 40'), /bits moved by 40 places/],
    [n('x << -1'), /bits moved by -1 places/],
    [b('s < t', 's: string, t: string'), ['"a", "b"', '"b", "a"', '"a", "a"', '"B", "a"'], ['yes', 'no', 'no', 'yes'], { says: /characters that count as two/, beyond: [['"\\uFF5E", "\\u{1F600}"'], ['no'], ['yes']] }],
    ['function f(xs: string[]): string { return [...xs].sort().join(","); }', ['["b", "a", "C"]'], ['C,a,b'], { says: /characters that count as two/ }],
    ['function f(s: string): number { return s.trim().length; }', ['" hi "', '"\\thi\\n"', '"hi"'], ['2', '2', '2'], { says: /U\+FEFF/, beyond: [['"\\uFEFFhi"'], ['2'], ['3']] }],
    [n('-x ** 2'), /in front of \*\* without brackets/],
    [n('(-x) ** 2'), ['3'], ['9']],
    [n('-(x ** 2)'), ['3'], ['-9']],
  ]);
});

test('Java: a whole number past its range, conversions to smaller numbers, bits and trimming', () => {
  const i = (body, p = 'int a') => `static int f(${p}) { return ${body}; }`;
  const RANGE = /stay within Java's range/;
  table('java', [
    [i('a + 2000000000'), ['5', '-5'], ['2000000005', '1999999995'], { says: RANGE, beyond: [['2000000000'], ['-294967296'], ['4000000000']] }],
    [i('a - 2000000000'), ['5'], ['-1999999995'], { says: RANGE, beyond: [['-2000000000'], ['294967296'], ['-4000000000']] }],
    [i('a + b', 'int a, int b'), ['2, 3'], ['5'], { says: RANGE }],
    ['static int f(int a) { a++; return a; }', ['1'], ['2'], { says: RANGE, beyond: [['2147483647'], ['-2147483648'], ['2147483648']] }],
    ['static int f(int a) { a += 5; return a; }', ['1'], ['6'], { says: RANGE }],
    [i('-a'), ['5', '-5'], ['-5', '5'], { says: RANGE, beyond: [['-2147483648'], ['-2147483648'], ['2147483648']] }],
    ['static long f(long a) { return a + 1L; }', ['41L'], ['42'], { says: RANGE }],
    [i('s.length() - 1', 'String s'), ['"abc"', '""'], ['2', '-1']],
    // A conversion to a smaller number is worked out, so it holds for every input: nothing is taken for granted.
    ['static byte f(int x) { return (byte) x; }', ['100', '200', '-129', '127', '-128', '456'], ['100', '-56', '127', '127', '-128', '-56'], { says: null }],
    ['static short f(int x) { return (short) x; }', ['7', '40000', '-32769'], ['7', '-25536', '32767'], { says: null }],
    ['static byte f(char c) { return (byte) c; }', ["'A'", "'\\u00e9'"], ['65', '-23'], { says: null }],
    ['static int f(long x) { return (int) x; }', ['7L'], ['7'], { says: RANGE, beyond: [['4294967297L'], ['1'], ['4294967297']] }],
    ['static char f(int x) { return (char) x; }', ['65', '233'], ['A', 'é'], { says: /one character's number/ }],
    [i('x >> 1', 'int x'), ['9', '-9'], ['4', '-5']],
    [i('x & 255', 'int x'), ['511', '-1'], ['255', '255']],
    [i('x >> 40', 'int x'), /bits moved by 40 places/],
    ['static long f(long x) { return x >> 40; }', ['1099511627776L'], ['1']],
    [i('x << k', 'int x, int k'), ['1, 3'], ['8'], { says: /bits are moved by 0 to 31 places/, beyond: [['1, 33'], ['2'], ['8589934592']] }],
    ['static int f(String s) { return s.trim().length(); }', ['" hi "', '"hi\\n"'], ['2', '2'], { says: /Java's trim\(\)/, beyond: [['"\\u00a0hi"'], ['3'], ['2']] }],
  ]);
});

test('C#: a whole number past its range and conversions to smaller numbers', () => {
  const i = (body, p = 'int a') => `static int f(${p}) { return ${body}; }`;
  const RANGE = /stay within C#'s range/;
  table('csharp', [
    [i('a + 2000000000'), ['5'], ['2000000005'], { says: RANGE, beyond: [['2000000000'], ['-294967296'], ['4000000000']] }],
    [i('a * 3'), ['5'], ['15'], { says: RANGE, beyond: [['2000000000'], ['1705032704'], ['6000000000']] }],
    ['static int f(int a) { a++; return a; }', ['1'], ['2'], { says: RANGE, beyond: [['2147483647'], ['-2147483648'], ['2147483648']] }],
    ['static uint f(int x) { return (uint)x; }', ['5', '-1', '-2147483648'], ['5', '4294967295', '2147483648'], { says: null }],
    ['static byte f(int x) { return (byte)x; }', ['100', '200', '256', '-1'], ['100', '200', '0', '255'], { says: null }],
    ['static sbyte f(int x) { return (sbyte)x; }', ['100', '200', '-129'], ['100', '-56', '127'], { says: null }],
    ['static short f(int x) { return (short)x; }', ['7', '40000'], ['7', '-25536'], { says: null }],
    ['static ushort f(int x) { return (ushort)x; }', ['7', '-1', '65536'], ['7', '65535', '0'], { says: null }],
    ['static int f(long x) { return (int)x; }', ['7L'], ['7'], { says: RANGE, beyond: [['4294967297L'], ['1'], ['4294967297']] }],
    [i('x >> 1', 'int x'), ['9', '-9'], ['4', '-5']],
    [i('x >> 40', 'int x'), /bits moved by 40 places/],
    ['static int f(string s) { return s.Trim().Length; }', ['" hi "', '"\\u00a0hi"'], ['2', '2']],
  ]);
});

test('Python: decimals that are compared, and text read as a number', () => {
  const d = (body, p = 'a, b') => `def f(${p}):\n    return ${body}`;
  table('python', [
    [d('a + b == 0.3'), ['1, 2', '0.3, 0'], ['no', 'yes'], { says: /decimal numbers are exact here/, beyond: [['0.1, 0.2'], ['no'], ['yes']] }],
    [d('a + b == c', 'a, b, c'), ['1, 2, 3', '0.5, 0.25, 0.75'], ['yes', 'yes'], { says: /decimal numbers are exact here/, beyond: [['0.1, 0.2, 0.3'], ['no'], ['yes']] }],
    [d('a + b < 0.3'), ['0.1, 0.1', '1, 2'], ['yes', 'no'], { says: /decimal numbers are exact here/ }],
    [d('a + b == 3', 'a: int, b: int'), ['1, 2', '2, 2'], ['yes', 'no'], { says: null }],
    [d('a == b'), ['1, 1', '"x", "y"'], ['yes', 'no'], { says: null }],
    [d('-x ** 2', 'x'), ['3', '-3'], ['-9', '-9']],
    [d('float(s) + 1', 's: str'), ['"1.5"', '"2"'], ['2.5', '3'], { says: /digits and at most one point/ }],
    [d('int(s) + 1', 's: str'), ['"41"', '"-3"'], ['42', '-2'], { says: /holds only digits/ }],
  ]);
});

test('JavaScript bit signs look at the whole part of a number: ~~(7 / 2) is 3, never 3.5', () => {
  const given = [7, -7, 0, 8, 2.5, -2.5];
  for (const body of ['~~(n / 2)', '~~n', '~(n / 2)', '(n / 2) >> 0', '(n / 2) | 0', '((n / 2) / 2) | 0', '~~(n * 1.5)', '~~(n / 2) + 1', '-~~(n / 2)', '(n / 2) & 3', '(n / 2) >> 1', '~~((n / 2) / 2)', '~~(n / 4 + 0.5)', 'Math.trunc((n / 2) / 2)', 'Math.floor(n / 2 / 2)', 'Math.floor(n / 2)']) {
    let ran = 0;
    for (const n of given) {
      const r = codeToCore(`function f(n: number) { return ${body}; }\nconsole.log(f(${n}));\n`, 'typescript');
      if (!r.functions[0].exact) { assert.ok(!Number.isInteger(n) && r.functions[0].notTranslated[0].why, `${body} with ${n}`); continue; } // (a decimal may be refused, with a reason)
      const entry = compileCore(r.core, { file: 'main.thunder' }); assert.ok(entry.ok, body);
      const out = runInProcess({ entry, cwd: '.', steps: 1000 });
      if (out.status !== 0) { assert.ok(!Number.isInteger(n), `${body} with ${n} stopped: ${out.stderr}`); continue; } // (a decimal may stop, with a reason)
      ran++;
      // eslint-disable-next-line no-new-func
      assert.ok(Number(out.stdout) === new Function('n', `return ${body}`)(n), `${body} with ${n}: ${out.stdout}`);
    }
    assert.ok(ran >= 4, body);
  }
  const not = codeToCore('function f(n: number) { return ~n; }', 'typescript').functions[0];
  assert.ok(not.assumptions.some((a) => a.says === 'numbers whose bits are used are whole numbers'));
});

test('a division inside a division is rounded once, at the end: math.floor(7 / 2 / 2) is 1', () => {
  const r = codeToCore('import math\ndef f(n):\n    return math.floor(n / 2 / 2)\ndef g(n):\n    return math.floor(n / 2)\nprint(f(7), f(-7), g(7), g(-7))\n', 'python');
  const out = runInProcess({ entry: compileCore(r.core, { file: 'main.thunder' }), cwd: '.', steps: 1000 });
  assert.equal(out.stdout.trim(), '1 -2 3 -4', out.stderr);
});
