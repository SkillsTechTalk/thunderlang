// thunder debug: run a program once, then move through what it did, forward and back.
//   thunder debug <file.thunder | recording.json> [--with "<call>"] [--target python|typescript] [--stop <line>] [--json] [--save <file>]
//   thunder debug --adapter     for an editor (the Debug Adapter Protocol, on standard input and output)
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DebugSession } from './core/debug-session.mjs';
import { DEBUG_TARGETS, recordProgram } from './debug-record.mjs';
import { paint, paintThunderLine, useColor } from './term.mjs';

const USAGE = `usage: thunder debug <file.thunder or recording.json> [--with "refund with $50 and 3"] [--target python|typescript] [--stop 9] [--save <file>] [--json]
Runs the program once, then lets you move through what it did. --with runs one rule, with your inputs, and nothing else.`;
const KEYS = `  Enter  the next line (over any call)      b   back one line
  in     into the call on this line         out to the end of this call
  go     on to a line you chose             bg  back to a line you chose
  stop 9 stop when line 9 is about to run   clear 9   don't stop there any more
         stop 9 when kind is x
  v      every value here                   w   which calls are open
  t      the whole run, on one screen       j 7 jump to step 7
  q      quit`;
const name = (fn) => (fn ? fn.replace(/_/g, ' ') : 'the program');
const times = (n) => `${n} time${n === 1 ? '' : 's'}`;

/** Where the program is: the lines around it, what its names hold, and what the line before it did. */
export function renderMoment(s, { color = false } = {}) {
  const L = [], total = s.steps.length, i = s.at, step = s.step, source = s.trace.files ?? {};
  if (!step) {
    L.push(`End of the run, after ${total} step${total === 1 ? '' : 's'}.`);
    if (s.trace.call) L.push(s.trace.status ? `  ${s.trace.call}: stopped` : `  ${s.trace.call} gives ${s.trace.gives ?? 'nothing'}`);
    if (s.trace.status) L.push(`  ✗ ${s.trace.stderr.trim()}`);
    return L.join('\n');
  }
  L.push(`Step ${i + 1} of ${total} · ${step.file}, line ${step.line} · in ${name(step.fn)}`);
  const rows = (source[step.file] ?? Object.values(source)[0] ?? '').split('\n'), from = Math.max(0, step.line - 3), width = String(Math.min(rows.length, step.line + 2)).length;
  for (let k = from; k < Math.min(rows.length, step.line + 2); k++) L.push(`  ${k + 1 === step.line ? '▶' : s.stops.some((b) => b.line === k + 1) ? '●' : ' '} ${String(k + 1).padStart(width)}  ${paintThunderLine(rows[k], color)}`);
  const held = Object.entries(s.values());
  if (held.length) L.push('', ...held.map(([k, v]) => `    ${k} = ${v}`));
  const did = s.did(), inside = s.steps[i + 1]?.depth > step.depth && !did.gives ? s.steps[i + 1].fn : null, then = [...(inside ? [`calls ${name(inside)} (in: go into it)`] : []), ...did.changes.map((c) => `${c.name}: ${c.before != null ? `${c.before} → ` : '→ '}${c.after}`), ...(did.gives != null ? [`gives back ${did.gives}`] : []), ...(did.said ? did.said.replace(/\n$/, '').split('\n').map((x) => `says: ${x}`) : []), ...(did.failed ? [`✗ stops here${!inside ? `: ${s.trace.stderr.trim().replace(/^.*?: /, '')}` : ''}`] : [])];
  if (then.length) L.push('', '  This line:', ...then.map((x) => `    ${x}`));
  return L.join('\n');
}

/** The whole run on one screen: a row for each stretch in one call, further right the deeper it is. */
export function renderTimeline(s, { wide = 90 } = {}) {
  const L = [], rows = s.timeline(), most = 40, at = rows.findIndex((r) => r.steps.some((x) => x.i === s.at)), from = rows.length > most ? Math.max(0, Math.min(at < 0 ? rows.length : at - 20, rows.length - most)) : 0;
  if (from) L.push(`  … ${from} earlier`);
  for (const r of rows.slice(from, from + most)) {
    const pad = '  '.repeat(Math.min(r.depth, 12)), head = `${pad}${name(r.fn)}  line `; let line = head;
    for (const [k, x] of r.steps.entries()) { const t = `${x.i === s.at ? '▶' : ''}${x.line}${s.steps[x.i].failed ? '✗' : ''} `; if (line.length + t.length > wide) { line += `… ${r.steps.length - k} more`; break; } line += t; }
    L.push(line.trimEnd());
  }
  if (from + most < rows.length) L.push(`  … ${rows.length - from - most} later`);
  return L.join('\n');
}
const renderStack = (s) => s.stack().map((f, i) => `  ${i ? 'called from' : 'now in'} ${name(f.fn)}, line ${f.line}`).join('\n');

/** Do one thing someone typed. Gives the text to show, or null to quit. */
export function doKey(s, typed) {
  const t = typed.trim(), here = () => renderMoment(s, { color: useColor() }), move = (why) => `${why === 'stop' ? `Stopped at line ${s.step.line}, where you asked.\n` : why === 'start' ? 'This is the first step.\n' : ''}${here()}`; let m;
  if (t === '' || /^(?:n|next)$/i.test(t)) return s.ended ? 'The run is over. b goes back.' : move(s.over());
  if (/^(?:i|in|into)$/i.test(t)) return s.ended ? 'The run is over. b goes back.' : move(s.into());
  if (/^(?:o|out)$/i.test(t)) return move(s.out());
  if (/^(?:g|go|c|continue)$/i.test(t)) return move(s.on());
  if (/^(?:b|back)$/i.test(t)) return move(s.back());
  if (/^(?:bi|back in)$/i.test(t)) return move(s.backInto());
  if (/^(?:bo|back out)$/i.test(t)) return move(s.backOut());
  if (/^(?:bg|back go)$/i.test(t)) return move(s.backOn());
  if ((m = /^(?:j|jump)\s*(\d+)$/i.exec(t))) { const n = Number(m[1]); if (n < 1 || n > s.steps.length) return `Jump to a step from 1 to ${s.steps.length}.`; s.to(n - 1); return here(); }
  if ((m = /^stop\s+(?:at\s+)?(?:line\s+)?(\d+)(?:\s+when\s+(.+?)\s+is\s+(.+))?$/i.exec(t))) { const n = s.stopAt(Number(m[1]), m[2] ? { when: { name: m[2], is: m[3] } } : {}); return `It will stop at line ${m[1]}${m[2] ? ` when ${m[2]} is ${m[3]}` : ''}. ${n ? `That line runs ${times(n)} in this run.` : 'That line does not run in this run, so it won\'t stop there.'}`; }
  if ((m = /^clear(?:\s+(\d+))?$/i.exec(t))) { const n = s.clear(m[1] ? Number(m[1]) : null); return n ? 'It won\'t stop there any more.' : 'There was nothing to clear.'; }
  if (/^(?:v|values)$/i.test(t)) { const held = Object.entries(s.values()); return held.length ? held.map(([k, v]) => `  ${k} = ${v}`).join('\n') : 'No name holds a value here yet.'; }
  if (/^(?:w|where)$/i.test(t)) return renderStack(s);
  if (/^(?:t|timeline)$/i.test(t)) return renderTimeline(s);
  if (/^(?:q|quit)$/i.test(t)) return null;
  if (/^(?:h|help|\?)$/i.test(t)) return KEYS;
  return `I don't know "${t}".\n${KEYS}`;
}

/** A recording with its values taken out: which lines ran, in what order, and no data. */
export const withoutValues = (trace) => ({ ...trace, valuesHidden: true, stdout: '', stderr: trace.status ? 'The program stopped with a problem.' : '', ...(trace.call ? { call: '(hidden)', gives: null } : {}),
  steps: trace.steps.map((s) => ({ ...s, ...(s.sets ? { sets: Object.fromEntries(Object.keys(s.sets).map((k) => [k, '(hidden)'])) } : {}), ...(s.changes ? { changes: s.changes.map((c) => ({ name: c.name, after: '(hidden)' })) } : {}), ...(s.gives != null ? { gives: '(hidden)' } : {}), ...(s.said ? { said: '(hidden)\n' } : {}) })) });

export async function debugMain(argv, { input = process.stdin, output = process.stdout } = {}) {
  const a = { _: [], stops: [] }, wrong = (t) => { console.error(`thunder debug: ${t}`); return 2; };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i], value = () => (argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? undefined : argv[++i]);
    if (x === '--with') { a.call = value(); if (!a.call) return wrong('--with needs a call, for example --with "refund with $50 and 3".'); }
    else if (x === '--target') { a.target = value(); if (!DEBUG_TARGETS[a.target]) return wrong('--target is python or typescript. Leave it out for the Thunder engine.'); }
    else if (x === '--stop') { const v = value(); if (!/^\d+$/.test(v ?? '')) return wrong('--stop needs a line number, for example --stop 9.'); a.stops.push(Number(v)); }
    else if (x === '--save') { a.save = value(); if (!a.save) return wrong('--save needs a file to write the recording to.'); }
    else if (x === '--show-values') a.values = true;
    else if (x === '--json') a.json = true;
    else if (x === '--adapter') { const { serveAdapter } = await import('./debug-adapter.mjs'); return serveAdapter({ input, output }); }
    else if (x === '--help' || x === '-h') { console.log(`${USAGE}\n\n${KEYS}`); return 0; }
    else if (x.startsWith('--')) return wrong(`there is no option ${x}.\n${USAGE}`);
    else a._.push(x);
  }
  if (a._.length !== 1) return wrong(`name one program.\n${USAGE}`);
  let [file] = a._; if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'src', 'main.thunder');
  if (!existsSync(file)) return wrong(`${file} was not found.`);
  let trace;
  if (/\.json$/i.test(file)) {
    if (a.call || a.target) return wrong('a recording was already made: --with and --target go with a .thunder file.');
    try { trace = JSON.parse(readFileSync(file, 'utf8')); } catch { /* said below */ }
    if (trace?.schema !== 'thunder-time-machine-v1' || !Array.isArray(trace.steps)) return wrong(`${file} is not a Thunder recording. Make one with: thunder run <program> --record ${file}`);
    if (trace.steps.some((s) => s.call == null)) return wrong(`${file} was made by an older Thunder, which did not keep every value. Record it again, or use: thunder replay ${file}`);
  } else {
    const r = recordProgram(file, { call: a.call, target: a.target }); if (!r.ok) return wrong(r.reason);
    trace = r.trace;
  }
  if (a.save) { writeFileSync(a.save, `${JSON.stringify(a.values ? trace : withoutValues(trace), null, 1)}\n`); console.error(`The recording is in ${a.save}${a.values ? ', with every value in it.' : ', without its values (--show-values keeps them).'}`); }
  if (a.json) { output.write(`${JSON.stringify(trace, null, 2)}\n`); return 0; }
  const s = new DebugSession(trace), say = (t = '') => output.write(`${paint(t, useColor(output))}\n`);
  if (!s.steps.length) { if (trace.status) { console.error(`thunder debug: it stopped before its first line ran.\n${trace.stderr.trim()}`); return 1; } say('Nothing ran, so there is nothing to step through.'); return 0; }
  const ran = trace.engine === 'thunder' ? '' : ` as ${DEBUG_TARGETS[trace.engine]}${trace.version ? ` ${trace.version.replace(/^v/, '')}` : ''}`;
  say(`${trace.call ?? trace.program} ran once${ran}: ${s.steps.length} step${s.steps.length === 1 ? '' : 's'}${trace.truncated ? ' (only the first 20,000 were kept)' : ''}. You are looking at what it did, so going back repeats nothing. h: keys`);
  for (const n of a.stops) say(doKey(s, `stop ${n}`));
  say(); say(a.stops.length && !s.stopsAt(0) ? doKey(s, 'go') : renderMoment(s, { color: useColor(output) }));
  const rl = createInterface({ input, terminal: false }), lines = rl[Symbol.asyncIterator]();
  for (;;) {
    output.write('\ndebug> '); const r = await lines.next(); if (r.done) { output.write('\n'); break; }
    if (!input.isTTY) output.write(`${r.value}\n`);
    const text = doKey(s, r.value); if (text === null) break; say(`\n${text}`);
  }
  rl.close(); return 0;
}
