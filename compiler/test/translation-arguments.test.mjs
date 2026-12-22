// Every value given to a library call changes the answer or the call is refused: a translation never reads a call by
// its name and drops what else it was given (c-python.mjs, py-printer.mjs). Each program here is a fixed, small one.
// What it prints in its own language is written beside it (and checked against the real language where that is
// installed); the translated Core is run on the Thunder engine and compiled to Python, and must print the same.
// A refusal must name the line and say why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { codeToCore } from '../src/core/from-code.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine-core.mjs';
import { PY, runPython } from './core-engines.mjs';
import { originals } from './translation-check/run.mjs';

const missing = (r) => [...r.functions.flatMap((f) => f.notTranslated), ...r.module.notTranslated];
/** Translate; when nothing is refused, run the Core on the Thunder engine and as compiled Python: the lines printed. */
function translated(language, source) {
  const r = codeToCore(source, language), refused = missing(r);
  if (refused.length) { assert.ok(r.functions.some((f) => !f.exact) || r.module.notTranslated.length, 'a refused line leaves its function not exact'); return { refused, core: r.core }; }
  for (const f of r.functions) assert.equal(f.exact, true, f.name);
  const c = compileCore(r.core, { file: 'main.thunder' });
  assert.ok(c.ok, `the Core does not check:\n${r.core}\n${JSON.stringify(c.diagnostics?.slice(0, 2))}`);
  const ran = runInProcess({ entry: c, cwd: '.', steps: 200000 });
  const lines = ran.stdout.trimEnd().split('\n');
  if (!PY.error && !ran.stderr) { const p = runPython([c]); assert.deepEqual(p.stdout.trimEnd().split('\n'), lines, `compiled Python and the Thunder engine disagree:\n${r.core}`); }
  return { lines, stopped: ran.stderr.trim(), core: r.core, assumes: r.functions.flatMap((f) => f.assumptions).map((a) => a.says) };
}
/** The translation prints exactly these lines, or refuses a line for this reason (and says which line). */
function check(language, source, expected, label = source) {
  const t = translated(language, source);
  if (expected instanceof RegExp) {
    assert.ok(t.refused, `${label}\nwas translated, and should be refused (${expected}):\n${t.core}`);
    assert.ok(t.refused.some((m) => expected.test(m.why) && Number.isInteger(m.line) && m.line > 0), `${label}\n${JSON.stringify(t.refused)}`);
    return t;
  }
  assert.equal(t.refused, undefined, `${label}\nwas refused: ${JSON.stringify(t.refused)}`);
  assert.equal(t.stopped, '', `${label}\n${t.core}`);
  assert.deepEqual(t.lines, expected, `${label}\n${t.core}`);
  return t;
}

// ── JavaScript and TypeScript: the original runs here, in a sandbox, on every Node ──
const said = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v));
/**
 * function f(params) { return body } called once with each of `calls`. The original's answers come from running the
 * JavaScript (the same text without its types); the TypeScript is what Thunder translates.
 */
function ts(params, body, calls, expected) {
  const names = params.map((p) => p.split(':')[0].trim());
  const js = `function f(${names.join(', ')}) { return ${body}; }\n[${calls.map((c) => `f(${c})`).join(', ')}]`;
  const source = `function f(${params.join(', ')}) { return ${body}; }\n${calls.map((c) => `console.log(f(${c}));`).join('\n')}\n`;
  if (expected instanceof RegExp) return check('typescript', source, expected);
  // (A Node older than the method, toSorted on Node 18, cannot run the original: what is written here stands for it.)
  const original = /\.toSorted\(/.test(body) && ![].toSorted ? expected : Array.from(runInNewContext(js, {}, { timeout: 1000 }), said); // (a list made here, not in the sandbox)
  assert.deepEqual(original, expected, `the JavaScript itself gives ${JSON.stringify(original)} for ${body}`);
  return check('typescript', source, original);
}
const NOT_READ = /which Thunder does not read|has no Core form|Core (?:does not|cannot|only)/;

test('a search that reads the whole list still translates', () => {
  ts(['ids: number[]'], 'ids.includes(42) ? "repeat" : "new"', ['[42, 7]', '[7]', '[]'], ['repeat', 'new', 'new']);
  ts(['code: string'], 'code.startsWith("VIP") ? "eligible" : "regular"', ['"VIP123"', '"123VIP"', '""'], ['eligible', 'regular', 'regular']);
  ts(['code: string'], 'code.endsWith("VIP") ? "eligible" : "regular"', ['"VIP123"', '"123VIP"', '""'], ['regular', 'eligible', 'regular']);
  ts(['code: string'], 'parseInt(code) + 1', ['"10"', '"7"'], ['11', '8']);
  ts(['code: string'], 'parseInt(code, 10) + 1', ['"10"', '"7"'], ['11', '8']);
});

test('includes(item, start) searches from the start it is given', () => {
  const lists = ['[42, 7]', '[7, 42]', '[42, 7, 42]', '[]', '[9, 9, 9, 42]'];
  ts(['ids: number[]'], 'ids.includes(42, 1) ? "repeat" : "new"', lists, ['new', 'repeat', 'repeat', 'new', 'repeat']);
  ts(['ids: number[]'], 'ids.includes(42, 0) ? "repeat" : "new"', lists, ['repeat', 'repeat', 'repeat', 'new', 'repeat']);
  ts(['ids: number[]'], 'ids.includes(42, 5) ? "repeat" : "new"', lists, ['new', 'new', 'new', 'new', 'new']);
  ts(['ids: number[]'], 'ids.includes(42, -1) ? "repeat" : "new"', lists, ['new', 'repeat', 'repeat', 'new', 'repeat']);
  ts(['ids: number[]'], 'ids.includes(42, -9) ? "repeat" : "new"', lists, ['repeat', 'repeat', 'repeat', 'new', 'repeat']);
  const from = lists.flatMap((l) => [-9, -2, -1, 0, 1, 2, 9].map((n) => `${l}, ${n}`));
  ts(['ids: number[]', 'start: number'], 'ids.includes(42, start) ? "repeat" : "new"', from, from.map((c) => (JSON.parse(`[${c}]`)[0].includes(42, JSON.parse(`[${c}]`)[1]) ? 'repeat' : 'new')));
  ts(['words: string[]', 'start: number'], 'words.includes("b", start) ? 1 : 0', ['["a", "b"], 1', '["a", "b"], 2', '["b", "a"], 1', '["b", "a"], -2'], ['1', '0', '0', '1']);
  // (in text)
  ts(['code: string'], 'code.includes("VIP", 1) ? "has" : "none"', ['"VIP123"', '"1VIP"', '"VIPVIP"', '""'], ['none', 'has', 'has', 'none']);
  ts(['code: string'], 'code.includes("VIP", -4) ? "has" : "none"', ['"VIP123"', '"1VIP"', '""'], ['has', 'has', 'none']);
  const at = ['"VIP123"', '"1VIP"', '"VIPVIP"', '""'].flatMap((s) => [-3, 0, 1, 3, 4, 20].map((n) => `${s}, ${n}`));
  ts(['code: string', 'start: number'], 'code.includes("VIP", start) ? "has" : "none"', at, at.map((c) => (JSON.parse(`[${c}]`)[0].includes('VIP', JSON.parse(`[${c}]`)[1]) ? 'has' : 'none')));
});

test('endsWith(text, end) tests the part that ends there', () => {
  const codes = ['"VIP123"', '"123VIP"', '"VIP"', '"VI"', '""'];
  ts(['code: string'], 'code.endsWith("VIP", 3) ? "eligible" : "regular"', codes, ['eligible', 'regular', 'eligible', 'regular', 'regular']);
  ts(['code: string'], 'code.endsWith("VIP", 0) ? "eligible" : "regular"', codes, ['regular', 'regular', 'regular', 'regular', 'regular']);
  ts(['code: string'], 'code.endsWith("VIP", -2) ? "eligible" : "regular"', codes, ['regular', 'regular', 'regular', 'regular', 'regular']);
  ts(['code: string'], 'code.endsWith("VIP", 40) ? "eligible" : "regular"', codes, ['regular', 'eligible', 'eligible', 'regular', 'regular']);
  ts(['code: string'], 'code.endsWith("", -2) ? "eligible" : "regular"', codes, ['eligible', 'eligible', 'eligible', 'eligible', 'eligible']);
  const at = codes.flatMap((s) => [-2, 0, 2, 3, 6, 40].map((n) => `${s}, ${n}`));
  ts(['code: string', 'end: number'], 'code.endsWith("VIP", end) ? "eligible" : "regular"', at, at.map((c) => (JSON.parse(`[${c}]`)[0].endsWith('VIP', JSON.parse(`[${c}]`)[1]) ? 'eligible' : 'regular')));
});

test('startsWith(text, start) tests from the start it is given, and a start below 0 is the beginning', () => {
  const codes = ['"abc"', '"bca"', '"a"', '""', '"xab"'];
  ts(['code: string'], 'code.startsWith("a", -1) ? "eligible" : "regular"', codes, ['eligible', 'regular', 'eligible', 'regular', 'regular']);
  ts(['code: string'], 'code.startsWith("a", 0) ? "eligible" : "regular"', codes, ['eligible', 'regular', 'eligible', 'regular', 'regular']);
  ts(['code: string'], 'code.startsWith("a", 1) ? "eligible" : "regular"', codes, ['regular', 'regular', 'regular', 'regular', 'eligible']);
  ts(['code: string'], 'code.startsWith("a", 2) ? "eligible" : "regular"', codes, ['regular', 'eligible', 'regular', 'regular', 'regular']);
  ts(['code: string'], 'code.startsWith("a", 30) ? "eligible" : "regular"', codes, ['regular', 'regular', 'regular', 'regular', 'regular']);
  ts(['code: string'], 'code.startsWith("", 30) ? "eligible" : "regular"', codes, ['eligible', 'eligible', 'eligible', 'eligible', 'eligible']);
  const at = codes.flatMap((s) => [-5, -1, 0, 1, 2, 3, 30].map((n) => `${s}, ${n}`));
  ts(['code: string', 'start: number'], 'code.startsWith("a", start) ? "eligible" : "regular"', at, at.map((c) => (JSON.parse(`[${c}]`)[0].startsWith('a', JSON.parse(`[${c}]`)[1]) ? 'eligible' : 'regular')));
});

test('parseInt(text, base) reads the base or is refused: never read as a decimal number', () => {
  ts(['code: string'], 'parseInt(code, 16)', ['"10"', '"ff"'], /base/);
  ts(['code: string'], 'parseInt(code, 2)', ['"101"'], /base/);
  ts(['code: string', 'base: number'], 'parseInt(code, base)', ['"101", 2'], /base/);
  ts(['code: string'], 'Number.parseInt(code, 8)', ['"17"'], /base/);
  ts(['code: string'], 'Number.parseInt(code, 10) * 2', ['"17"', '"-4"'], ['34', '-8']);
});

test('JavaScript: a value a mapping does not read refuses the call, with its line', () => {
  ts(['code: string'], 'code.concat("x", "y")', ['"a"'], /concat\(\) with a second value, which Thunder does not read/);
  ts(['xs: number[]'], 'xs.map((x) => x * 2, null).length', ['[1]'], /map\(\) with a second value/);
  ts(['xs: number[]'], 'xs.filter((x) => x > 5, 1).length', ['[1, 9]'], /filter\(\) with a second value/);
  ts(['m: Map<string, number>'], 'm.get("a", 5)', ['new Map([["a", 1]])'], /get\(\) with a second value/);
  ts(['code: string'], 'code.split("", 2).length', ['"abc"'], /split/);
  ts(['code: string'], 'code.split(",", 2).length', ['"a,b,c"'], /split with more than a separator/);
  ts(['code: string'], 'code.indexOf("b", 2)', ['"abcabc"'], /indexOf with a starting place/);
  ts(['n: number'], 'Math.round(n, 2)', ['2.5'], /Math\.round\(\) with a second value/);
  ts(['xs: number[]'], 'xs.join("-", "x")', ['[1, 2]'], /join\(\) with a second value/);
  // (the line is the call's own, not the function's first)
  const t = check('typescript', 'function f(code: string): number {\n  const n = code.length;\n  return parseInt(code, 16) + n;\n}\nconsole.log(f("10"));\n', /base 16/);
  assert.deepEqual(t.refused.map((m) => m.line), [3]);
});

test('JavaScript: what a mapping read by name alone and got wrong', () => {
  // ($& in the new text is what was found; numbers sort as text without an order; one value is its own smallest)
  ts(['code: string'], 'code.replaceAll("b", "$&$&")', ['"abc"'], /\$ in the new text/);
  ts(['code: string'], 'code.replaceAll("b", "X")', ['"abcabc"', '"b"'], ['aXcaXc', 'X']);
  ts(['xs: number[]'], 'xs.toSorted().join(",")', ['[42, 7, 100]'], /toSorted\(\) without an order/);
  ts(['ws: string[]'], 'ws.toSorted().join(",")', ['["b", "a", "c"]', '["x"]'], ['a,b,c', 'x']);
  ts(['xs: number[]'], 'xs.toSorted((a, b) => b - a).join(",")', ['[42, 7, 100]'], ['100,42,7']);
  ts(['n: number', 'm: number'], 'Math.min(n) + Math.max(m)', ['3, 2', '-3, 9'], ['5', '6']);
  ts(['n: number', 'm: number'], 'Math.min(n, m, 4)', ['3, 2', '9, 9'], ['2', '4']);
});

// ── Python, Java, C#: what each prints was taken from the real language, and is checked against it where it is installed ──
const JAVA = !spawnSync(process.env.THUNDER_JAVA_HOME ? join(process.env.THUNDER_JAVA_HOME, 'bin', 'javac') : 'javac', ['-version']).error, DOTNET = !spawnSync('dotnet', ['--version']).error;
const here = { python: !PY.error, java: JAVA, csharp: DOTNET };
const plain = (s) => s.replace(/\bTrue\b|\btrue\b/g, 'yes').replace(/\bFalse\b|\bfalse\b/g, 'no');
/** Each [source, expected lines or refusal] of one language; the originals are run together (one build) when they can be. */
function family(language, cases) {
  if (here[language]) {
    const real = originals[language](cases.map(([source]) => source));
    cases.forEach(([source, expected], i) => { assert.equal(real[i].invalid, undefined, `${source}\nis not a ${language} program: ${real[i].invalid}`); if (!(expected instanceof RegExp)) assert.deepEqual(plain(real[i].out).trimEnd().split('\n'), expected, `the ${language} itself prints something else:\n${source}`); });
  }
  return cases.map(([source, expected]) => check(language, source, expected));
}
const py = (body, calls, expected, before = '') => [`${before}def f(s, n):\n    return ${body}\n\n${calls.map((c) => `print(f(${c}))`).join('\n')}\n`, expected];

test('Python: positions, bases, counts and name=value inputs are read or refused', () => {
  family('python', [
    py('s.isalnum()', ['"VIP123", 0', '"a", 0', '"7", 0', '"a b", 0', '"a-1", 0', '"", 0', '"\\u00e9t\\u00e9", 0'], ['yes', 'yes', 'yes', 'no', 'no', 'no', 'yes']),
    py('"member" if s.isalnum() and n > 0 else "guest"', ['"VIP123", 1', '"VIP 123", 1', '"VIP123", 0'], ['member', 'guest', 'guest']),
    py('s[0].isalnum()', ['"a-", 0', '"-a", 0'], ['yes', 'no']),
    py('int(-n)', ['"", 2.5', '"", -2.5', '"", 3'], ['-2', '2', '-3']),
    py('int(n * 2) + int(n / 2)', ['"", 2.25', '"", 3'], ['5', '7']),
    py('int(s, 16)', ['"10", 0'], /int\(\) with base 16/),
    py('int(s, base=16)', ['"10", 0'], /int\(\) with base 16/),
    py('int(s, n)', ['"10", 2'], /int\(\) with a base that is worked out/),
    py('int(s, 10) + int(s, base=10)', ['"10", 0'], ['20']),
    py('int(s) + n', ['"10", 1', '"-4", 1'], ['11', '-3']),
    py('s.count("b", n)', ['"abcabc", 2'], /count\(\) with a second value/),
    py('s.count("b")', ['"abcabc", 2', '"", 0'], ['2', '0']),
    py('s.startswith("b", n)', ['"abc", 1'], /startswith/),
    py('s.endswith("b", 0, n)', ['"abc", 2'], /endswith/),
    py('s.startswith(("a", "V"))', ['"abc", 1'], /tuple of choices/),
    py('s.find("b", n)', ['"abcabc", 2'], /find/),
    py('s.split(",", 1)', ['"a,b,c", 0'], /maximum number of parts/),
    py('s.replace("b", "X", 1)', ['"abcabc", 0'], /replace\(\) with a count/),
    py('s.strip("V3")', ['"VIP123", 0'], /strip/),
    py('round(n, 1)', ['"", 2.25'], /round/),
    py('sum([n, 1], 10)', ['"", 3'], ['14']),
    py('sum([n, 1], start=10)', ['"", 3'], ['14']),
    py('max([n, 1], default=0) + max([], default=n)', ['"", 3'], ['6']),
    py('len(dict({"a": 1}, z=n))', ['"", 3'], /dict\(\) with z=/),
    py('len(list(zip([1], [2], strict=True)))', ['"", 3'], /zip\(\) with strict=/),
    py('[i for i, c in enumerate(s, start=n)]', ['"ab", 5'], ['[5, 6]']),
    py('sorted([3, n, 2], key=lambda v: -v, reverse=True)', ['"", 9'], ['[2, 3, 9]']),
    py('list(range(0, n, 2))', ['"", 5', '"", 0'], ['[0, 2, 4]', '[]']),
    py('{"a": 1}.get(s, n)', ['"a", 7', '"zz", 7'], ['1', '7']),
  ]);
});

const java = (ret, body, calls) => `import java.util.*;\nimport java.util.stream.*;\npublic class Work {\n  static ${ret} f(String s, int n) { return ${body}; }\n  public static void main(String[] args) { ${calls.map((c) => `System.out.println(f(${c}));`).join(' ')} }\n}\n`;
test('Java: positions, bases and locales are read or refused', () => {
  const codes = ['"abc", 0', '"abc", 1', '"abc", -1', '"abc", 3', '"abc", 9', '"", 0', '"xab", 1'];
  family('java', [
    [java('boolean', 's.startsWith("a", n)', codes), ['yes', 'no', 'no', 'no', 'no', 'no', 'yes']],
    [java('boolean', 's.startsWith("", n)', codes), ['yes', 'yes', 'no', 'yes', 'no', 'yes', 'yes']],
    [java('boolean', 's.startsWith("b", 1)', codes), ['yes', 'yes', 'yes', 'yes', 'yes', 'no', 'no']],
    [java('boolean', 's.startsWith("a", -1)', codes), ['no', 'no', 'no', 'no', 'no', 'no', 'no']],
    [java('boolean', 's.startsWith("", 7)', codes), ['no', 'no', 'no', 'no', 'no', 'no', 'no']],
    [java('boolean', 's.startsWith("a")', codes), ['yes', 'yes', 'yes', 'yes', 'yes', 'no', 'no']],
    [java('String', 's.toUpperCase(Locale.ROOT) + s.toLowerCase(Locale.ENGLISH)', ['"aBc", 0']), ['ABCabc']],
    // (A value that only names the kind of array is no loss; an array of another size would be filled, and is refused.)
    [java('String', 'String.join("-", Arrays.asList(s.split(",")).toArray(new String[0]))', ['"a,b", 0']), ['a-b']],
    [java('String', 'String.join("-", Arrays.asList(s.split(",")).toArray(new String[5]))', ['"a,b", 0']), /toArray\(\)/],
    // (An int[] made longer is filled with 0, never with nothing.)
    [java('String', 'Arrays.toString(Arrays.copyOf(Arrays.asList(n, n).stream().mapToInt(Integer::intValue).toArray(), 3))', ['"", 7']), ['[7, 7, 0]']],
    [java('String', 's.toLowerCase(new Locale("tr"))', ['"TITLE", 0']), /toLowerCase\(\) by the rules of one language/],
    [java('int', 'Integer.parseInt(s, 16) + n', ['"10", 0']), /parseInt/],
    [java('int', 'Integer.parseInt(s) + n', ['"10", 1']), ['11']],
    [java('int', 's.indexOf("b", n)', ['"abcabc", 2']), /indexOf with a starting place/],
    [java('String', 'String.valueOf(s.toCharArray(), 0, 1)', ['"abc", 0']), /valueOf\(\) with a second value/],
    [java('int', 's.split(",", 2).length', ['"a,b,c", 0']), /split with more than a separator/],
    [java('int', 'new HashMap<String, Integer>(Map.of("a", 1)).getOrDefault(s, n)', ['"a", 7', '"zz", 7']), ['1', '7']],
  ]);
});

const cs = (ret, body, calls) => `using System;\nusing System.Collections.Generic;\nusing System.Linq;\nusing System.Globalization;\npublic static class Work\n{\n  static ${ret} f(string s, int n) { return ${body}; }\n  public static void Main() { ${calls.map((c) => `Console.WriteLine(f(${c}));`).join(' ')} }\n}\n`;
test('C#: ways of comparing, cultures and counts are read or refused', () => {
  family('csharp', [
    [cs('bool', 's.StartsWith("VIP", StringComparison.Ordinal)', ['"VIP1", 0', '"vip1", 0']), ['yes', 'no']],
    [cs('bool', 's.StartsWith("vip", StringComparison.OrdinalIgnoreCase)', ['"VIP1", 0']), /StartsWith\(\) with a way of comparing other than StringComparison\.Ordinal/],
    [cs('bool', 's.EndsWith("1", StringComparison.Ordinal)', ['"VIP1", 0', '"vip", 0']), ['yes', 'no']],
    [cs('bool', 's.EndsWith("P", StringComparison.OrdinalIgnoreCase)', ['"vip", 0']), /EndsWith\(\) with a way of comparing/],
    [cs('bool', 's.Contains("ip", StringComparison.OrdinalIgnoreCase)', ['"VIP1", 0']), /Contains\(\) with a way of comparing other than StringComparison\.Ordinal/],
    [cs('bool', 's.Contains("IP", StringComparison.Ordinal)', ['"VIP1", 0', '"vip", 0']), ['yes', 'no']],
    [cs('string', 's.Replace("I", "x", StringComparison.Ordinal)', ['"VIP1", 0']), ['VxP1']],
    [cs('string', 's.Replace("i", "x", StringComparison.OrdinalIgnoreCase)', ['"VIP1", 0']), /Replace\(\) with a way of comparing/],
    [cs('string', 's.ToLower(CultureInfo.InvariantCulture) + s.ToUpperInvariant()', ['"aBc", 0']), ['abcABC']],
    [cs('string', 's.ToLower(new CultureInfo("tr-TR"))', ['"TITLE", 0']), /ToLower\(\) by the rules of one language/],
    [cs('string', 's.Substring(n, 2) + s.Substring(n)', ['"abcdef", 1', '"abcdef", 4']), ['bcbcdef', 'efef']],
    [cs('int', 'Convert.ToInt32(s, 16) + n', ['"10", 0']), /ToInt32/],
    [cs('int', "s.Split(',', 2).Length", ['"a,b,c", 0']), /split with more than a separator/],
    [cs('string', 'string.Join(",", new List<string> { "b", s }.OrderBy(k => k, StringComparer.Ordinal))', ['"a", 0', '"c", 0']), ['a,b', 'b,c']],
    [cs('string', 'string.Join(",", new List<string> { "b", s }.OrderBy(k => k, StringComparer.OrdinalIgnoreCase))', ['"A", 0']), /comparer/],
  ]);
});

// ── with and without a call written below the function, and through the command line ──

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const SHOP = `function reorder(ids: number[]): string { return ids.includes(42, 1) ? "repeat" : "new"; }
function promo(code: string): boolean { return code.endsWith("VIP", 3); }
function early(code: string): boolean { return code.startsWith("a", -1); }
function parse(text: string): number { return parseInt(text, 16); }
function whole(ids: number[]): boolean { return ids.includes(42); }
`;
test('a function reads the same whether or not a call is written below it', () => {
  const alone = codeToCore(SHOP, 'typescript'), called = codeToCore(`${SHOP}\nconsole.log(reorder([42, 7]), promo("VIP123"), early("abc"), whole([42, 7]));\n`, 'typescript');
  const told = (r) => r.functions.map((f) => [f.name, f.exact, f.conditional, f.notTranslated.map((n) => n.why)]);
  assert.deepEqual(told(alone), told(called));
  assert.deepEqual(alone.functions.map((f) => [f.name, f.exact]), [['reorder', true], ['promo', true], ['early', true], ['parse', false], ['whole', true]]);
  const body = (r, name) => new RegExp(`^To ${name} with [^\\n]*\\n((?: {2}[^\\n]*\\n)+)`, 'm').exec(r.core)?.[1];
  for (const name of ['reorder', 'promo', 'early', 'parse', 'whole']) { assert.ok(body(alone, name), name); assert.equal(body(alone, name), body(called, name), name); }
  const c = compileCore(called.core, { file: 'main.thunder' }); assert.ok(c.ok, called.core);
  assert.equal(runInProcess({ entry: c, cwd: '.', steps: 200000 }).stdout.trim(), 'new yes yes yes');
});

test('thunder read --as-core and the library say the same about each function', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-arguments-'));
  try {
    writeFileSync(join(dir, 'shop.ts'), SHOP);
    const lib = codeToCore(SHOP, 'typescript');
    const json = JSON.parse(spawnSync(process.execPath, [CLI, 'read', join(dir, 'shop.ts'), '--as-core', '--json'], { encoding: 'utf8' }).stdout);
    const told = (r) => r.functions.map((f) => ({ name: f.name, exact: f.exact, conditional: f.conditional, notTranslated: f.notTranslated.map((n) => [n.line, n.why]), assumes: f.assumptions.map((a) => a.says) }));
    assert.deepEqual(told(json), told(lib)); assert.equal(json.core, lib.core);
    const r = spawnSync(process.execPath, [CLI, 'read', join(dir, 'shop.ts'), '--as-core'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trimEnd(), lib.core.trimEnd());
    assert.match(r.stderr, /4 of 5 functions printed exactly as Thunder Core/);
    assert.match(r.stderr, /1 line not translated/);
    assert.match(r.stderr, /parse: not safely editable: line 4: parseInt with base 16/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── exact only while something assumed is true: said as its own state, never as plain "exact" ──

const ALNUM = 'def promo(code: str) -> bool:\n    return code.isalnum()\n\ndef fee(total: int) -> int:\n    return 0 if total >= 5000 else 499\n';
test('isalnum(): every letter and digit of the whole text is tested, and the digits it takes for granted are said', () => {
  const calls = ['"VIP123"', '"VIP"', '"123"', '"VIP-123"', '"VIP 123"', '""', '"é9"', '"!"', '"a_b"'];
  const want = ['yes', 'yes', 'yes', 'no', 'no', 'no', 'yes', 'no', 'no'];
  const source = `${ALNUM}\n${calls.map((c) => `print(promo(${c}))`).join('\n')}\n`;
  const t = translated('python', source);
  assert.deepEqual(t.lines, want, t.core);
  if (originals.python) { const o = originals.python([source])[0]; assert.deepEqual(o.out.trimEnd().split('\n').map((l) => (l === 'True' ? 'yes' : 'no')), want); }
  const r = codeToCore(ALNUM, 'python'), promo = r.functions.find((f) => f.name === 'promo'), fee = r.functions.find((f) => f.name === 'fee');
  assert.deepEqual([promo.exact, promo.conditional], [true, true]);
  assert.match(promo.assumptions.map((a) => a.says).join('; '), /the digits are 0 to 9/);
  assert.deepEqual([fee.exact, fee.conditional, fee.assumptions], [true, false, []]); // (nothing assumed: plainly exact)
  // Outside what is assumed the two differ, which is why it is said: Python counts a digit of another script.
  const outside = translated('python', `${ALNUM}\nprint(promo("\\u0663"))\n`);
  assert.deepEqual(outside.lines, ['no']);
  if (originals.python) assert.equal(originals.python([`${ALNUM}\nprint(promo("\\u0663"))\n`])[0].out.trim(), 'True');
});

test('the command line and its JSON say which functions are exact only while what they assume is true', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-arguments-'));
  try {
    writeFileSync(join(dir, 'promo.py'), ALNUM);
    const r = spawnSync(process.execPath, [CLI, 'read', join(dir, 'promo.py'), '--as-core'], { encoding: 'utf8' });
    assert.match(r.stderr, /2 of 2 functions printed exactly as Thunder Core \(1 of them holds only while what it assumes is true: not checked when it runs\)\./);
    // The condition is in the printed Core (saving stdout keeps it), so the summary counts it instead of saying it twice.
    assert.match(r.stdout, /^To promo with [^\n]*\n {2}# assumes: the digits are 0 to 9\n/m);
    assert.match(r.stderr, /1 assumption, marked # assumes \(reasons: --json\)\./);
    assert.doesNotMatch(r.stdout, /^To fee[^\n]*\n {2}# assumes/m);
    const json = JSON.parse(spawnSync(process.execPath, [CLI, 'read', join(dir, 'promo.py'), '--as-core', '--json'], { encoding: 'utf8' }).stdout);
    assert.deepEqual(json.functions.map((f) => [f.name, f.exact, f.conditional]), [['promo', true, true], ['fee', true, false]]);
    // With nothing assumed the line stays as it was.
    writeFileSync(join(dir, 'fee.py'), 'def fee(total: int) -> int:\n    return 0 if total >= 5000 else 499\n');
    const plain = spawnSync(process.execPath, [CLI, 'read', join(dir, 'fee.py'), '--as-core'], { encoding: 'utf8' });
    assert.match(plain.stderr, /1 of 1 function printed exactly as Thunder Core\.\n/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a list taken apart into names says how many parts it must have', () => {
  for (const [code, says] of [
    ['function f(xs: number[][]) { return xs.map(([a, b]) => a + b); }', /exactly as many parts as there are names/],
    ['function f(xs: number[][]) { let t = 0; for (const [a] of xs) { t += a; } return t; }', /at least one part/],
    ['function f(xs: number[][]) { return xs.map(([a]) => a); }', /at least one part/],
  ]) assert.ok(codeToCore(code, 'typescript').functions[0].assumptions.some((a) => says.test(a.says)), code);
});
