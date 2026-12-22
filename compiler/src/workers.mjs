// Several workers, one queue: try every order in which things can happen, within limits. (thunder workers; docs/workers.md)
//
//        queue ──▶ worker 1: step ▸ step ▸ done      a message can arrive twice, or late
//              ──▶ worker 2: step ▸ step ▸ done      a worker can crash between any two steps
//
// A file (….workers.json) names ordinary Thunder functions: where the shared state starts, the messages, the steps one
// message needs, and what must always be true. One step is one transaction: it happens whole, or not at all. Nothing can come
// between its lines, and anything can come between two steps. Every order is followed, shortest first, so the first broken one
// is a shortest one. What it finds is about this model and these limits: no real queue, clock, or database is used.
import * as V from './core/engine-values.mjs';
import { engineForCalls } from './core/engine-core.mjs';

export const WORKERS_SCHEMA = 'thunder-workers-v1', SCHEDULE_SCHEMA = 'thunder-schedule-v1';
export const LIMITS = { workers: 2, repeats: 1, crashes: 1, tries: 2, states: 100000 };
const KEYS = new Set(['schema', 'program', 'start', 'messages', 'steps', 'always', 'change', 'finished', 'needs', 'limits', 'says']);
export class WorkersProblem extends Error {}
const no = (m) => { throw new WorkersProblem(m); };

/** A whole copy of a value: a step works on it, so a step that stops has changed nothing. */
function copy(v, seen = new Map()) {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  let out = v;
  if (Array.isArray(v)) { out = []; seen.set(v, out); for (const x of v) out.push(copy(x, seen)); }
  else if (v instanceof V.RecordVal) { out = new V.RecordVal(v.cls); seen.set(v, out); for (const [k, x] of v.f) out.f.set(k, copy(x, seen)); }
  else if (v instanceof V.PyDict) { out = new v.constructor(); seen.set(v, out); for (const [id, [k, x]] of v.m) out.m.set(id, [k, copy(x, seen)]); }
  return out;
}
/** The value as text in which two different values are never the same. */
function print(v) {
  if (Array.isArray(v)) return `[${v.map(print).join(',')}]`;
  if (v instanceof V.RecordVal) return `${v.cls.py}(${[...v.f.values()].map(print).join(',')})`;
  if (v instanceof V.PyDict) return `{${[...v.m.values()].map(([k, x]) => `${print(k)}:${print(x)}`).join(',')}}`;
  return typeof v === 'string' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : V.show(v);
}

/** Read and check the file's JSON. Throws WorkersProblem with what to fix. */
export function readWorkers(text) {
  let j; try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { no(`This is not JSON: ${e.message}`); }
  if (j?.schema !== WORKERS_SCHEMA) no(`"schema" must be "${WORKERS_SCHEMA}".`);
  const odd = Object.keys(j).find((k) => !KEYS.has(k)); if (odd) no(`I don't know "${odd}". This file can have: ${[...KEYS].join(', ')}.`);
  for (const k of ['program', 'start', 'messages']) if (typeof j[k] !== 'string' || !j[k]) no(`"${k}" is missing: ${k === 'program' ? 'the .thunder file' : k === 'start' ? 'the function that gives the state things start in' : 'the function that gives the list of messages'}.`);
  const names = (k, need) => { const v = j[k] ?? []; if (!Array.isArray(v) || v.some((x) => typeof x !== 'string') || (need && !v.length)) no(`"${k}" must be a list of function names${need ? ', with at least one' : ''}.`); return v; };
  const limits = { ...LIMITS, ...(j.limits ?? {}) }; for (const [k, v] of Object.entries(limits)) if (!(k in LIMITS) || !Number.isInteger(v) || v < (k === 'workers' || k === 'tries' || k === 'states' ? 1 : 0) || (k !== 'states' && v > 6) || v > 5e6) no(`The limit "${k}" ${k in LIMITS ? `can't be ${v}` : `is not one of: ${Object.keys(LIMITS).join(', ')}`}.`);
  const out = { schema: j.schema, program: j.program, start: j.start, messages: j.messages, steps: names('steps', true), always: names('always'), change: names('change'), finished: names('finished'), needs: j.needs ?? {}, limits };
  if (!out.always.length && !out.change.length && !out.finished.length) no('Nothing to check: name a function under "always", "change", or "finished".');
  for (const k of Object.keys(out.needs)) if (!out.steps.includes(k)) no(`"needs" names "${k}", which is not one of the steps.`);
  return out;
}

/** The functions the file names, ready to call on the Thunder engine. */
function ready(spec, r) {
  if (!r.ok) no(`${spec.program} has a problem on line ${r.diagnostics[0]?.line}: ${r.diagnostics[0]?.message}`);
  const eng = engineForCalls({ results: [{ ...r, module: 'main', kind: 'src' }] }); if (eng.failed) no(eng.failed);
  const mod = eng.mods[0], find = (name, sizes, what) => {
    const f = r.info.funcs.find((x) => !x.made && (x.text ?? x.name).toLowerCase() === name.toLowerCase()); if (!f) no(`${spec.program} has no function "${name}". It has: ${r.info.funcs.filter((x) => !x.made).map((x) => x.text ?? x.name).join(', ')}.`);
    if (!sizes.includes(f.params.length)) no(`"${name}" receives ${f.params.length} value${f.params.length === 1 ? '' : 's'}. ${what}`);
    return { name: f.text ?? f.name, n: f.params.length, f };
  };
  const call = (fn, ...args) => { try { return { v: eng.call(mod, fn.f, args.slice(0, fn.n)) }; } catch (e) { if (e?.constructor?.name === 'OutOfSteps') return { stopped: 'It took too many steps.' }; const err = V.asPyErr(e); return { stopped: V.explain(err), code: V.codeOf(err) }; } };
  return {
    call, start: find(spec.start, [0], 'It must receive none, and give the state things start in.'), messages: find(spec.messages, [0], 'It must receive none, and give a list of messages.'),
    steps: spec.steps.map((s) => find(s, [1, 2, 3], 'A step receives the state, then the message, then its notes (a map of its own that a crash loses).')),
    always: spec.always.map((s) => find(s, [1, 2], 'It receives the state now, and, if it wants, the state at the start.')),
    change: spec.change.map((s) => find(s, [2], 'It receives the state before a step and the state after it.')),
    finished: spec.finished.map((s) => find(s, [1, 2], 'It receives the state at the end, and, if it wants, the state at the start.')),
  };
}

/**
 * Follow every order of events from the start, shortest first.
 * `down`: what is never available. `only`: turn off kinds of trouble, to find which one a failure needs.
 */
function explore(spec, go, { down = null, limits = spec.limits } = {}) {
  const first = go.call(go.start), list = go.call(go.messages);
  if (first.stopped) no(`"${go.start.name}" stopped: ${first.stopped}`); if (list.stopped) no(`"${go.messages.name}" stopped: ${list.stopped}`); if (!Array.isArray(list.v) || !list.v.length) no(`"${go.messages.name}" must give a list with at least one message.`);
  const messages = list.v, kept = print(first.v), names = messages.map((m, i) => (m instanceof V.RecordVal ? [...m.f.values()].find((x) => typeof x === 'string') : typeof m === 'string' ? m : null) ?? `message ${i + 1}`);
  const ask = (f, ...a) => { const o = go.call(f, ...a.map((x) => copy(x))); return o.stopped ? `"${f.name}" stopped: ${o.stopped}` : typeof o.v !== 'boolean' ? no(`"${f.name}" must give yes or no, but it gave ${V.show(o.v)}.`) : o.v ? null : `"${f.name}" is no`; };
  const broken = (s, before) => { for (const f of go.always) { const w = ask(f, s, first.v); if (w) return { rule: f.name, why: w }; } if (before) for (const f of go.change) { const w = ask(f, before, s); if (w) return { rule: f.name, why: w }; } return null; };
  // A node: the state, each message (waiting, done, or set aside; tries used), each worker (its message, step, and notes), and what trouble is left.
  const start = { s: first.v, m: messages.map(() => ({ at: 'waiting', tries: 0 })), w: Array.from({ length: limits.workers }, () => null), crashes: limits.crashes, repeats: limits.repeats, from: null, event: null, depth: 0 };
  const idOf = (n) => `${print(n.s)}|${n.m.map((x) => `${x.at[0]}${x.tries}`).join('')}|${n.w.map((x) => (x ? `${x.m}.${x.i}.${print(x.notes)}` : '-')).sort().join(';')}|${n.crashes}|${n.repeats}`;
  const nodes = new Map([[idOf(start), start]]), queue = [start], seen = { ends: 0, stuck: null, aside: null, deepest: 0 }; let full = false;
  const trace = (n) => { const out = []; for (let x = n; x.event; x = x.from) out.unshift({ ...x.event, state: V.show(x.s) }); return out; };
  const bad = (n, b, kind) => ({ kind, ...b, trace: trace(n), state: V.show(n.s) });
  const result = (failure) => ({ failure, states: nodes.size, deepest: seen.deepest, complete: !full && !failure, ends: seen.ends, stuck: seen.stuck, aside: seen.aside, messages: names });
  const b0 = broken(first.v, null); if (b0) return result(bad(start, b0, 'always'));
  for (let at = 0; at < queue.length; at++) {
    const n = queue[at], nexts = [];
    const next = (change, event) => { const x = { ...n, m: n.m.slice(), w: n.w.slice(), from: n, event, depth: n.depth + 1 }; change(x); nexts.push(x); };
    const held = (x, m, not = -1) => x.w.some((w, k) => k !== not && w?.m === m);
    const back = (x, m, k) => { if (x.m[m].at === 'held' && !held(x, m, k)) x.m[m] = { ...x.m[m], at: 'waiting' }; };
    let waits = 0;
    n.w.forEach((w, k) => {
      const who = `worker ${k + 1}`;
      if (!w) { n.m.forEach((m, i) => { if (m.at === 'waiting') next((x) => { x.w[k] = { m: i, i: 0, notes: new V.PyDict() }; x.m[i] = { ...m, at: 'held' }; }, { do: 'take', worker: k + 1, message: i, says: `${who} takes "${names[i]}"` }); }); return; }
      if (w.i === go.steps.length) next((x) => { x.w[k] = null; x.m[w.m] = { ...x.m[w.m], at: 'done' }; }, { do: 'done', worker: k + 1, message: w.m, says: `${who} tells the queue that "${names[w.m]}" is done` });
      else {
        const f = go.steps[w.i], s = copy(n.s), notes = copy(w.notes), out = down && spec.needs[f.name] === down ? { stopped: `${down} is not available` } : go.call(f, s, copy(messages[w.m]), notes), step = { do: 'step', worker: k + 1, message: w.m, step: f.name };
        if (out.stopped) next((x) => { x.w[k] = null; const tries = x.m[w.m].tries + 1; if (x.m[w.m].at !== 'done') x.m[w.m] = { at: tries >= limits.tries ? 'aside' : held(x, w.m) ? 'held' : 'waiting', tries }; }, { ...step, stopped: out.stopped, says: `${who}: ${f.name} stops: ${out.stopped}. Nothing is changed${n.m[w.m].at === 'done' ? '' : n.m[w.m].tries + 1 >= limits.tries ? ', and the message is set aside' : ', and the message goes back'}` });
        else if (out.v === 'wait') waits++;
        else if (out.v !== null && out.v !== 'done') no(`The step "${f.name}" gave ${V.show(out.v)}. A step gives nothing (go on), "done" (the message is handled), or "wait" (try this step again later).`);
        else next((x) => { x.s = s; x.w[k] = { ...w, i: out.v === 'done' ? go.steps.length : w.i + 1, notes }; }, { ...step, gave: out.v, says: `${who}: ${f.name}${out.v === 'done' ? ' (done)' : ''}` });
      }
      if (n.crashes) next((x) => { x.crashes--; x.w[k] = null; back(x, w.m, k); }, { do: 'crash', worker: k + 1, message: w.m, says: `${who} crashes${w.i === go.steps.length ? ' before it tells the queue' : ''}, and starts again without its notes` });
      if (n.repeats && n.m[w.m].at === 'held') next((x) => { x.repeats--; x.m[w.m] = { ...x.m[w.m], at: 'waiting' }; }, { do: 'again', message: w.m, says: `the queue waited too long, and sends "${names[w.m]}" again` });
    });
    const working = n.w.some(Boolean), over = !working && n.m.every((m) => m.at === 'done' || m.at === 'aside');
    if (over) {
      seen.ends++; if (n.m.some((m) => m.at === 'aside')) seen.aside ??= { trace: trace(n) };
      else for (const f of go.finished) { const w = ask(f, n.s, first.v); if (w) return result(bad(n, { rule: f.name, why: w }, 'finished')); }
    } else if (!nexts.some((x) => x.event.do !== 'crash' && x.event.do !== 'again') && waits) { seen.stuck ??= { waiting: n.w.flatMap((w, k) => (w ? [`worker ${k + 1} at "${go.steps[w.i]?.name}"`] : [])), trace: trace(n) }; }
    for (const x of nexts) {
      const id = idOf(x); if (nodes.has(id)) continue;
      if (nodes.size >= limits.states) { full = true; continue; }
      nodes.set(id, x); queue.push(x); seen.deepest = Math.max(seen.deepest, x.depth);
      if (x.event.do === 'step' && !x.event.stopped) { const b = broken(x.s, n.s); if (b) return result(bad(x, b, go.change.some((f) => f.name === b.rule) ? 'change' : 'always')); }
    }
  }
  return result(null);
}

const TROUBLE = { workers: 'a second worker', repeats: 'a message sent twice', crashes: 'a crash' };
/** Which trouble a failure needs: the smallest set of kinds that still shows one. */
function needs(spec, go) {
  const kinds = Object.keys(TROUBLE).filter((k) => (k === 'workers' ? spec.limits.workers > 1 : spec.limits[k] > 0)), sets = [[], ...kinds.map((k) => [k]), ...kinds.flatMap((a, i) => kinds.slice(i + 1).map((b) => [a, b]))];
  const found = []; for (const on of sets) { if (found.some((f) => f.every((k) => on.includes(k)))) continue; const limits = { ...spec.limits }; for (const k of kinds) if (!on.includes(k)) limits[k] = k === 'workers' ? 1 : 0; if (explore(spec, go, { limits }).failure) found.push(on); }
  return found;
}

/**
 * Check one file. Gives { schema, program, limits, safe: { level, failure, states, deepest, complete, needs }, stuck,
 * finishes: [{ when, always, why }] }. `level` is 'violated', 'partially checked' (every order within the limits), or
 * 'unverified' (the limit on states was reached first).
 */
export function checkWorkers(spec, r) {
  const go = ready(spec, r), finishes = [], down = new Map([...new Set(Object.values(spec.needs))].map((d) => [d, null]));
  let main = explore(spec, go), without = null;
  // (The rules must hold too when something the steps need is never there.)
  if (!main.failure) for (const d of down.keys()) { const x = explore(spec, go, { down: d }); down.set(d, x); if (x.failure) { main = x; without = d; break; } }
  if (!main.failure) {
    const how = (x, when) => finishes.push({ when, always: x.complete && !x.aside && !x.stuck && x.ends > 0, why: !x.complete ? 'not every order was followed' : x.stuck ? 'the workers can end up waiting for each other' : x.aside ? 'a message can be set aside after its tries are used up' : null, trace: (x.stuck ?? x.aside)?.trace ?? null });
    how(main, null); for (const [d, x] of down) how(x, `${d} is never available`);
  }
  const { failure } = main;
  return { schema: 'thunder-workers-result-v1', program: spec.program, steps: spec.steps, messages: main.messages, limits: spec.limits, safe: { level: failure ? 'violated' : main.complete ? 'partially checked' : 'unverified', rules: [...spec.always, ...spec.change, ...spec.finished], states: main.states, deepest: main.deepest, complete: main.complete, failure, ...(without ? { without } : failure ? { needs: needs(spec, go).map((s) => s.map((k) => TROUBLE[k])) } : {}) }, stuck: main.stuck, finishes };
}

/** Do the same events again, one by one, and say whether each state, and the failure, is the same. */
export function replayWorkers(spec, r, schedule) {
  if (schedule?.schema !== SCHEDULE_SCHEMA) no(`This is not a saved order: "schema" must be "${SCHEDULE_SCHEMA}".`);
  const go = ready(spec, r); let s = go.call(go.start).v; const start = copy(s), messages = go.call(go.messages).v, w = new Map(), steps = [];
  for (const e of schedule.events) {
    const was = s; let skipped = false;
    if (e.do === 'take') w.set(e.worker, { notes: new V.PyDict(), over: false }); else if (e.do === 'crash') w.delete(e.worker);
    else if (e.do === 'step') { const f = go.steps.find((x) => x.name === e.step); if (!f) no(`"${e.step}" is not a step any more.`); const me = w.get(e.worker) ?? { notes: new V.PyDict(), over: false }; w.set(e.worker, me); if (me.over) skipped = true; else { const t = copy(s), o = go.call(f, t, copy(messages[e.message]), me.notes); if (o.stopped || o.v === 'done') me.over = true; if (!o.stopped) s = t; } } // (after a fix, a step may say it is done: the later ones don't happen)
    steps.push({ ...e, ...(skipped ? { skipped } : {}), now: V.show(s), same: V.show(s) === e.state, broken: [...go.always.filter((f) => go.call(f, copy(s), copy(start)).v !== true), ...go.change.filter((f) => go.call(f, copy(was), copy(s)).v !== true)].map((f) => f.name) });
  }
  const end = [...steps.flatMap((x) => x.broken), ...(schedule.kind === 'finished' ? go.finished.filter((f) => go.call(f, copy(s), copy(start)).v !== true).map((f) => f.name) : [])];
  return { same: steps.every((x) => x.same) && end.includes(schedule.rule), fixed: !end.length, steps, broken: [...new Set(end)] };
}
/** A failure as a file that can be kept and replayed. */
export const scheduleOf = (spec, failure) => ({ schema: SCHEDULE_SCHEMA, program: spec.program, kind: failure.kind, rule: failure.rule, why: failure.why, events: failure.trace });
/** A failure as a Thunder test: the same steps in the same order, for every language Thunder writes. */
export function testOf(spec, r, failure) {
  const fn = (n) => r.info.funcs.find((f) => (f.text ?? f.name).toLowerCase() === n.toLowerCase()), say = (f, ...a) => { const g = fn(f), x = a.slice(0, g.params.length); return `${f}${x.length ? ` with ${x.length > 2 ? `${x.slice(0, -1).join(', ')}, and ${x.at(-1)}` : x.join(' and ')}` : ''}`; };
  const out = [`Test "${failure.rule}, when ${failure.trace.some((e) => e.do === 'crash') ? 'a worker crashes' : failure.trace.some((e) => e.do === 'again') ? 'a message is sent twice' : 'two workers run'}":`, `  Set state to ${spec.start}`, `  Set messages to ${spec.messages}`], notes = new Map();
  if (spec.change.includes(failure.rule) || (fn(failure.rule)?.params.length ?? 1) > 1) out.push(`  Set beginning to ${spec.start}`);
  for (const e of failure.trace) {
    out.push(`  # ${e.says}`);
    if (e.do !== 'step' || e.stopped) continue;
    const three = fn(e.step).params.length > 2; if (three && !notes.has(e.worker)) { notes.set(e.worker, `notes${e.worker}`); }
    out.push(`  ${say(e.step, 'state', `messages at ${e.message + 1}`, `notes${e.worker}`)}`);
  }
  if (spec.change.includes(failure.rule) || notes.size) return null; // (a rule about one step, or notes: the saved order replays it)
  out.push(`  Expect ${say(failure.rule, 'state', 'beginning')} to be yes`); return `${out.join('\n')}\n`;
}

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export function renderWorkers(x) {
  const out = [], { safe, limits } = x, rules = safe.rules.map((r) => `"${r}"`).join(', '), tell = (t) => t.forEach((e, i) => out.push(`  ${String(i + 1).padStart(2)}. ${e.says}${e.do === 'step' && !e.stopped ? `\n      ${e.state}` : ''}`));
  const bounds = `${many(limits.workers, 'worker')}, ${many(x.messages.length, 'message')}, ${many(limits.crashes, 'crash', 'crashes')}, ${limits.repeats ? `${many(limits.repeats, 'extra delivery', 'extra deliveries')}` : 'no extra delivery'}`;
  if (safe.failure) {
    const f = safe.failure; out.push(`✗ Violated: ${f.why}${f.kind === 'finished' ? ' when all the work is done' : ''}.`, '', `A shortest way there (${many(f.trace.length, 'event')}):`); tell(f.trace); out.push('');
    out.push(safe.without ? `It happens when ${safe.without} is never available.` : safe.needs.some((s) => !s.length) ? 'It happens with one worker and no trouble at all: the steps themselves are wrong.' : `It takes ${safe.needs.map((s) => s.join(' and ')).join(', or ')}. ${safe.needs.some((s) => s.includes('a second worker')) ? 'Two workers racing for the same data can do this.' : ''}`.trim());
    if (x.steps.length > 1) out.push('Anything can come between two steps. Work that must stay together belongs in one step.');
    return `${out.join('\n')}\n`;
  }
  out.push(safe.complete ? `✓ Partially checked: ${rules} held in every order of events, within these limits.` : `· Unverified: ${rules} held in the ${safe.states.toLocaleString('en-US')} states that were looked at. There are more.`);
  out.push(`  Limits: ${bounds}. ${safe.states.toLocaleString('en-US')} states, up to ${safe.deepest} events long${safe.complete ? ', and none left out' : ''}.`, '  More workers, messages, or crashes were not looked at.');
  if (x.stuck) { out.push('', `✗ The workers can get stuck: ${x.stuck.waiting.join(', ')}.`); tell(x.stuck.trace); }
  out.push('', 'Does the work get finished? This needs more than being right: it also needs the world to help.');
  for (const f of x.finishes) out.push(`  ${f.always ? '✓ Yes' : '✗ Not always'}${f.when ? `, when ${f.when}` : ''}${f.why ? `: ${f.why}` : f.when ? '' : ', as long as each worker that can go on does, and crashes and extra deliveries stop'}.`);
  return `${out.join('\n')}\n`;
}

/** thunder workers <file.workers.json> [--json] [--save <order.json>] [--test] [--replay <order.json>] */
export async function workersCommand(args, { out = console.log, err = console.error } = {}) {
  const { readFileSync, writeFileSync } = await import('node:fs'), { dirname, join } = await import('node:path'), { compileCore } = await import('./core/index.mjs');
  const takes = new Set(['--save', '--replay']), opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1] ?? ''; }, file = args.find((a, i) => !a.startsWith('--') && !takes.has(args[i - 1])), odd = args.find((a) => a.startsWith('--') && !['--json', '--save', '--test', '--replay'].includes(a));
  if (odd || !file || opt('--save') === '' || opt('--replay') === '') { err(`${odd ? `thunder workers: I don't know ${odd}.\n` : ''}Use: thunder workers <file.workers.json> [--json] [--test] [--save <order.json>] [--replay <order.json>]`); return 2; }
  const read = (f) => { try { return readFileSync(f, 'utf8'); } catch { return no(`there is no file ${f}.`); } };
  try {
    const spec = readWorkers(read(file)), r = compileCore(read(join(dirname(file), spec.program)), { file: spec.program });
    if (opt('--replay')) {
      let saved; try { saved = JSON.parse(read(opt('--replay'))); } catch (e) { if (e instanceof WorkersProblem) throw e; no(`${opt('--replay')} is not JSON.`); }
      const p = replayWorkers(spec, r, saved);
      if (args.includes('--json')) out(JSON.stringify(p, null, 2)); else { for (const [i, e] of p.steps.entries()) out(`  ${String(i + 1).padStart(2)}. ${e.says}${e.skipped ? ': not needed now, the message was already done' : e.do === 'step' && !e.stopped ? `\n      ${e.now}${e.same ? '' : `   (it was ${e.state})`}` : ''}`); out(p.fixed ? '\n✓ This order no longer breaks a rule. Run thunder workers again: another order might.' : `\n✗ Violated: ${p.broken.map((b) => `"${b}" is no`).join(', ')}${p.same ? ', the same as when it was saved' : ''}.`); }
      return p.fixed ? 0 : 1;
    }
    const x = checkWorkers(spec, r), { failure } = x.safe;
    if (failure && opt('--save')) writeFileSync(opt('--save'), `${JSON.stringify(scheduleOf(spec, failure), null, 2)}\n`);
    if (args.includes('--test')) { const t = failure && testOf(spec, r, failure); if (t) out(t.trimEnd()); else err(failure ? 'thunder workers: this one can\'t be written as a Thunder test; keep it with --save.' : 'thunder workers: nothing broke, so there is no test to write.'); }
    else out(args.includes('--json') ? JSON.stringify(x, null, 2) : renderWorkers(x).trimEnd());
    return failure || x.stuck ? 1 : x.safe.complete ? 0 : 3;
  } catch (e) { if (!(e instanceof WorkersProblem)) throw e; err(`thunder workers: ${e.message}`); return 2; }
}
