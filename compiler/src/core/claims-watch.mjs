// thunder test, with Needs and Promises: every call the tests make to a function that has them is checked.
//
//   a test calls refund ──▶ Needs, with what it was given     broken: the CALLER's fault (it must not call it so)
//                           refund runs, exactly as always
//                           Promises, with what it gave        broken: the FUNCTION's fault (it did not keep it)
//
// This is a check on the side, on the Thunder engine: the call itself runs as it always does, and what the tests
// expect is decided as before. A broken one is reported as its own failure, naming the claim and the test.
// Browser-safe (no file system): the engine and the compiler are pure.

import { compileCore } from './index.mjs';
import { testInProcess, OutOfSteps } from './engine-core.mjs';
import { NOT_GIVEN, show } from './engine-values.mjs';
import { claimedFunctions, readCondition } from './inline-claims.mjs';

const said = (v) => (typeof v === 'string' ? JSON.stringify(v) : v === null || v === undefined ? 'nothing' : show(v));
const why = (e) => String(e?.message ?? e).split('\n')[0];

/**
 * What to check on each call, for testInProcess({ watch }). Gives (eng, mods) => { report() } where report() is
 * { functions, calls, broken: [...], unchecked: [...] }. Each broken one:
 *   { kind: 'needs' | 'promise', function, file, line (of the claim), says, words, test: { title, file, line },
 *     call: { file, line } (where it was called from), given: "amount is -$5.00 and days is 3", answer? }
 */
export function claimsWatch(results) {
  return (eng, mods) => {
    const watched = [], broken = [], unchecked = [], seen = new Set();
    let calls = 0;
    for (const mod of mods) {
      const r = mod.r; if (!r?.program || r.kind === 'test') continue;
      for (const f of claimedFunctions(r.program)) {
        const fn = mod.globals.get(f.py); if (!fn?.isFunc || fn.f !== f) continue;
        // Each condition read once, and loaded next to the program, which it sees as a test file sees it.
        const load = (text, answer) => { const c = readCondition(compileCore, r, f, text, { answer }); if (!c.ok) return { why: c.why }; const m = eng.load(c.result, [mod]); return { run: (args) => eng.call(m.globals.get(c.func.py), args) }; };
        const needs = f.claims.needs.map((n) => ({ ...n, check: load(n.text, false) }));
        const promises = f.claims.promises.map((p) => ({ ...p, when_: p.when ? load(p.when, true) : null, then_: load(p.then, true) }));
        watched.push(f);
        const where = { function: f.text, file: mod.file };
        // A condition as yes or no; null when it could not be worked out (said, never counted as holding).
        const holds = (c, args, claim) => {
          if (c.why) { note(claim, `it could not be read: ${c.why}`); return null; }
          eng.checking = true;
          try { const v = c.run(args); if (typeof v !== 'boolean') { note(claim, 'it is not a yes or no condition'); return null; } return v; }
          catch (e) { if (e instanceof OutOfSteps || e?.constructor?.name === 'NeedsDeeperStack') throw e; note(claim, `working it out stopped: ${why(e)}`); return null; }
          finally { eng.checking = false; }
        };
        const note = (claim, reason) => { const k = `${claim.line}|${reason}`; if (seen.has(k)) return; seen.add(k); unchecked.push({ ...where, line: claim.line, says: claim.says ?? claim.text, reason, test: eng.currentTest }); };
        const givenText = (args) => f.params.map((p, i) => `${p.text} is ${said(args[i])}`).join(' and ');
        eng.watch ??= new Map();
        eng.watch.set(f, (args) => {
          calls++;
          const caller = eng.frames[eng.frames.length - 1] ?? null, test = eng.currentTest;
          const full = args.length === f.params.length && !args.includes(NOT_GIVEN);
          if (full) for (const n of needs) if (holds(n.check, args, n) === false) broken.push({ kind: 'needs', ...where, line: n.line, says: n.text, words: n.text, test, call: caller ? { file: caller.file, line: caller.line } : null, given: givenText(args) });
          // Wrap only the observations around the call. The engine owns the
          // suspended caller, so checking a claim does not add native stack depth.
          if (!full || !promises.length) return;
          return (value) => {
            for (const p of promises) {
              const inCase = p.when_ ? holds(p.when_, [...args, value], p) : true;
              if (inCase !== true) continue;
              if (holds(p.then_, [...args, value], p) === false) broken.push({ kind: 'promise', ...where, line: p.line, says: p.says, words: `${p.when ? `when ${p.when}, ` : ''}${p.then}`, test, call: caller ? { file: caller.file, line: caller.line } : null, given: givenText(args), answer: said(value) });
            }
          };
        });
      }
    }
    return { report: () => ({ functions: watched.map((f) => f.text), calls, broken, unchecked }) };
  };
}

/** The tests, run on the Thunder engine with every Needs and Promise checked. Gives testInProcess's result, with `watched`. */
export function testWithClaims({ results, cwd, readText = null, http = null, env = null, files = null } = {}) {
  return testInProcess({ results, cwd, readText, http, env, files, watch: claimsWatch(results) });
}

/** Does any of these programs have Needs or Promise lines? */
export const hasClaims = (results) => results.some((r) => r.kind !== 'test' && claimedFunctions(r.program).length > 0);

/** The report as lines for a terminal. */
export function renderWatched(w) {
  const out = [], plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  out.push(`Needs and promises, checked on every call the tests make (on the Thunder engine): ${plural(w.calls, 'call')} to ${w.functions.join(', ')}.`);
  // The first time each claim breaks in each test is enough to find it.
  const once = new Set(), shown = w.broken.filter((b) => { const k = `${b.line}|${b.test?.title}`; if (once.has(k)) return false; once.add(k); return true; });
  for (const b of shown) {
    const inTest = b.test ? `in Test "${b.test.title}" (${b.test.file}, line ${b.test.line})` : 'outside a test';
    if (b.kind === 'needs') {
      out.push(`FAIL  Needs ${b.says}  (${b.function}, ${b.file}, line ${b.line})`,
        `      Broken by a caller, ${inTest}: line ${b.call?.line ?? '?'} calls ${b.function} when ${b.given}.`,
        `      A Need is for the caller to make true, so the fault is in that call (or the test), not in ${b.function}.`);
    } else {
      out.push(`FAIL  Promise "${b.says}"  (${b.function}, ${b.file}, line ${b.line})`,
        `      Broken ${inTest}: when ${b.given}, ${b.function} gives ${b.answer}.`,
        `      It promises: ${b.words}`);
    }
  }
  for (const u of w.unchecked) out.push(`NOT CHECKED  ${u.says}  (${u.function}, ${u.file}, line ${u.line}): ${u.reason}.`);
  const kinds = new Set(shown.map((b) => b.line));
  out.push(shown.length ? `${plural(kinds.size, 'claim')} broken (${plural(shown.length, 'failure')}).` : w.unchecked.length ? 'None was broken on these calls, and some could not be checked (above).' : w.calls ? 'None was broken on these calls. (Only the calls the tests make were checked: thunder prove checks more.)' : 'The tests make no call to these functions, so nothing was checked.');
  return out.join('\n');
}
