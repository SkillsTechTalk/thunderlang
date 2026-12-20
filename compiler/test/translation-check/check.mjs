#!/usr/bin/env node
// The translation check: make random programs, run each one in its own language and as Thunder, and report every
// difference, made as small as possible. A line Thunder refuses is not a difference (it says so to the reader).
//
//   node compiler/test/translation-check/check.mjs python --programs 2000 --seed 1 [--show 10] [--coverage]
import { grammars } from './grammars.mjs';
import { Maker, lines, text, smaller, used } from './make.mjs';
import { originals, thunder, differs } from './run.mjs';

export const write = (p, g) => g.file(p, lines(p.body, g), text(p.ret, g), g);
/** Check programs made from seeds; returns counts, the differences, and how each way of writing did. */
export function check(language, { seed = 1, programs = 500, shrink = true, limit = 30, skipSaid = false } = {}) {
  const g = grammars[language], made = Array.from({ length: programs }, (_, i) => { const p = new Maker(g, (seed * 1000003 + i) >>> 0).program(); return { p, source: write(p, g) }; });
  const o = originals[language](made.map((m) => m.source)); const r = { seed, programs, invalid: 0, refused: 0, same: 0, bothStop: 0, approximate: 0, qualified: 0, differences: [], ways: new Map(), why: new Map(), bad: new Map() };
  made.forEach((m, i) => {
    if (o[i].invalid) { r.invalid++; const w = o[i].invalid.slice(0, 90); r.bad.set(w, (r.bad.get(w) ?? 0) + 1); return; }
    const t = thunder(m.source, language); for (const w of used(m.p)) { const c = r.ways.get(w) ?? { tried: 0, done: 0 }; c.tried++; if (!t.refused) c.done++; r.ways.set(w, c); }
    if (t.refused) { r.refused++; for (const w of new Set(t.refused)) r.why.set(w, (r.why.get(w) ?? 0) + 1); return; }
    if (t.assumes?.length) r.qualified++; // (translated, and it says what it takes for granted: counted apart from a plain agreement)
    const note = {}, d = differs(o[i], t, note); if (!d) { r.same++; if (o[i].failed) r.bothStop++; if (note.approximate) r.approximate++; return; }
    r.differences.push({ what: d, p: m.p, source: m.source, o: o[i], t });
  });
  if (skipSaid) r.differences = r.differences.filter((d) => !expected(d));
  if (shrink) for (const d of r.differences.slice(0, limit)) shrinkOne(d, g, language);
  return r;
}
/**
 * Is this a difference the translation said could happen? Only when what it takes for granted is about that very
 * thing: Thunder stopping where it says Core stops, the original stopping where it says the original does, or
 * another answer from code an assumption names. Taking something for granted about printing does not excuse a stop.
 */
const COVERS = [[/>>>/, /bits/], [/substring|slice|copyOfRange|\[[^\]]*:|\.\./, /part|slice|from the end/], [/Set\b|Map\b/, /order/]];
const STOPS = { 'only Thunder stops': /Core stops|Thunder stops|stops with an error|is there\b|are there\b|is in (?:it|the list)|is not empty|inside (?:the|both) list|has exactly|divided by zero/, 'only the original stops': /(?:Python|Java|JavaScript|TypeScript|C#) (?:stops|gives an error)|is an error in|is there\b|are there\b/ };
export const expected = (d) => !!d.t.assumes?.length && (STOPS[d.what] ? d.t.assumes.some((a) => STOPS[d.what].test(a)) : COVERS.some(([code, says]) => code.test(d.source) && d.t.assumes.some((a) => says.test(a))));
function shrinkOne(d, g, language) {
  for (let round = 0; round < 40; round++) {
    const tried = [...smaller(d.p, g)].map((p) => ({ p, source: write(p, g) })).filter((c) => c.source.length < d.source.length).sort((a, b) => a.source.length - b.source.length).slice(0, 400);
    if (!tried.length) return; const o = originals[language](tried.map((c) => c.source)); let found = null;
    for (let i = 0; i < tried.length && !found; i++) { if (o[i].invalid) continue; const t = thunder(tried[i].source, language); if (differs(o[i], t) === d.what) found = { ...tried[i], o: o[i], t }; }
    if (!found) return; Object.assign(d, found);
  }
}
if (process.argv[1] && import.meta.url.endsWith('/check.mjs') && process.argv[1].endsWith('check.mjs')) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : Number(process.argv[i + 1]); }; const language = process.argv[2];
  const r = check(language, { seed: arg('seed', 1), programs: arg('programs', 500), limit: arg('show', 10), skipSaid: process.argv.includes('--known') });
  console.log(`${language}, seed ${r.seed}: ${r.programs} programs; ${r.same} the same (${r.bothStop} stop in both, ${r.approximate} within a decimal's last digits), ${r.differences.length} different, ${r.refused} with a line Thunder refuses, ${r.invalid} not valid; ${r.qualified} of those translated say what they take for granted`);
  const seen = new Set(); if (process.argv.includes('--brief')) { const seen = new Set(); for (const d of r.differences) { const key = `${d.what} ${[...used(d.p)].sort().join(' ~ ')}`; if (seen.has(key)) continue; seen.add(key); const body = d.source.split('\n').filter((l) => !/^(?:import|using)|public (?:static )?(?:class|void)|^[{}]?$|^\s*[{}]$|^ *static /.test(l)).map((l) => l.trim()).join(' / '); console.log(`\n${d.what}${d.t.assumes?.length ? ' [says so]' : ''}: ${body.slice(0, 420)}\n   THUNDER ${(d.t.core ?? '').split('\n').filter((l) => l && !/^(?:main$|To main)/.test(l)).map((l) => l.trim()).join(' / ').slice(0, 420)}\n   was ${JSON.stringify(d.o.out.slice(0, 80))} ${d.o.failed ?? ''}\n   got ${JSON.stringify((d.t.out ?? '').slice(0, 80))} ${(d.t.failed ?? d.t.crash ?? '').slice(0, 200)}`); } process.exit(0); }
  if (process.argv.includes('--known')) r.differences = r.differences.filter((d) => !expected(d));
  for (const d of r.differences.slice(0, arg('show', 10))) { if (seen.has(d.source)) continue; seen.add(d.source); console.log(`\n── ${d.what}${d.t.assumes?.length ? ` (it says: ${[...new Set(d.t.assumes)].join('; ')})` : ''}\n${d.source}── Thunder\n${d.t.core ?? ''}\n── ${language}: ${JSON.stringify(d.o.out.slice(0, 200))} ${d.o.failed ?? ''}\n── Thunder: ${JSON.stringify((d.t.out ?? '').slice(0, 200))} ${(d.t.failed ?? d.t.crash ?? '').slice(0, 400)}`); }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w, c]) => `${c} ${w}`).join('\n');
  if (process.argv.includes('--coverage')) { console.log(`\nNever translated:\n${[...r.ways].filter(([, c]) => !c.done).map(([w, c]) => `${c.tried} ${w.replace(/\n/g, ' / ')}`).join('\n')}\n\nRefused because:\n${top(r.why, 40)}\n\nNot valid:\n${top(r.bad, 15)}`); }
  process.exitCode = r.differences.length ? 1 : 0;
}
