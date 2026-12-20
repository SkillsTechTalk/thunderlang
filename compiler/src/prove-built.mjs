// The code Thunder wrote, proved to answer as the rule does, for every input:
//
//   Transfer.thunder ──Thunder's reader──▶ the rule ─────────┐
//                                                            ├─▶ Z3: is there any input where they end differently?
//   transfer.py ──a reader of its own──▶ what the code does ─┘
//        (core/read-generated.mjs)
//
// "None" makes that function Proven the same. A difference is run in that language before it is called one. Code the
// reader does not know, and code changed outside the functions, stays as it was: Tested at most. The small runtime next to
// the code, and the language itself, are trusted to do what they say (the tests run them). Node only.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { sha256, COMPILER_VERSION } from './emit.mjs';
import { answersDiffer, claimModel, claimRunner, valuesText } from './claims.mjs';
import { claimsEverywhere } from './claims-everywhere.mjs';
import { FALSE, NotModeled, pathsOf, valueOf } from './verify-model.mjs';
import { NotRead, READER_VERSION, readGenerated } from './core/read-generated.mjs';
import { builtIn, codeFiles, compareBuilt } from './core/follow.mjs';
import { buildProject } from './core/project.mjs';
import { PORTABLE } from './core/everywhere.mjs';
import { askZ3 } from './solver-z3.mjs';
import { example, solver } from './ask-solver.mjs';

const refuse = (reason, file = null, line = null) => { throw Object.assign(new NotRead(reason, line), { file }); };

/** What Thunder writes for this one file now: { file: text }. */
function writtenNow(file, source, target) {
  const tmp = mkdtempSync(join(tmpdir(), 'thunder-built-'));
  try {
    const at = join(tmp, basename(file)), out = join(tmp, 'out'); writeFileSync(at, source);
    const b = buildProject({ root: null, single: at, includeTests: true, target, out }); if (!b.ok) refuse(b.results.flatMap((r) => r.diagnostics)[0]?.message ?? 'The program does not compile.');
    return Object.fromEntries(codeFiles(out).map((f) => [f, readFileSync(join(out, f), 'utf8')]));
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** The ways through the rule's function in generated code. `code`: the files to read, `fresh`: what Thunder writes now. */
function pathsIn(model, code, fresh, target) {
  const records = model.result.program.body.filter((b) => b.k === 'record'), f = model.func;
  const here = Object.keys(fresh).map((file) => ({ file, now: readGenerated(fresh[file], target, records) })).filter((x) => [...x.now.functions.values()].some((g) => g.func || g.problem) && x.now.functions.has(f.py));
  if (here.length !== 1) refuse(`${f.text} was not found in the ${PORTABLE[target]}.`);
  const { file, now } = here[0], read = code === fresh ? now : readGenerated(code[file], target, records);
  // Only the functions were read. Anything else must be exactly what Thunder writes: an import can change what a name means.
  for (const x of Object.keys(fresh)) if (x !== file && code[x].replaceAll('\r\n', '\n') !== fresh[x].replaceAll('\r\n', '\n')) refuse('This file was changed after Thunder wrote it, and the rule uses it.', x);
  if (read.around.join('\n') !== now.around.join('\n')) refuse('The code around the functions was changed after Thunder wrote it.', file);
  // Every function the rule can reach has to be one that was read.
  const funcs = new Map(), types = new Set(), reach = (name) => {
    if (funcs.has(name)) return; const g = read.functions.get(name);
    if (!g) refuse(`It calls ${name}, which is not in this file.`, file);
    if (g.problem) refuse(g.problem, file, g.line);
    funcs.set(name, g.func); const go = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(go); return; } if (x.k === 'call') reach(x.name); if (x.k === 'new') types.add(x.py); Object.values(x).forEach(go); }; go(g.func.body);
  };
  reach(f.py); for (const t of types) if (read.types.get(t)) refuse(read.types.get(t), file);
  const g = funcs.get(f.py); if (g.params.length !== model.inputs.length) refuse(`It takes ${g.params.length} input${g.params.length === 1 ? '' : 's'}, and the rule takes ${model.inputs.length}.`, file);
  const program = { program: { body: [...funcs.values(), ...records.map((r) => ({ ...r, rules: [] }))] } };
  try { return { file, paths: pathsOf([program], g, model.inputs.map((x) => x.value), { ...model.opts, zeroMoney: true }) }; } catch (e) { if (!(e instanceof NotModeled)) throw e; return refuse(e.message, file); }
}

/**
 * Prove that generated code answers as the rule does. `built`: a folder made by thunder build (else the code Thunder writes
 * now is used), `ruleFile`: the Thunder file it came from. Gives { ok, solver, results: [{ target, name, file, function,
 * status: 'proven' | 'violated' | 'incomplete', reason, line, example, report, query, code }] }; `report` is the run that
 * showed a difference. `change(target, files)` can alter the code Thunder writes, for tests.
 */
export async function proveBuilt(files, set, { targets, built = null, ruleFile = null, z3 = null, seconds = 10, signal = null, project = null, env, change = null, timeout } = {}) {
  const model = claimModel(files, { ...set, claims: [] }); if (!model.ok) return { ok: false, reason: model.reason };
  if (model.language !== 'thunder') return { ok: false, reason: `Only code Thunder wrote from a Thunder file can be proved this way, and ${model.file} is ${model.language}.` };
  const z = await solver({ path: z3, project, signal, ...(env ? { env } : {}) }); if (z.reason) return { ok: false, reason: z.reason };
  const opts = { seconds, signal }, can = [...model.domain, ...model.given.map((g) => g.term)], any = await askZ3(z.path, can, opts);
  if (any.answer !== 'yes') return { ok: false, reason: any.answer === 'no' ? 'No input fits the limits and what is given, so there is nothing to compare.' : any.reason };
  const wanted = targets ?? Object.keys(PORTABLE), folders = built ? builtIn(built).filter((b) => wanted.includes(b.target)) : wanted.map((target) => ({ target }));
  const results = [];
  for (const b of folders) {
    const r = { target: b.target, name: PORTABLE[b.target], file: null, function: model.func.text, status: 'incomplete', reason: null, line: null, example: null }; results.push(r);
    try {
      let fresh, code;
      if (built) {
        const c = compareBuilt(b, ruleFile, { code: true }); if (!c.ok) refuse(c.reason);
        if (c.extra.length) refuse('Thunder did not write this file, and the code could use it.', c.extra[0]);
        fresh = c.code; code = Object.fromEntries(Object.keys(fresh).map((f) => [f, readFileSync(join(b.dir, f), 'utf8')]));
      } else { fresh = code = writtenNow(model.file, model.source, b.target); if (change) { code = { ...fresh }; change(b.target, code); } }
      const there = pathsIn(model, code, fresh, b.target); r.file = there.file; r.code = sha256(code[there.file]);
      const { differ, problem } = answersDiffer(model.paths, there.paths, { messages: true }); if (problem) refuse(problem, there.file);
      if (differ === FALSE) { r.status = 'proven'; continue; }
      const hit = await example(z, [...can, differ], model, opts); r.query = sha256(hit.query);
      if (hit.answer === 'no') { r.status = 'proven'; continue; }
      if (hit.answer !== 'yes') refuse(hit.reason, there.file);
      // Is it so? Run both on that input, the code in its own language.
      const a = claimRunner(model)(hit.vars), says = valuesText(model, a.values ?? {}); if (a.failed || !a.agrees) refuse('Z3 found an example, but Thunder\'s engine does not agree with it. This is a problem in Thunder, not in your rule. Please report it.');
      r.example = { values: a.values, says, thunder: a.answer ?? `stops: ${a.stops}` };
      const ran = claimsEverywhere(files, set, { examples: [r.example], targets: [b.target], ...(built ? { built, ruleFile } : {}), ...(timeout ? { timeout } : {}), ...(change ? { change: (t, out) => { const now = Object.fromEntries(codeFiles(out).map((f) => [f, readFileSync(join(out, f), 'utf8')])), was = { ...now }; change(t, now); for (const f of Object.keys(now)) if (now[f] !== was[f]) writeFileSync(join(out, f), now[f]); } } : {}) });
      const t = ran.report?.targets[0], d = t?.differences?.find((x) => x.input === says.replace(/["\\{}]/g, "'"));
      const message = (p) => p.find((x) => valueOf(x.when, hit.vars))?.stops, stops = [message(model.paths), message(there.paths)];
      if (!d && stops.every((x) => x != null)) refuse(`Both stop when ${says}, with different messages: "${stops[0]}" in Thunder, and "${stops[1]}" in the ${r.name}.`, there.file);
      if (d) { Object.assign(r, { status: 'violated', report: t }); r.example.here = d.here; } else refuse(t?.state === 'agrees' ? `Z3 found an input where they differ (${says}), but the ${r.name} gave the same answer when it ran. This is a problem in Thunder. Please report it.` : `They may differ when ${says}, and the ${r.name} could not be run to check it: ${t?.why?.split('\n')[0] ?? ran.reason ?? t?.state ?? 'it did not run'}`, there.file);
    } catch (e) { if (!(e instanceof NotRead)) throw e; r.reason = e.message; r.line = e.line; r.file = e.file ?? r.file; }
  }
  return { ok: true, compiler: COMPILER_VERSION, reader: READER_VERSION, solver: { name: 'z3', version: z.version }, trusted: ['Thunder\'s readers of the rule and of the code', 'the small runtime next to the code', 'the language the code is in', 'Z3'], inputs: model.inputs.map((x) => x.says), given: set.given, results };
}
