// Is a simplified function still the same function? (thunder build --simplify; see core/simplify.mjs)
//
// Each function is modeled twice, as written and as rewritten, by the same reader that claims use; Z3 is asked for any
// input where the two answer differently, or where one stops and the other does not. Only "there is none" lets a rewrite
// through. This is about this one step, for the functions it names: not the rest of the compiler, and not the code in the
// other language.

import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sha256, COMPILER_VERSION } from './emit.mjs';
import { compileCore } from './core/index.mjs';
import { SIMPLIFY_VERSION, simplifyFunction } from './core/simplify.mjs';
import { proveSame } from './prove.mjs';

/** A function's tree as text, for a fingerprint: what it says, not where it stands. */
const printed = (f) => JSON.stringify([f.params.map((p) => [p.name, p.type?.k ?? null]), f.body], (k, v) => (['line', 'col', 'ref', 'type', 'record'].includes(k) ? undefined : typeof v === 'bigint' ? `${v}n` : v));

/**
 * Check every function of one file. Gives [{ function, rewrites, result: 'same' | 'different' | 'not settled', reason,
 * example, before, after, pass, compiler, solver }], only for functions the step would change.
 */
export async function checkSimplify(file, source, { rules, stepRules, ...opts } = {}) {
  const r = compileCore(source, { file }); if (!r.ok) return [];
  const out = [];
  for (const f of r.program.body.filter((b) => b.k === 'func')) {
    const name = f.text ?? f.name, before = sha256(printed(f)), rewrites = simplifyFunction(f, rules, stepRules); if (!rewrites) continue;
    const only = Object.assign((n) => n === name, { rules, stepRules });
    const set = { schema: 'thunder-claims-v1', rule: { file, name, version: null }, inputs: {}, given: [], claims: [] };
    const p = await proveSame([{ path: file, source }], [{ path: file, source }], set, set, { ...opts, compileNew: { simplify: only } });
    out.push({ function: name, rewrites, result: { proven: 'same', violated: 'different' }[p.status] ?? 'not settled', reason: p.reason ?? null, example: p.example, before, after: sha256(printed(f)), pass: SIMPLIFY_VERSION, compiler: COMPILER_VERSION, solver: p.solver, query: p.query ?? null });
  }
  return out;
}

// Run by the build, which is not asynchronous: node simplify-check.mjs <folder> <file …> → one JSON line.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [project, ...files] = process.argv.slice(2), out = {};
  for (const f of files) out[f] = await checkSimplify(f, readFileSync(f, 'utf8'), { project });
  process.stdout.write(`${JSON.stringify(out)}\n`);
}
