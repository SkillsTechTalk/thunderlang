// Moving through a recording the way a debugger moves through a program: forward and back, over and into calls, to a line.
//
//   steps:   Set total ─ Set fee ─┬─ When total … ─ Give $0 ─┬─ say
//   depth:       1          1     └─     2            2      ┘    1
//                           └── over ───────────────────────────▶ │     into ▶ the next step, whatever it is
//
// The program already ran, once. Every move here only looks at what it did, so going back repeats nothing: no payment,
// request, or file is touched again. Browser-safe; the terminal (debug-cli.mjs) and the editor (debug-adapter.mjs) use it.

/** A step is (in the recording) { n, file, line, depth, fn, call, sets?, changes?, gives?, said?, failed? }. */
export class DebugSession {
  /** @param {{ steps: object[], files?: Record<string, string> }} trace */
  constructor(trace) {
    this.trace = trace; this.steps = trace.steps; this.at = 0; this.stops = [];
    // The step that each call was made from: the last step of a shallower call before it.
    this.parent = []; const open = [];
    for (const [i, s] of this.steps.entries()) { while (open.length && this.steps[open.at(-1)].depth >= s.depth) open.pop(); this.parent.push(open.at(-1) ?? null); open.push(i); }
  }
  get ended() { return this.at >= this.steps.length; }
  get step() { return this.steps[this.at] ?? null; }

  // ── moving ── Each gives why it stopped: 'step', 'stop' (a line you chose), 'end', or 'start'.
  to(i, why = 'step') { if (i < 0) { this.at = 0; return 'start'; } this.at = Math.min(i, this.steps.length); return this.ended ? 'end' : why; }
  into() { return this.to(this.at + 1); }
  /** The next step that is not deeper. A line you chose inside the call still stops it, as in any debugger. */
  over() { return this.forward((s, d) => s.depth <= d); }
  out() { return this.forward((s, d) => s.depth < d); }
  on() { return this.forward(() => false); }
  back() { return this.backward((s, d) => s.depth <= d); }
  backInto() { return this.to(this.at - 1); }
  backOut() { return this.backward((s, d) => s.depth < d); }
  backOn() { return this.backward(() => false); }
  forward(here) {
    if (this.ended) return 'end';
    const d = this.step.depth;
    for (let i = this.at + 1; i < this.steps.length; i++) { if (this.stopsAt(i)) return this.to(i, 'stop'); if (here(this.steps[i], d)) return this.to(i); }
    return this.to(this.steps.length);
  }
  backward(here) {
    if (!this.at) return 'start';
    const d = this.ended ? Infinity : this.step.depth; if (this.ended && here({ depth: 1 }, d)) return this.to(this.steps.length - 1);
    for (let i = this.at - 1; i >= 0; i--) { if (this.stopsAt(i)) return this.to(i, 'stop'); if (here(this.steps[i], d)) return this.to(i); }
    this.at = 0; return 'start';
  }

  // ── lines to stop at ──
  /** Stop whenever `line` is about to run. `when`: only if a name holds a value then, as { name, is }. */
  stopAt(line, { file = null, when = null } = {}) { this.stops = this.stops.filter((b) => !(b.line === line && b.file === file)); this.stops.push({ line, file, when }); return this.ran(line, file); }
  clear(line = null, file = null) { const had = this.stops.length; this.stops = line == null ? [] : this.stops.filter((b) => !(b.line === line && (file == null || b.file === file))); return had - this.stops.length; }
  /** How many times a line ran in this recording. */
  ran(line, file = null) { return this.steps.filter((s) => s.line === line && (file == null || s.file === file)).length; }
  stopsAt(i) { const s = this.steps[i]; return this.stops.some((b) => b.line === s.line && (b.file == null || b.file === s.file) && (!b.when || same(this.values(i)[b.when.name.toLowerCase()], b.when.is))); }

  // ── what is there at this moment ──
  /** Every name of the call that step `i` is in, and what it holds just before that line runs. At the end: after the last. */
  values(i = this.at) {
    const last = i >= this.steps.length, s = this.steps[last ? this.lastOfMain() : i], out = {}; if (!s) return out;
    for (let k = 0; k <= Math.min(i, this.steps.length - 1); k++) if (this.steps[k].call === s.call) Object.assign(out, this.steps[k].sets);
    if (last) for (const c of s.changes ?? []) out[c.name] = c.after;
    return out;
  }
  lastOfMain() { const d = Math.min(...this.steps.map((s) => s.depth)); for (let i = this.steps.length - 1; i >= 0; i--) if (this.steps[i].depth === d) return i; return -1; }
  /** The calls that are open, the innermost first: [{ at: step index, fn, file, line }]. */
  stack(i = this.at) { const out = []; for (let k = i >= this.steps.length ? this.lastOfMain() : i; k != null && k >= 0; k = this.parent[k]) { const s = this.steps[k]; out.push({ at: k, fn: s.fn, file: s.file, line: s.line }); } return out; }
  /** What the line at `i` did, once it ran. */
  did(i = this.at) { const s = this.steps[i]; return s ? { changes: s.changes ?? [], gives: s.gives ?? null, said: s.said ?? '', failed: !!s.failed } : null; }
  /** The run in order, a row for each stretch in one call: [{ fn, depth, from, steps: [{ i, line }] }]. */
  timeline() { const rows = []; for (const [i, s] of this.steps.entries()) { const r = rows.at(-1); if (r && r.call === s.call) r.steps.push({ i, line: s.line }); else rows.push({ call: s.call, fn: s.fn, depth: s.depth, steps: [{ i, line: s.line }] }); } return rows; }
}

/** "10" is $10.00, 10 and 10.0; "Ann" is Ann. Values in a recording are text, as the program would print them. */
export function same(held, said) {
  if (held === undefined) return false;
  const plain = (t) => { const x = String(t).trim().replace(/^"(.*)"$/s, '$1'), n = /^-?\$?[\d,]+(?:\.\d+)?$/.test(x) ? x.replace(/[$,]/g, '') : null; return n == null ? x : n.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); };
  return plain(held) === plain(said);
}
