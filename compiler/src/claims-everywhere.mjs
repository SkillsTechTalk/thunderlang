// thunder prove <claims> --all-targets: the rule a claims file is about, run in all six languages on the same inputs.
//
//   the examples that break a claim ─┐
//   the edges of the rule ───────────┼─▶ one Test per input ─▶ Thunder engine, Python, TypeScript, C#, Java, Go, Rust
//   seeded inputs in between ────────┘    (it expects what the Thunder engine answered)
//
// This checks that the generated code answers as Thunder does on the inputs that ran. It is Tested, never Proven, whatever
// the solver said about the rule itself.

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { baseKind, claimModel, claimRunner, edgeCases, everyday, valuesText, varsFor } from './claims.mjs';
import { valueOf } from './verify-model.mjs';
import { RecordVal, show } from './core/engine-values.mjs';
import { PORTABLE, testEverywhere } from './core/everywhere.mjs';
import { builtIn, compareBuilt, generatedFrom, useBuilt } from './core/follow.mjs';

/** "Rule.thunder, line 13 (reached from line 25): too much  [TC507]" is the rule stopping, said as Thunder says it. */
const stopped = (said) => { const m = /^\S+, line \d+(?: \(reached from line \d+\))?: (.*?) +\[TC507\]$/s.exec(said); return m ? `stops: ${m[1]}` : said; };
const money = (v) => `${String(v).startsWith('-') ? '-' : ''}$${String(v).replace('-', '')}`;
const written = (v, kind) => (v === null ? null : typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'object' ? null : kind === 'money' ? money(v) : kind === 'text' ? (/[{}\\\n"]/.test(v) ? null : `"${v}"`) : String(v));
/** The same numbers every time: a seeded generator (mulberry32). */
const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** The fields of a thing a rule gave, each with its value as Thunder says it, or null when it is a single value. */
const fieldsOf = (v) => (v instanceof RecordVal && !v.f.has('which') ? v.cls.fields.map((f) => [f.py.replace(/_/g, ' '), show(v.f.get(f.py) ?? null)]) : null);
/** "sender: $15.00, recipient: $14.00" back as { sender, recipient }, or null when it can't be told apart. */
function readFields(text, names) {
  const m = new RegExp(`^${names.map((n) => `${n}: (.*?)`).join(', ')}$`, 's').exec(text);
  return m && m.slice(1).every((v) => !v.includes(', ')) ? Object.fromEntries(names.map((n, i) => [n.replace(/ /g, '_'), m[i + 1]])) : null;
}

/** The input and Thunder's answer as a Test to keep in the Thunder file (a thing's fields each on their own line). */
function keptTest(model, { values, answer }, breaks) {
  if (model.language !== 'thunder' || answer.stops != null) return null;
  const v = answer.raw(), call = `${model.func.text} with ${model.inputs.map((x) => written(values[x.name], baseKind(x)).replace(/^(-?\$\d+)\.00$/, '$1')).join(' and ')}`;
  const lit = (x) => (x === null ? null : typeof x === 'string' ? (/["\\{}\n]/.test(x) ? null : `"${x}"`) : typeof x === 'object' && x instanceof RecordVal ? null : show(x).replace(/^\[.*|^\{.*/s, '').replaceAll(',', '').replace(/^(-?\$\d+)\.00$/, '$1') || null);
  const title = `${breaks[0] ? `${breaks[0].id}: ${breaks[0].says}, when ` : ''}${valuesText(model, values)}`.replace(/["\\{}]/g, "'");
  if (!(v instanceof RecordVal)) { const l = lit(v); return l === null ? null : `Test "${title}":\n  Expect ${call} to be ${l}\n`; }
  const fields = v.cls.fields.map((f) => [f.py.replace(/_/g, ' '), lit(v.f.get(f.py) ?? null)]).filter(([, l]) => l !== null);
  return fields.length ? `Test "${title}":\n  Set answer to ${call}\n${fields.map(([k, l]) => `  Expect answer's ${k} to be ${l}\n`).join('')}` : null;
}

/** Inputs to run: edges spread over all there are, then seeded ones near the numbers the rule names. */
function inputsFor(model, { edges = 60, random = 40, seed = 1 } = {}) {
  const inside = (v) => model.domain.every((t) => valueOf(t, v)) && model.given.every((g) => valueOf(g.term, v));
  const all = edgeCases(model).cases.filter(inside), step = Math.max(1, all.length / edges), next = seeded(seed);
  const out = Array.from({ length: Math.min(edges, all.length) }, (_, i) => all[Math.floor(i * step)]);
  const leaves = model.inputs.flatMap((x) => x.leaves), options = new Map(leaves.map((l) => [l.id, [...new Set(all.map((v) => v.get(l.id)))]]));
  for (let i = 0, tries = 0; all.length && i < random && tries < random * 10; tries++) {
    const v = new Map(leaves.map((l) => { const o = options.get(l.id), a = o[Math.floor(next() * o.length)], b = o[Math.floor(next() * o.length)]; return [l.id, typeof a === 'bigint' && l.k !== 'text' && !l.oneOf ? a + BigInt(Math.floor(next() * 1000)) * (b - a) / 1000n : a]; }));
    if (inside(v)) { out.push(v); i++; }
  }
  return out;
}

/**
 * Run the rule everywhere. `examples`: broken examples to include first ({ values }). Gives { ok, report, cases, skipped }
 * where report is testEverywhere's and each test's name says its input, or { ok: false, reason }.
 *
 * `built`: a folder with code Thunder wrote before (thunder build). It is that code which is run, for the languages found
 * there, so a change made to it after it was written is seen. `ruleFile` is the Thunder file it was made from.
 *
 * Each answer that differs also says where it comes from (`where`):
 *   by 'edit'       the generated code was changed: the lines, as they are and as Thunder writes them
 *   by 'generator'  Thunder itself wrote code that answers differently: a fault in Thunder, not in the rule
 * with the Thunder line that gave the answer, the generated lines made from it, and the claims the other answer breaks.
 */
export function claimsEverywhere(files, set, { examples = [], targets, change, seed = 1, timeout, command = null, built = null, ruleFile = null, cwd = process.cwd() } = {}) {
  const model = claimModel(files, set); if (!model.ok) return { ok: false, reason: model.reason };
  const run = claimRunner(model), tests = new Map(), inputs = new Map(); let skipped = 0;
  const add = (values, answer, value) => {
    const says = valuesText(model, values); if (tests.has(says)) return;
    const args = model.inputs.map((x) => written(values[x.name], baseKind(x)));
    const fields = fieldsOf(value);
    if (fields && args.every((a) => a !== null)) {
      // A thing with fields: every field at once, so a difference shows all of them.
      const title = says.replace(/["\\{}]/g, "'");
      if (fields.some(([, v]) => /["\\{}\n]/.test(v))) { skipped++; return; }
      inputs.set(title, { values, answer });
      tests.set(says, `Test "${title}":\n  Set answer to ${model.func.text}${args.length ? ` with ${args.join(' and ')}` : ''}\n  Expect "${fields.map(([k]) => `${k}: {answer's ${k}}`).join(', ')}" to be "${fields.map(([k, v]) => `${k}: ${v}`).join(', ')}"\n`);
      return;
    }
    // What Thunder answered, as it is written: a number and money as shown, text in quotes.
    const want = answer.stops != null ? null : value === null || typeof value === 'boolean' ? written(value) : typeof value === 'string' ? written(value, 'text') : /^-?\$?[\d,]+(\.\d+)?$/.test(answer.answer) ? answer.answer.replaceAll(',', '') : null;
    if (args.includes(null) || (answer.stops == null && value !== null && want === null)) { skipped++; return; }
    const call = `${model.func.text}${args.length ? ` with ${args.join(' and ')}` : ''}`;
    inputs.set(says.replace(/["\\{}]/g, "'"), { values, answer });
    tests.set(says, `Test "${says.replace(/["\\{}]/g, "'")}":\n  ${answer.stops != null ? `Expect ${call} to fail${answer.own && !/[{}\\\n"]/.test(answer.stops) && answer.stops ? ` with "${answer.stops}"` : ''}` : value === null ? `Expect (${call}) is nothing` : `Expect ${call} to be ${want}`}\n`);
  };
  const usual = everyday(model).filter((v) => model.domain.every((t) => valueOf(t, v)) && model.given.every((g) => valueOf(g.term, v))).slice(0, 12);
  for (const v of [...examples.map((e) => varsFor(model, e.values)).filter(Boolean), ...usual, ...inputsFor(model, { seed })]) {
    const r = run(v); if (r.failed || !r.agrees) return { ok: false, reason: `Thunder's model and its engine disagree when ${valuesText(model, r.values ?? {})}. This is a problem in Thunder, not in your rule.` };
    add(r.values, r, r.raw());
  }
  if (!tests.size) return { ok: false, reason: 'The rule takes or gives something that can\'t be written in a test line yet.' };
  let before = null;
  if (built) {
    if (model.language !== 'thunder' || !ruleFile) return { ok: false, reason: `Only code Thunder wrote from a Thunder file can be checked this way, and ${model.file} is ${model.language}.` };
    before = new Map(builtIn(built).filter((b) => (targets ?? Object.keys(PORTABLE)).includes(b.target)).map((b) => [b.target, { ...b, ...compareBuilt(b, ruleFile) }]));
    if (!before.size) return { ok: false, reason: `No code made by thunder build was found in ${built}. Build it first: thunder build ${model.file} --target csharp` };
    targets = [...before.keys()];
  }
  const dir = mkdtempSync(join(tmpdir(), 'thunder-claims-')), file = join(dir, model.language === 'thunder' ? basename(model.file) : 'rule.thunder'), from = new Map(), cannot = new Map();
  // The fresh build becomes the code that was built before. What it looks like is kept for finding lines in it.
  const prepare = (asBuilt) => (target, out) => {
    const b = before?.get(target);
    if (asBuilt && b) { const no = b.ok ? useBuilt(b, out) : b.reason; if (no) cannot.set(target, no); }
    change?.(target, out);
    from.set(target, (line) => generatedFrom(asBuilt && b?.ok ? b.dir : out, line));
    if (asBuilt) for (const l of new Set([...inputs.values()].map((x) => x.answer.line).filter(Boolean))) at.set(`${target} ${l}`, from.get(target)(l));
  }, at = new Map();
  try {
    writeFileSync(file, `${model.source.trimEnd()}\n\n${[...tests.values()].join('\n')}`);
    const report = testEverywhere({ root: null, single: file, cwd: dir, ...(targets ? { targets } : {}), change: prepare(true), ...(timeout ? { timeout } : {}) });
    if (report.problems) return { ok: false, reason: `The inputs could not be written as tests: ${report.problems[0].message}` };
    delete report.program;
    const thunder = model.source.split('\n'), thunderAt = (line) => (line ? { file: model.file, line, text: thunder[line - 1]?.trim() ?? '' } : null);
    for (const t of report.targets) {
      t.command = command; const b = before?.get(t.target);
      if (b) t.built = relative(cwd, b.dir) || '.';
      if (cannot.has(t.target)) { for (const k of ['ran', 'differences']) delete t[k]; Object.assign(t, { state: 'out of date', why: cannot.get(t.target) }); continue; }
      if (!t.differences) continue;
      const edits = (b?.files ?? []).flatMap((f) => f.edits.map((e) => ({ file: f.file, line: e.line, now: e.now, was: e.was, thunder: thunderAt(e.thunder) })));
      // Was it the change? Only when the code as Thunder writes it answers right.
      let by = 'generator';
      if (edits.length) { const clean = testEverywhere({ root: null, single: file, cwd: dir, targets: [t.target], change: prepare(false), ...(timeout ? { timeout } : {}) }).targets[0]; by = clean.state === 'agrees' ? 'edit' : clean.state === 'differs' ? 'generator' : 'unknown'; }
      t.differences = t.differences.map((d) => {
        const x = inputs.get(d.test); if (!x) return d;
        const was = /, but it was (.*)\.$/s.exec(d.here.replace(/ +\[TC\d+\]$/, ''))?.[1], said = was == null ? null : fieldsOf(x.answer.raw()) ? readFields(was, fieldsOf(x.answer.raw()).map(([k]) => k)) : was, other = said && x.answer.other(said);
        const size = Object.values(x.values).join('').length;
        const broken = other ? model.claims.filter((c) => !c.problem && other.breaks(c) && !x.answer.breaks(c)).map((c) => ({ id: c.id, says: c.says })) : [], text = keptTest(model, x, broken);
        return { ...d, input: d.test, thunder: x.answer.stops != null ? `stops: ${x.answer.stops}` : x.answer.answer, here: other?.answer ?? stopped(d.here), ...(x.answer.moves && other?.moves && other.moves !== x.answer.moves ? { moves: { thunder: x.answer.moves, here: other.moves } } : {}),
          breaks: broken, ...(text ? { asTest: { language: 'thunder', text } } : {}),
          where: { by, thunder: thunderAt(x.answer.line), code: at.get(`${t.target} ${x.answer.line}`) ?? [], ...(edits.length ? { edits } : {}) }, size };
      }).sort((a, b) => (/\.\d*[1-9]/.test(a.test) - /\.\d*[1-9]/.test(b.test)) || (b.breaks?.length ?? 0) - (a.breaks?.length ?? 0) || (a.size ?? 0) - (b.size ?? 0)).map(({ size, ...d }) => d);
    }
    report.complete = report.targets.every((t) => t.state === 'agrees');
    return { ok: true, cases: tests.size, skipped, seed, level: report.complete && !report.tests.failed.length ? 'tested' : report.agree ? 'partially_checked' : 'violated', report };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
