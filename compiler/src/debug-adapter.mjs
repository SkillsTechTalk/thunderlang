// The debugger for editors: the Debug Adapter Protocol on standard input and output (thunder debug --adapter).
//
//   editor ── launch { program, with, target } ──▶ the program runs once ──▶ a recording
//          ── next · stepIn · stepBack · continue · reverseContinue ──▶ moves in it (core/debug-session.mjs)
//
// The terminal debugger makes the same moves. Nothing the editor asks runs the program again.
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { DebugSession } from './core/debug-session.mjs';
import { DEBUG_TARGETS, recordProgram } from './debug-record.mjs';

const CAN = { supportsConfigurationDoneRequest: true, supportsStepBack: true, supportsConditionalBreakpoints: true, supportsEvaluateForHovers: true, supportsTerminateRequest: true, supportsLogPoints: false, supportsHitConditionalBreakpoints: false };

/** Reads messages from chunks of bytes: "Content-Length: N", an empty line, then N bytes of JSON. */
export function messages(onMessage) {
  let held = Buffer.alloc(0);
  return (chunk) => {
    held = Buffer.concat([held, chunk]);
    for (;;) {
      const end = held.indexOf('\r\n\r\n'); if (end < 0) return;
      const n = Number(/Content-Length: *(\d+)/i.exec(held.subarray(0, end).toString('latin1'))?.[1]); if (!Number.isFinite(n)) { held = held.subarray(end + 4); continue; }
      if (held.length < end + 4 + n) return;
      const text = held.subarray(end + 4, end + 4 + n).toString('utf8'); held = held.subarray(end + 4 + n);
      let m; try { m = JSON.parse(text); } catch { continue; } onMessage(m);
    }
  };
}

/** One debugging session. `send(message)`: to the editor. Gives { receive(message) }. `done` is called when it is over. */
export function createAdapter(send, done = () => {}, { record = recordProgram } = {}) {
  let seq = 1, s = null, program = null, waiting = null, ready = false, told = false; const asked = new Map(); // file name → [{ line, condition }]
  const event = (name, body) => send({ seq: seq++, type: 'event', event: name, ...(body ? { body } : {}) });
  /** The lines shown are the file's now; the run was the file's then. If they differ, say so once, since a line may not fit. */
  const sameFile = () => { if (told) return; let now = null; try { now = readFileSync(program, 'utf8'); } catch { /* moved or deleted */ } if (now === s.trace.files[basename(program)]) return; told = true; event('output', { category: 'important', output: `${basename(program)} changed after this run, so its lines may not match what you see. Start again to step through the new one.\n` }); };
  const stopped = (why) => {
    sameFile();
    // At the end the last moment stays open, so that you can look at the answer and go back from it.
    const failed = s.ended && s.trace.status;
    event('stopped', { reason: why === 'stop' ? 'breakpoint' : why === 'entry' ? 'entry' : failed ? 'exception' : 'step', threadId: 1, allThreadsStopped: true, ...(s.ended ? { description: failed ? 'Stopped with a problem' : 'End of the run', text: failed ? s.trace.stderr.trim() : s.trace.call ? `${s.trace.call} gives ${s.trace.gives ?? 'nothing'}` : 'End of the run. Step back to look again.' } : {}) });
  };
  const here = () => (s.ended ? s.lastOfMain() : s.at);
  /** The lines of a file that can stop, from what the program has on them: a line with no step moves to the next that has. */
  const place = (file, list) => {
    const rows = (s.trace.files[file] ?? '').split('\n'), runs = new Set(s.steps.filter((x) => x.file === file).map((x) => x.line));
    s.stops = s.stops.filter((b) => b.file !== file);
    return list.map(({ line, condition }) => {
      const when = condition ? /^\s*(.+?)\s+(?:is|==?)\s+(.+?)\s*$/.exec(condition) : null;
      if (condition && !when) return { verified: false, line, message: 'A condition here is a name and a value, for example: kind is x' };
      if (!rows[line - 1]?.trim()) return { verified: false, line, message: 'There is nothing to run on this line.' };
      s.stopAt(line, { file, ...(when ? { when: { name: when[1], is: when[2] } } : {}) });
      return runs.has(line) ? { verified: true, line } : { verified: false, line, message: 'This line did not run this time.' };
    });
  };
  const begin = () => { if (!s || !ready) return; const first = s.stopsAt(0); if (waiting.stopOnEntry !== false || first) stopped(first ? 'stop' : 'entry'); else stopped(s.on()); };
  const requests = {
    initialize: () => CAN,
    launch: (a) => {
      if (!a.program) throw new Error('Say which Thunder file to debug ("program").');
      if (a.target && !DEBUG_TARGETS[a.target]) throw new Error('"target" is python or typescript. Leave it out for the Thunder engine.');
      const r = record(a.program, { call: a.with || null, target: a.target || null, cwd: a.cwd || process.cwd() }); if (!r.ok) throw new Error(r.reason);
      s = new DebugSession(r.trace); program = resolve(a.program); waiting = a;
      if (!s.steps.length) { s = null; throw new Error(r.trace.status ? `It stopped before its first line ran. ${r.trace.stderr.trim()}` : 'Nothing ran, so there is nothing to step through.'); }
      if (r.trace.stdout) event('output', { category: 'stdout', output: r.trace.stdout });
      if (r.trace.stderr) event('output', { category: 'stderr', output: r.trace.stderr });
      for (const [file, list] of asked) for (const [i, b] of place(file, list).entries()) event('breakpoint', { reason: 'changed', breakpoint: { id: list[i].id, ...b } });
      return undefined;
    },
    setBreakpoints: (a) => {
      const file = basename(a.source?.path ?? a.source?.name ?? ''), list = (a.breakpoints ?? []).map((b, i) => ({ line: b.line, condition: b.condition, id: i + 1 + 1000 * (asked.size + 1) })); asked.set(file, list);
      return { breakpoints: s ? place(file, list).map((b, i) => ({ id: list[i].id, ...b })) : list.map((b) => ({ id: b.id, verified: true, line: b.line })) };
    },
    setExceptionBreakpoints: () => ({ breakpoints: [] }),
    configurationDone: () => { ready = true; return undefined; },
    threads: () => ({ threads: [{ id: 1, name: s?.trace.engine === 'thunder' || !s ? 'Thunder' : DEBUG_TARGETS[s.trace.engine] }] }),
    stackTrace: (a) => { const all = s.stack(here()).map((f) => ({ id: f.at + 1, name: f.fn ?? 'the program', line: f.line, column: 1, source: { name: f.file, path: program } })), from = a?.startFrame ?? 0; return { stackFrames: all.slice(from, a?.levels ? from + a.levels : undefined), totalFrames: all.length }; },
    scopes: (a) => ({ scopes: [{ name: 'Values', presentationHint: 'locals', variablesReference: a.frameId, expensive: false }, ...(did(a.frameId - 1).length ? [{ name: 'What this line does', variablesReference: 1e6 + a.frameId, expensive: false }] : [])] }),
    variables: (a) => ({ variables: a.variablesReference > 1e6 ? did(a.variablesReference - 1e6 - 1) : Object.entries(values(a.variablesReference - 1)).map(([name, value]) => ({ name, value, variablesReference: 0 })) }),
    evaluate: (a) => { const said = a.expression.trim().toLowerCase().replace(/_/g, ' '), held = values((a.frameId ?? here() + 1) - 1); if (!(said in held)) throw new Error(`"${a.expression}" holds no value here. This looks at a run that is over, so only a name can be asked for.`); return { result: held[said], variablesReference: 0 }; },
    next: () => move('over'), stepIn: () => move('into'), stepOut: () => move('out'), continue: () => { move('on'); return { allThreadsContinued: true }; },
    stepBack: () => move('back'), reverseContinue: () => move('backOn'), pause: () => undefined,
    terminate: () => { event('terminated'); return undefined; }, disconnect: () => undefined,
  };
  // The frame you are in shows the values at this moment; one further out, the values when it made the call.
  const values = (i) => s.values(s.ended && i === here() ? s.steps.length : i);
  const did = (i) => { const d = s.did(i); return !d ? [] : [...d.changes.map((c) => ({ name: c.name, value: c.before != null ? `${c.before} → ${c.after}` : c.after, variablesReference: 0 })), ...(d.gives != null ? [{ name: 'gives back', value: d.gives, variablesReference: 0 }] : []), ...(d.said ? [{ name: 'says', value: d.said.trimEnd(), variablesReference: 0 }] : [])]; };
  let after = null;
  const move = (how) => { if (how !== 'back' && how !== 'backOn' && s.ended) { after = () => event('terminated'); return undefined; } const why = s[how](); after = () => stopped(why); return undefined; };
  return { receive(m) {
    if (m.type !== 'request') return; after = null;
    const reply = { type: 'response', request_seq: m.seq, command: m.command };
    try {
      if (!(m.command in requests)) throw new Error(`Thunder's debugger does not do "${m.command}".`);
      if (!s && !['initialize', 'launch', 'setBreakpoints', 'setExceptionBreakpoints', 'configurationDone', 'threads', 'disconnect', 'terminate'].includes(m.command)) throw new Error('No program is being debugged.');
      const body = requests[m.command](m.arguments ?? {}); send({ seq: seq++, ...reply, success: true, ...(body ? { body } : {}) });
    } catch (e) { send({ seq: seq++, ...reply, success: false, message: e.message, body: { error: { id: 1, format: e.message, showUser: true } } }); return; }
    if (m.command === 'initialize') event('initialized');
    if (m.command === 'launch' || m.command === 'configurationDone') begin();
    after?.(); if (m.command === 'disconnect') done();
  } };
}

/** Talk to an editor on these streams until it disconnects. Gives the exit code. */
export function serveAdapter({ input = process.stdin, output = process.stdout } = {}) {
  return new Promise((over) => {
    const send = (m) => { const t = Buffer.from(JSON.stringify(m), 'utf8'); output.write(`Content-Length: ${t.length}\r\n\r\n`); output.write(t); };
    const a = createAdapter(send, () => { input.destroy?.(); over(0); }); input.on('data', messages((m) => a.receive(m))); input.on('end', () => over(0));
  });
}
