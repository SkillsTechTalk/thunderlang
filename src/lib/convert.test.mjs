// The converter and explainer pages show only what the compiler really does. These tests hold every page's example to
// that: it converts exactly, compiles to every target, runs with the right answers, and reads every step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { CONVERSIONS, CORE_TARGETS, EXPLAINERS, convert, explain, conversionBySlug } from "./convert.mjs";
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
  const calls = [["shipping cost with 3 and true", "shipping_cost(3, True)"], ["grade with 85", "grade(85)"], ["grade with 42", "grade(42)"], ["shipping cost with 0.5 and false", "shipping_cost(0.5, False)"]];
  const out = run(`${core}\n${calls.map(([t]) => `say ${t}`).join("\n")}\n`);
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(out.stdout.trim().split("\n"), ["16.5", "B", "F", "6"]);
  // The original, when Python is installed: the same answers.
  const py = spawnSync("python3", ["-c", `${c.example}\n${calls.map(([, p]) => `print(${p})`).join("\n")}`], { encoding: "utf8" });
  if (py.error) return;
  assert.deepEqual(py.stdout.trim().split("\n"), ["16.5", "B", "F", "6.0"]); // Python writes 6.0; Thunder's exact decimals write 6
});

test("every explainer page's example is read step by step, methods included", () => {
  assert.deepEqual(EXPLAINERS.map((e) => e.lang).sort(), ["csharp", "go", "java", "javascript", "python", "rust", "typescript"]);
  for (const e of EXPLAINERS) {
    const r = explain(e.example, e.lang);
    assert.ok(r.ok, `${e.lang}: ${r.problem}`);
    assert.match(r.text, /Ask: /, `${e.lang}: the steps are not explained`);
  }
});
