#!/usr/bin/env node
// Any language → Thunder Core → run both: the measured round trip for every fixture in test/fixtures/to-core/<lang>/.
// Each fixture names its checks in comments: `// check total: [[150, 2], [0, 1]]` (each inner list is one call's inputs).
// Only functions printed EXACTLY are run (that is the claim being checked); the others are counted with their reasons.
//
//   node scripts/core-any-language.mjs              # every language, a summary
//   node scripts/core-any-language.mjs java --json  # one language, every case
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeToCore, coreLanguageForFile } from '../src/core/from-code.mjs';
import { verifyCodeRoundTrip } from '../src/core/round-trip-code.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'to-core');

/** The checks a fixture names: [{ name, inputs }]. */
export function checksOf(source) {
  return [...source.matchAll(/^\s*(?:\/\/|#)\s*check\s+([A-Za-z_][\w.]*[?!]?)\s*:\s*(\[.*\])\s*$/gm)].map((m) => ({ name: m[1], inputs: JSON.parse(m[2]) }));
}

/** Print one fixture as Core and run its exact functions both ways. */
export function checkFixture(file) {
  const source = readFileSync(file, 'utf8');
  const language = coreLanguageForFile(file);
  const printed = codeToCore(source, language);
  const checks = checksOf(source);
  const byName = new Map(printed.functions.map((f) => [f.name, f]));
  const calls = [];
  const skipped = [];
  for (const c of checks) {
    const f = byName.get(c.name);
    if (!f) { skipped.push({ name: c.name, why: 'no such function was read' }); continue; }
    if (!f.exact) { skipped.push({ name: c.name, why: 'not exact', notTranslated: f.notTranslated }); continue; }
    // A method: its first input is the object, written as its fields ({"balance": 100}); after the call the object's
    // fields are compared too, so a field the method sets is checked as well as the value it gives back.
    const object = f.object ? { ...f.object, keys: Object.keys(c.inputs[0]?.[0] ?? {}) } : undefined;
    calls.push({ name: f.name, coreName: f.coreName, params: f.inputs, returns: f.returnType, inputs: c.inputs, ...(f.property ? { property: true } : {}), ...(object ? { object } : {}) });
  }
  const run = calls.length ? verifyCodeRoundTrip({ language, source, core: printed.core, calls }) : { ran: true, calls: [] };
  return { file, language, printed, checks, skipped, run };
}

export function checkLanguage(lang) {
  const dir = join(ROOT, lang);
  return readdirSync(dir).filter((f) => coreLanguageForFile(f) === lang).sort().map((f) => checkFixture(join(dir, f)));
}

export function summarize(results) {
  const s = { ts: { cases: 0, same: 0, atCheck: 0, byCore: 0, differ: [], errors: [] }, atCheck: 0, byCore: 0, stops: [], files: results.length, functions: 0, exact: 0, checked: 0, cases: 0, same: 0, tolerance: 0, differ: [], notRun: [], reasons: new Map(), assumptions: 0 };
  for (const r of results) {
    s.functions += r.printed.functions.length;
    s.exact += r.printed.functions.filter((f) => f.exact).length;
    s.assumptions += r.printed.functions.reduce((n, f) => n + f.assumptions.length, 0);
    for (const f of r.printed.functions) for (const n of f.notTranslated) { const k = n.why.replace(/\b(line \d+|[A-Za-z_]\w*\(\))/g, '…'); s.reasons.set(n.why, (s.reasons.get(n.why) ?? 0) + 1); void k; }
    if (!r.run.ran) { s.notRun.push(`${r.file}: ${r.run.error}`); continue; }
    if (r.run.secondTarget?.error) s.ts.errors.push(`${r.file.split('/').pop()}: ${r.run.secondTarget.error}`);
    for (const c of r.run.calls) for (const k of c.cases) if (k.typescript) { s.ts.cases++; if (k.typescript.same) s.ts.same++; else if (k.typescript.stoppedAtCheck) s.ts.atCheck++; else if (k.typescript.stoppedByCore) s.ts.byCore++; else s.ts.differ.push(`${r.file.split('/').pop()} ${c.name}(${k.input}): ${k.typescript.why}`); }
    for (const c of r.run.calls) {
      s.checked++;
      for (const k of c.cases) { s.cases++; if (k.same) s.same++; if (k.tolerance) s.tolerance++; if (k.stoppedAtCheck) s.atCheck++; else if (k.stoppedByCore) { s.byCore++; s.stops.push(`${r.file.split('/').pop()} ${c.name}(${k.input}): ${k.core.error}`); } else if (!k.same) s.differ.push(`${r.file.split('/').pop()} ${c.name}(${k.input}): ${k.why}`); }
    }
  }
  return s;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const langs = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const json = process.argv.includes('--json');
  for (const lang of langs.length ? langs : readdirSync(ROOT)) {
    const results = checkLanguage(lang);
    const s = summarize(results);
    if (json) { console.log(JSON.stringify(results.map((r) => ({ file: r.file, core: r.printed.core, functions: r.printed.functions, skipped: r.skipped, run: r.run })), null, 2)); continue; }
    console.log(`\n${lang}: ${s.files} files, ${s.functions} functions, ${s.exact} printed exactly; ${s.checked} run both ways on ${s.cases} inputs: ${s.same} the same${s.tolerance ? ` (${s.tolerance} within float tolerance)` : ''}, ${s.atCheck} stopped at a check Thunder wrote, ${s.byCore} stopped by Core's own rules where the original went on, ${s.cases - s.same - s.atCheck - s.byCore} different; ${s.assumptions} assumptions written`);
    console.log(`  second target (Core compiled to TypeScript): ${s.ts.cases} inputs: ${s.ts.same} the same, ${s.ts.atCheck} stopped at a check, ${s.ts.byCore} stopped by Core's rules, ${s.ts.cases - s.ts.same - s.ts.atCheck - s.ts.byCore} different`);
    for (const x of s.stops) console.log(`  stopped by Core ${x}`);
    for (const d of s.ts.differ) console.log(`  DIFFERENT as TypeScript ${d}`);
    for (const e of s.ts.errors) console.log(`  TypeScript target not run: ${e}`);
    for (const d of s.differ) console.log(`  DIFFERENT ${d}`);
    if (process.argv.includes('--checks')) for (const r of results) for (const c of r.run.calls ?? []) for (const k of c.cases) if (k.stoppedAtCheck) console.log(`  stopped at check ${r.file.split('/').pop()} ${c.name}(${k.input}): ${k.core.error}`);
    for (const n of s.notRun) console.log(`  NOT RUN ${n}`);
    const top = [...s.reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    for (const [why, n] of top) console.log(`  not translated x${n}: ${why}`);
  }
}
