// The converter and explainer pages show only what the compiler really does. These tests hold every page's example to
// that: it converts exactly, compiles to every target, runs with the right answers, and reads every step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { CONVERSIONS, CORE_TARGETS, EXPLAINERS, convert, explain, conversionBySlug, conversionSays, summarizeFunctions } from "./convert.mjs";
import { pythonToCore } from "../../compiler/src/core/from-python.mjs";
import { compileCore } from "../../compiler/src/core/index.mjs";
import { runInProcess } from "../../compiler/src/core/engine-core.mjs";

const run = (core) => {
  const c = compileCore(core, { file: "main.thunder" });
  assert.ok(c.ok, c.diagnostics?.map((d) => d.message).join("\n"));
  return runInProcess({ entry: c, cwd: "." });
};

test("every converter page's example converts exactly, with nothing left untranslated", () => {
  assert.equal(CONVERSIONS.length, 12);
  for (const c of CONVERSIONS) {
    const r = convert(c.example, c.from, c.to);
    assert.ok(r.ok, `${c.slug}: ${r.problems.join("; ")}`);
    assert.deepEqual(r.notTranslated, [], c.slug);
    assert.equal(r.exact, r.total, c.slug);
    assert.ok(r.output.trim().length > 100, `${c.slug}: no output`);
    assert.doesNotMatch(r.output, /cannot be written/, c.slug);
  }
});

test("pages exist only for conversions the compiler does", () => {
  const sources = new Set(CONVERSIONS.map((c) => c.from));
  assert.deepEqual([...sources].sort(), ["python", "thunder"]);
  for (const t of CORE_TARGETS) assert.ok(conversionBySlug(`thunder-to-${t}`), t);
  const r = convert("class A {}", "java", "python");
  assert.equal(r.ok, false);
  assert.match(r.problems[0], /from Python and from Thunder today, not from Java/);
});

test("the Thunder example runs on the Thunder engine and says the right answers", () => {
  const out = run(conversionBySlug("thunder-to-python").example);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, "11\nB\n"); // 3 kg, not express: 5 + 3 * 2; a score of 85
});

test("the Python example, converted to Thunder Core, gives the same answers as the original Python", () => {
  const c = conversionBySlug("python-to-java");
  const core = convert(c.example, "python", "thunder").output;
  const calls = [["shipping cost with 3 and true", "shipping_cost(3, True)"], ["grade with 85", "grade(85)"], ["grade with 42", "grade(42)"], ["shipping cost with 2 and false", "shipping_cost(2, False)"], ["total with [3, 4, 5]", "total([3, 4, 5])"]];
  const out = run(`${core}\n${calls.map(([t]) => `say ${t}`).join("\n")}\n`);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.stdout.trim().split("\n"), ["22", "B", "F", "9", "12"]);
  // The original, when Python is installed: the same answers.
  const py = spawnSync("python3", ["-c", `${c.example}\n${calls.map(([, p]) => `print(${p})`).join("\n")}`], { encoding: "utf8" });
  if (py.error) return;
  assert.deepEqual(py.stdout.trim().split("\n"), ["22", "B", "F", "9", "12"]); // whole numbers: the two print the same
});

test("every explainer page's example is read step by step, methods included", () => {
  assert.deepEqual(EXPLAINERS.map((e) => e.lang).sort(), ["csharp", "go", "java", "javascript", "python", "rust", "typescript"]);
  for (const e of EXPLAINERS) {
    const r = explain(e.example, e.lang);
    assert.ok(r.ok, `${e.lang}: ${r.problem}`);
    assert.match(r.text, /Ask: /, `${e.lang}: the steps are not explained`);
  }
});

// "Converted exactly" is said only when nothing is assumed. With an assumption, the page says so and lists it.
test("a conversion that assumes something never says exactly, and its assumptions are listed", () => {
  const plain = convert("def add_one(a):\n    return a + 1\n", "python", "thunder");
  assert.equal(plain.conditional, 0);
  assert.deepEqual(conversionSays(plain), { text: "1 of 1 function converted exactly.", exactly: true, assumptions: [] });

  for (const source of ["def with_tax(price):\n    return price * 1.0825\n", "def to_quantity(text):\n    return int(text)\n", "def half(total):\n    return total / 2\n"]) {
    const r = convert(source, "python", "thunder"), says = conversionSays(r);
    assert.equal(r.exact, 1, source); assert.equal(r.conditional, 1, source);
    assert.equal(says.exactly, false, source); assert.doesNotMatch(says.text, /exact/i, source);
    assert.match(says.text, /^1 of 1 function converted\. It gives the same answers as the Python only when the assumptions? below holds?\.$/, source);
    assert.equal(says.assumptions.length, r.assumptions.length); assert.ok(says.assumptions.length >= 1, source);
    for (const a of says.assumptions) { assert.equal(typeof a.fn, "string"); assert.ok(a.line >= 1); assert.ok(a.says.length > 10); assert.ok(a.brief.length > 3 && a.brief.length <= a.says.length); }
  }

  const mixed = conversionSays(convert("def add_one(a):\n    return a + 1\n\ndef with_tax(price):\n    return price * 1.0825\n", "python", "thunder"));
  assert.match(mixed.text, /^2 of 2 functions converted: 1 exactly, 1 only when the assumptions? below holds?\.$/);
  assert.equal(mixed.exactly, false);
});

test("the counts come from each function, whatever it is called", () => {
  const says = conversionSays(summarizeFunctions(pythonToCore("def markup(cost):\n    return cost * 1.2\n\ndef double(n):\n    return n + n\n\ndef third(n):\n    return n / 3\n").functions));
  assert.match(says.text, /^3 of 3 functions converted: 1 exactly, 2 only when the assumptions below hold\.$/);
  assert.deepEqual([...new Set(says.assumptions.map((a) => a.fn))], ["markup", "third"]);
});

test("every surface that names a conversion's result uses the one sentence and shows the assumptions", () => {
  for (const file of ["../components/ConvertTool.tsx", "../app/live/LiveClient.tsx"]) {
    const text = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(text, /conversionSays\(/, file); assert.match(text, /<Assumptions /, file);
    assert.doesNotMatch(text, /converted exactly|said exactly/, file);
  }
});

test("a conversion that is exact only while something assumed is true says so, and says what", () => {
  const r = convert("def promo(code: str) -> bool:\n    return code.isalnum()\n\ndef fee(total: int) -> int:\n    return 0 if total >= 5000 else 499\n", "python", "thunder");
  assert.equal(r.ok, true);
  assert.deepEqual([r.exact, r.conditional, r.total], [2, 1, 2]);
  assert.deepEqual(r.assumed, ["the digits are 0 to 9"]);
  const plain = convert("def fee(total: int) -> int:\n    return 0 if total >= 5000 else 499\n", "python", "thunder");
  assert.deepEqual([plain.exact, plain.conditional, plain.assumed], [1, 0, []]);
});

test("the example every converter page opens with is plainly exact: nothing is assumed", () => {
  for (const c of CONVERSIONS.filter((x) => x.from === "python")) {
    const r = convert(c.example, c.from, c.to);
    assert.deepEqual([r.exact, r.conditional, r.assumed], [r.total, 0, []], c.slug);
    assert.equal(conversionSays(r).exactly, true, c.slug);
  }
});
