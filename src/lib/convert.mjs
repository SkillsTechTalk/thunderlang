// The converter pages (/convert) and the explainer pages (/explain): which conversions Thunder really does, and one
// convert() that the pages (at build time), the in-browser tool, and the tests all share, so a page can never show
// output the compiler did not write.
//
// What is real today (and only this is offered):
//   Python -> Thunder Core          the reader's meaning tree printed as Core (thunder read --as-core)
//   Python -> Java, C#, TypeScript, Go, Rust, Python
//                                   through Thunder Core: Python -> Core -> the target, the same compiler as thunder build
//   Thunder Core -> Python, TypeScript, C#, Java, Go, Rust
//   Code in Python, TypeScript, JavaScript, Java, C#, Go, Rust -> plain English (the reading OpenThunder shows)
// Other languages are read into plain English but not converted to Core, so they get explainer pages, not converters.

import { pythonToCore } from "../../compiler/src/core/from-python.mjs";
import { briefAssumption } from "../../compiler/src/core/assume-words.mjs";
import { compileCore } from "../../compiler/src/core/index.mjs";
import { toPython } from "../../compiler/src/core/target-python.mjs";
import { toTypeScript } from "../../compiler/src/core/target-typescript.mjs";
import { toCSharp } from "../../compiler/src/core/target-csharp.mjs";
import { toJava } from "../../compiler/src/core/target-java.mjs";
import { toGo, goNamespaces } from "../../compiler/src/core/target-go.mjs";
import { toRust } from "../../compiler/src/core/target-rust.mjs";
import { targetRefusals } from "./core-targets.mjs";
import { thunderModel, readLevel } from "../../compiler/src/model.mjs";

/** Languages, by key: how people name them, and the file name the highlighter uses. */
export const LANGUAGES = {
  python: { name: "Python", file: "main.py", ext: "py" },
  thunder: { name: "Thunder", file: "main.thunder", ext: "thunder" },
  java: { name: "Java", file: "Main.java", ext: "java" },
  csharp: { name: "C#", file: "Main.cs", ext: "cs" },
  typescript: { name: "TypeScript", file: "main.ts", ext: "ts" },
  javascript: { name: "JavaScript", file: "main.js", ext: "js" },
  go: { name: "Go", file: "main.go", ext: "go" },
  rust: { name: "Rust", file: "main.rs", ext: "rs" },
};

/** The languages Thunder Core compiles to, in the order the site lists them. */
export const CORE_TARGETS = ["python", "typescript", "csharp", "java", "go", "rust"];

// Type hints and whole dollars, so the first thing a visitor sees converts with nothing assumed (a test holds it to
// that). Without hints, or with a decimal like 1.5, the converter lists what it assumes under the result.
const PYTHON_EXAMPLE = `def shipping_cost(weight: int, express: bool) -> int:
    """Five dollars plus two per kilo; express costs twice as much."""
    if weight <= 0:
        raise ValueError("weight must be positive")
    cost = 5 + weight * 2
    if express:
        cost = cost * 2
    return cost


def grade(score: int) -> str:
    if score >= 90:
        return "A"
    elif score >= 80:
        return "B"
    elif score >= 70:
        return "C"
    return "F"


def total(prices: list[int]) -> int:
    result = 0
    for price in prices:
        result = result + price
    return result
`;

const THUNDER_EXAMPLE = `To shipping cost:
  Receive weight and express
  When weight is at most 0:
    Stop with "weight must be positive"
  Set cost to 5 + weight * 2
  When express is true:
    Set cost to cost * 2
  Give cost

To grade:
  Receive score
  When score is at least 90:
    Give "A"
  Otherwise when score is at least 80:
    Give "B"
  Otherwise when score is at least 70:
    Give "C"
  Give "F"

say shipping cost with 3 and false
say grade with 85
`;

/** Every converter page: from, to, and the example it starts with. */
export const CONVERSIONS = [
  { from: "python", to: "thunder" },
  ...["java", "csharp", "typescript", "go", "rust"].map((to) => ({ from: "python", to })),
  ...CORE_TARGETS.map((to) => ({ from: "thunder", to })),
].map((c) => ({
  ...c,
  slug: `${c.from}-to-${c.to}`,
  example: c.from === "python" ? PYTHON_EXAMPLE : THUNDER_EXAMPLE,
}));

export const conversionBySlug = (slug) => CONVERSIONS.find((c) => c.slug === slug) ?? null;

/**
 * Convert source from one language to another, with the real compiler.
 * Returns { ok, output, core, exact, conditional, total, assumed: [...], notTranslated: [{ fn, line, why }], assumptions: [{ fn, line, says, brief }], problems: [...] }.
 * conditional: how many of the exact functions are exact only while what they assume holds; assumed: those
 * assumptions in short, each once; assumptions: the same, one per function and line, for listing under the result.
 * ok is false when nothing could be written; output may still hold a partial conversion with its problems named.
 */
export function convert(source, from, to) {
  const result = { ok: false, output: "", core: "", exact: 0, conditional: 0, assumed: [], total: 0, notTranslated: [], assumptions: [], problems: [] };
  let core = source;
  if (from === "python") {
    let r;
    try { r = pythonToCore(source); } catch (e) { result.problems.push(messageOf(e)); return result; }
    core = r.core;
    result.core = r.core;
    Object.assign(result, summarizeFunctions(r.functions));
    result.notTranslated = [
      ...r.module.notTranslated.map((n) => ({ fn: "", line: n.line, why: n.why })),
      ...r.functions.flatMap((f) => f.notTranslated.map((n) => ({ fn: f.name, line: n.line, why: n.why }))),
    ];
    if (!r.functions.length && !core.trim()) { result.problems.push("No function Thunder can read yet: write a def."); return result; }
    if (to === "thunder") { result.ok = true; result.output = core; return result; }
  } else if (from !== "thunder") {
    result.problems.push(`Thunder converts from Python and from Thunder today, not from ${LANGUAGES[from]?.name ?? from}.`);
    return result;
  }
  const c = compileCore(core, { file: "main.thunder" });
  if (!c.ok) {
    result.problems.push(...c.diagnostics.map((d) => `Line ${d.line ?? "?"}: ${d.message}${d.code ? ` [${d.code}]` : ""}`));
    return result;
  }
  const refused = targetRefusals(c, to);
  if (refused.length) {
    result.problems.push(...refused.map((d) => `Line ${d.line ?? "?"}: ${d.message}${d.code ? ` [${d.code}]` : ""}`));
    return result;
  }
  const opts = { source: "main.thunder" };
  try {
    result.output = to === "python" ? toPython(c.program, c.info, opts)
      : to === "typescript" ? toTypeScript(c.program, c.info, opts)
      : to === "csharp" ? toCSharp(c.program, c.info, opts)
      : to === "java" ? toJava(c.program, c.info, opts)
      : to === "go" ? toGo(c.program, c.info, { ...opts, module: "main", ns: goNamespaces([{ ...c, module: "main", kind: "src" }]).get("main") })
      : to === "rust" ? toRust(c.program, c.info, opts)
      : null;
    if (result.output == null) { result.problems.push(`Thunder does not compile to ${LANGUAGES[to]?.name ?? to}.`); result.output = ""; return result; }
  } catch (e) { result.problems.push(`This program can't be written in ${LANGUAGES[to].name} yet: ${messageOf(e)}`); return result; }
  result.ok = true;
  return result;
}

/**
 * Count what the translator said about each function: how many it converted, and how many of those are exact only
 * while what they assume holds (`conditional`: a decimal that Python rounds, text that must read as a number).
 * `assumptions` names each one with its function and line; `assumed` is the same claims in short, each once.
 */
export function summarizeFunctions(functions) {
  const conditional = functions.filter((f) => f.conditional);
  const assumptions = conditional.flatMap((f) => f.assumptions.map((a) => ({ fn: f.name, line: a.line, says: a.says, brief: briefAssumption(a.says) })));
  return {
    total: functions.length,
    exact: functions.filter((f) => f.exact).length,
    conditional: conditional.length,
    assumed: [...new Set(assumptions.map((a) => a.brief))],
    assumptions,
  };
}

/**
 * The one sentence every page shows under a conversion. It says "exactly" only when nothing is assumed: a function
 * converted under an assumption gives the same answers as the original only while that assumption holds.
 */
export function conversionSays({ exact, total, conditional, assumptions }, original = "Python") {
  const converted = `${exact} of ${total} function${total === 1 ? "" : "s"} converted`;
  if (!conditional) return { text: `${converted} exactly.`, exactly: true, assumptions: [] };
  const when = `only when the assumption${assumptions.length === 1 ? " below holds" : "s below hold"}`;
  const text = conditional === exact
    ? `${converted}. ${exact === 1 ? "It gives" : "They give"} the same answers as the ${original} ${when}.`
    : `${converted}: ${exact - conditional} exactly, ${conditional} ${when}.`;
  return { text, exactly: false, assumptions };
}

/** The languages the explainer reads, each with a small example. */
export const EXPLAINERS = [
  { lang: "python", example: PYTHON_EXAMPLE },
  { lang: "javascript", example: `// Nearby orders of $20 or more are delivered free.
function deliveryFee(total, distanceKm) {
  if (total >= 20 && distanceKm <= 5) return "Free";
  if (distanceKm > 15) return "TooFar";
  return "Standard";
}
` },
  { lang: "typescript", example: `/** Nearby orders of $20 or more are delivered free. */
export function deliveryFee(total: number, distanceKm: number): string {
  if (total >= 20 && distanceKm <= 5) return "Free";
  if (distanceKm > 15) return "TooFar";
  return "Standard";
}
` },
  { lang: "java", example: `class Delivery {
  /** Nearby orders of $20 or more are delivered free. */
  static String deliveryFee(double total, double distanceKm) {
    if (total >= 20 && distanceKm <= 5) return "Free";
    if (distanceKm > 15) return "TooFar";
    return "Standard";
  }
}
` },
  { lang: "csharp", example: `public static class Delivery {
  /// Nearby orders of $20 or more are delivered free.
  public static string DeliveryFee(decimal total, decimal distanceKm) {
    if (total >= 20 && distanceKm <= 5) return "Free";
    if (distanceKm > 15) return "TooFar";
    return "Standard";
  }
}
` },
  { lang: "go", example: `package delivery

// DeliveryFee: nearby orders of $20 or more are delivered free.
func DeliveryFee(total float64, distanceKm float64) string {
	if total >= 20 && distanceKm <= 5 {
		return "Free"
	}
	if distanceKm > 15 {
		return "TooFar"
	}
	return "Standard"
}
` },
  { lang: "rust", example: `/// Nearby orders of $20 or more are delivered free.
pub fn delivery_fee(total: f64, distance_km: f64) -> &'static str {
    if total >= 20.0 && distance_km <= 5.0 {
        return "Free";
    }
    if distance_km > 15.0 {
        return "TooFar";
    }
    "Standard"
}
` },
];

export const explainerByLang = (lang) => EXPLAINERS.find((e) => e.lang === lang) ?? null;

/** Code in another language, said in plain English (the "text" reading level OpenThunder shows). */
export function explain(source, lang) {
  try {
    const model = thunderModel([{ path: `your-code.${LANGUAGES[lang].ext}`, source }], { name: "your code" });
    const overview = String(readLevel(model, "text", undefined).text ?? "").trim();
    // A class's overview only names its methods: each method's own reading follows it, so every step is explained.
    const methods = model.members.filter((m) => m.owner && m.kind !== "setup" && !m.screen)
      .map((m) => String(readLevel(model, "text", m.id).text ?? "").trim()).filter(Boolean);
    const text = [overview, ...methods].filter(Boolean).join("\n\n");
    return { ok: !!text, text, problem: text ? "" : "Nothing Thunder can read yet: write a function." };
  } catch (e) {
    return { ok: false, text: "", problem: messageOf(e) };
  }
}

function messageOf(e) { return e instanceof Error ? e.message : String(e); }
