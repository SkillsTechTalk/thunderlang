// Does the compiler's own rewriting keep the meaning? Does the engine agree with the reference? (thunder ir --check)
//
// Each function is run twice by the reference evaluator (core/ir-run.mjs), as it was written and as it was rewritten, on the
// same inputs: edge values, the numbers the function names and their neighbors, and values from a seed. What it gives or why
// it stops, what it says, and what is left in the lists and records it was given must all be the same. One difference is
// shown with the inputs that show it. This is testing: "same" means on these inputs, never for every input.
import { toIr, IR_SCHEMA } from './core/ir.mjs';
import { runIr, value, say, TooLong } from './core/ir-run.mjs';
import { engineForCalls } from './core/engine-core.mjs';
import * as V from './core/engine-values.mjs';

/** The same numbers for the same seed, on every computer. */
export const dice = (seed) => { let a = seed >>> 0; return (n) => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; }; };

export function literals(ir) {
  const out = { whole: new Set(['0', '1', '-1', '2', '10']), number: new Set(['0', '1.5', '-0.1', '2.345', '0.005']), money: new Set(['0', '1', '-1', '0.01', '99.99']), text: new Set(['', 'a', 'yes', 'Zoë']) };
  const go = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach(go); return; } if (x.op === 'whole') for (const d of [-1n, 0n, 1n]) out.whole.add(String(BigInt(x.text) + d)); else if (x.op === 'number' || x.op === 'money') { out[x.op].add(x.text); if (x.op === 'money') for (const d of ['0.01', '-0.01']) out.money.add((Number(x.text) + Number(d)).toFixed(2)); } else if (x.op === 'text') out.text.add(x.text); Object.values(x).forEach(go); };
  go(ir.functions); go(ir.kept); return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s]]));
}
/** One value of a kind, as value() takes it. Null when there is none to make. */
export function make(kind, roll, seen, ir, depth = 0) {
  const pick = (xs) => xs[roll(xs.length)];
  switch (kind?.k) {
    case 'whole': return roll(4) ? BigInt(pick(seen.whole)) : BigInt(roll(2000) - 1000);
    case 'number': return { number: roll(4) ? pick(seen.number) : `${roll(400) - 200}.${roll(1000)}` };
    case 'money': return { money: roll(4) ? pick(seen.money) : `${roll(400) - 100}.${String(roll(100)).padStart(2, '0')}` };
    case 'bool': return roll(2) === 1; case 'text': return pick(seen.text); case 'nothing': return null;
    case 'optional': return roll(4) ? make(kind.of, roll, seen, ir, depth) : null;
    case 'list': return { list: Array.from({ length: depth > 1 ? roll(2) : roll(6) }, () => make(kind.of ?? { k: 'whole' }, roll, seen, ir, depth + 1)) };
    case 'map': return { map: Array.from({ length: roll(4) }, () => [make(kind.key ?? { k: 'text' }, roll, seen, ir, depth + 1), make(kind.of ?? { k: 'whole' }, roll, seen, ir, depth + 1)]) };
    case 'record': { const r = ir.records.find((x) => x.name === kind.name); if (!r || depth > 3) throw new Error(`No ${kind.name} can be made to try it with.`); return { record: r.name, fields: Object.fromEntries(r.fields.map((f) => [f.name, make(f.kind, roll, seen, ir, depth + 1)])) }; }
    default: return pick([BigInt(pick(seen.whole)), { number: pick(seen.number) }, pick(seen.text), { list: [1n, 2n] }, { map: [['a', 1n], ['b', 2n]] }]); // an input with no kind can be given anything
  }
}
/** Every function reached from one: it can run only when none of them was left out. */
const reaches = (ir, name, seen = new Set()) => { if (seen.has(name)) return true; seen.add(name); const f = ir.functions.find((x) => x.name === name); if (!f) return false; let ok = true; const go = (x) => { if (!ok || !x || typeof x !== 'object') return; if (x.op === 'call' && !reaches(ir, x.name, seen) || x.op === 'new record' && !ir.records.some((r) => r.name === x.record) || x.op === 'load kept' && !ir.kept.some((k) => k.name === x.name)) ok = false; Object.values(x).forEach(go); }; go(f.steps); return ok; };
const outcome = (run) => { try { const o = run(); return o.stops ? { stops: o.stops.code, says: o.stops.says, said: o.said, inputs: o.inputs } : { gives: say(o.gives), kind: typeof o.gives, said: o.said, inputs: o.inputs }; } catch (e) { if (e instanceof TooLong || e instanceof RangeError) return null; throw e; } }; // (a record that holds itself can't be shown)
const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** In words: what the two did differently. */
const differs = (a, b) => (a.gives !== b.gives || a.stops !== b.stops || a.says !== b.says ? [a.stops ? `stops: ${a.says || a.stops}` : `gives ${a.gives}`, b.stops ? `stops: ${b.says || b.stops}` : `gives ${b.gives}`] : !alike(a.said, b.said) ? [`says ${a.said.join(' | ') || 'nothing'}`, `says ${b.said.join(' | ') || 'nothing'}`] : !alike(a.inputs, b.inputs) ? [`leaves its inputs as ${a.inputs.join(', ')}`, `leaves them as ${b.inputs.join(', ')}`] : [`gives a ${a.kind}`, `gives a ${b.kind}`]);

/** Run two versions of a function on the same inputs. The smallest inputs found that show a difference are kept. */
function compare(ir, f, one, two, { runs, seed }) {
  const roll = dice(seed), seen = literals(ir); let compared = 0, long = 0, worst = null;
  for (let i = 0; i < runs; i++) {
    let given; try { given = f.inputs.map((p) => make(p.kind, roll, seen, ir)); } catch (e) { return { result: 'not compared', why: e.message }; }
    const a = one(given), b = a && two(given); if (!a || !b) { long++; continue; } compared++;
    if (!alike(a, b)) { const shown = f.inputs.map((p, k) => `${p.says} is ${typeof given[k] === 'string' ? JSON.stringify(given[k]) : say(value(given[k], ir))}`).join(', '); if (!worst || shown.length < worst.inputs.length) worst = { inputs: shown, differs: differs(a, b) }; }
    if (!f.inputs.length) break;
  }
  return worst ? { result: 'different', runs: compared, example: worst } : compared ? { result: 'same', runs: compared, ...(long ? { tooLong: long } : {}) } : { result: 'not compared', why: 'Every run took too many steps.' };
}

/**
 * The compiler's own rewriting, function by function: [{ name, line, result: 'same' | 'different' | 'not compared', runs, why,
 * example }]. `change` edits the rewritten IR first: a test uses it to check that a wrong rewrite is found.
 */
export function checkRewriting(r, { runs = 200, seed = 1, change = null } = {}) {
  const before = toIr(r, { as: 'written' }), after = toIr(r, { as: 'built' }); if (change) change(after);
  return r.program.body.filter((b) => b.k === 'func' && !b.nested).map((b) => {
    const at = { name: b.text ?? b.name, line: b.line }, f = before.functions.find((x) => x.name === b.py), gone = [...before.left, ...after.left].find((l) => l.name === at.name);
    if (!f || gone) return { ...at, result: 'not compared', why: gone?.why ?? 'It could not be read.' };
    if (!reaches(before, f.name) || !reaches(after, f.name)) return { ...at, result: 'not compared', why: 'It uses something that has no IR.' };
    const go = (ir) => (given) => outcome(() => runIr(ir, f.name, given.map((v) => value(v, ir))));
    return { ...at, changed: !alike(before.functions.find((x) => x.name === f.name)?.steps, after.functions.find((x) => x.name === f.name)?.steps), ...compare(before, f, go(before), go(after), { runs, seed }) };
  });
}

const toEngine = (v, ir, classes) => (v === null || typeof v !== 'object' ? v : v.number != null ? V.Dec.parse(v.number) : v.money != null ? V.Money.of(v.money) : v.list ? v.list.map((x) => toEngine(x, ir, classes)) : v.map ? (() => { const d = new V.PyDict(); for (const [k, x] of v.map) d.set(toEngine(k, ir, classes), toEngine(x, ir, classes)); return d; })() : (() => { const rec = new V.RecordVal(classes.get(v.record)); for (const [k, x] of Object.entries(v.fields)) rec.f.set(k, toEngine(x, ir, classes)); return rec; })());
/** The Thunder engine against the reference, the same way. Two separate readings of the language. */
export function checkEngine(r, { runs = 200, seed = 1 } = {}) {
  const ir = toIr(r, { as: 'built' }), eng = engineForCalls({ results: [{ ...r, module: 'main', kind: 'src' }], steps: 100000 }); if (eng.failed) return [];
  eng.eng.deeper = true; // (JavaScript's own stack running out is then told apart from Thunder's limit on calls)
  const mod = eng.mods[0], mine = new Map(r.info.funcs.map((f) => [f.py, f]));
  return ir.functions.filter((f) => !mine.get(f.name).made).map((f) => {
    if (!reaches(ir, f.name)) return { name: f.says, line: f.at, result: 'not compared', why: 'It uses something that has no IR.' };
    const engine = (given) => {
      const args = given.map((v) => toEngine(v, ir, mod.globals)), done = (o) => ({ ...o, said: eng.eng.out.map((x) => x.replace(/\n$/, '')), inputs: args.map(V.show) });
      try { try { const v = eng.call(mod, mine.get(f.name), args); return done({ gives: V.show(v), kind: typeof v === 'bigint' || v === null || typeof v !== 'object' ? typeof v : 'object' }); }
      catch (e) { if (['OutOfSteps', 'NeedsDeeperStack'].includes(e?.constructor?.name)) return null; const err = V.asPyErr(e), code = V.codeOf(err); return done({ stops: code, says: err.thunder ? err.message : '' }); }
      } catch (e) { if (e instanceof RangeError) return null; throw e; }
    };
    const words = (o) => (o && o.stops ? { ...o, says: '' } : o); // (words for mixed kinds name Python's kinds in the engine; the code must match)
    return { name: f.says, line: f.at, ...compare(ir, f, (g) => words(outcome(() => runIr(ir, f.name, g.map((v) => value(v, ir))))), (g) => words(engine(g)), { runs, seed }) };
  });
}

/** thunder ir <file> [--as written|built] [--check] [--json] [--runs N] [--seed N] */
export async function irCommand(args, { out = console.log, err = console.error } = {}) {
  const { readFileSync } = await import('node:fs'), { compileCore } = await import('./core/index.mjs');
  const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; }, takes = new Set(['--as', '--runs', '--seed']), file = args.find((a, i) => !a.startsWith('--') && !takes.has(args[i - 1]));
  const bad = args.find((a) => a.startsWith('--') && !['--as', '--runs', '--seed', '--check', '--json'].includes(a)), as = opt('--as') ?? 'built', runs = Number(opt('--runs') ?? 200), seed = Number(opt('--seed') ?? 1);
  if (bad || !file || !['written', 'built'].includes(as) || !Number.isInteger(runs) || runs < 1 || runs > 1e6 || !Number.isInteger(seed)) { err(`${bad ? `thunder ir: I don't know ${bad}.\n` : ''}Use: thunder ir <file.thunder> [--as written|built] [--check] [--runs 200] [--seed 1] [--json]`); return 2; }
  let text; try { text = readFileSync(file, 'utf8'); } catch { err(`thunder ir: there is no file ${file}.`); return 2; }
  const r = compileCore(text, { file }); if (!r.ok) { for (const d of r.diagnostics) err(`${file}, line ${d.line}: ${d.message}  [${d.code}]`); return 2; }
  const { printIr } = await import('./core/ir.mjs');
  if (!args.includes('--check')) { const ir = toIr(r, { as }); out(args.includes('--json') ? JSON.stringify(ir, null, 2) : printIr(ir).trimEnd()); return 0; }
  const rewriting = checkRewriting(r, { runs, seed }), engine = checkEngine(r, { runs, seed }), all = [...rewriting, ...engine], wrong = all.some((x) => x.result === 'different');
  if (args.includes('--json')) { out(JSON.stringify({ schema: 'thunder-ir-check-v1', ir: IR_SCHEMA, file, runs, seed, evidence: 'tested', rewriting, engine }, null, 2)); return wrong ? 1 : all.some((x) => x.result !== 'same') ? 3 : 0; }
  const show = (title, rows, a, b) => { out(title); for (const x of rows) { out(x.result === 'same' ? `  ✓ ${x.name}: the same on ${x.runs} input${x.runs === 1 ? '' : 's'}${x.tooLong ? ` (${x.tooLong} more ran too long to compare)` : ''}.` : x.result === 'different' ? `  ✗ ${x.name}: different when ${x.example.inputs || 'it runs'}.\n      ${a} ${x.example.differs[0]}\n      ${b} ${x.example.differs[1]}` : `  · ${x.name}: not compared. ${x.why}`); } };
  show('As written, and as the compiler rewrites it', rewriting, 'As written, it', 'Rewritten, it'); show('The reference evaluator, and the Thunder engine', engine, 'The reference', 'The engine');
  out(wrong ? '\nA difference is a fault in Thunder, not in your program. Please report it.' : '\nTested: the same on these inputs. This is not a proof for every input.');
  return wrong ? 1 : all.some((x) => x.result !== 'same') ? 3 : 0;
}
