#!/usr/bin/env node
// Runs the pasted-snippet corpus (compiler/test/fixtures/snippets/corpus.jsonl) through the reader and reports how
// it does: language named right (detectLanguage, and guessLanguage for snippets), the kind of text (textKind),
// decisions found where a person would see one, Core reading (codeToCore, also with top-level code wrapped in a
// function), anything that threw, and any call slower than 100 ms.
//
//   node scripts/snippet-baseline.mjs [results.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { readCode, detectLanguage } from '../compiler/src/read.mjs';
import { guessLanguage, textKind } from '../compiler/src/guess-language.mjs';
import { codeToCore, CORE_LANGUAGES } from '../compiler/src/core/from-code.mjs';

const corpus = readFileSync(new URL('../compiler/test/fixtures/snippets/corpus.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const SLOW = 100;

function timed(fn) {
  const t = performance.now();
  try { return { value: fn(), ms: performance.now() - t }; } catch (e) { return { error: String(e?.message ?? e).slice(0, 160), ms: performance.now() - t }; }
}
// Top-level statements wrapped in a function, so Core can read a bare script.
function wrapped(src, lang) {
  const body = src.replace(/\r\n/g, '\n').split('\n');
  switch (lang) {
    case 'python': return `def snippet():\n${body.map((l) => '    ' + l).join('\n')}\n`;
    case 'ruby': return `def snippet\n${body.map((l) => '  ' + l).join('\n')}\nend\n`;
    case 'go': return `func snippet() {\n${src}\n}\n`;
    case 'rust': return `fn snippet() {\n${src}\n}\n`;
    case 'swift': return `func snippet() {\n${src}\n}\n`;
    case 'java': return `class Snippet {\n  void snippet() {\n${src}\n  }\n}\n`;
    case 'csharp': return `class Snippet {\n  void Snippet1() {\n${src}\n  }\n}\n`;
    default: return `function snippet() {\n${src}\n}\n`;
  }
}

const rows = [];
for (const s of corpus) {
  const row = { id: s.id, expect: s.expect, calls: {} };
  const call = (name, fn) => { const r = timed(fn); row.calls[name] = r; return r; };
  const det = call('detectLanguage', () => detectLanguage(s.source));
  const gu = call('guessLanguage', () => guessLanguage(s.source));
  const tk = call('textKind', () => textKind(s.source));
  const rd = call('readCode', () => { const r = readCode(s.source); return { language: r.language, decisions: r.items.filter((i) => i.kind === 'decision').length, items: r.items.length }; });
  const lang = s.expect.language;
  if (lang && CORE_LANGUAGES.includes(lang)) {
    call('codeToCore', () => { const r = codeToCore(s.source, lang); return { functions: r.functions.length, core: r.core.length }; });
    call('codeToCoreWrapped', () => { const r = codeToCore(wrapped(s.source, lang), lang); return { functions: r.functions.length, core: r.core.length }; });
    // Reading with the true language given (as a picker would), to separate detection misses from reading misses.
    call('readCodeTrueLanguage', () => { const r = readCode(s.source, { language: lang }); return { decisions: r.items.filter((i) => i.kind === 'decision').length }; });
  } else if (lang) {
    call('readCodeTrueLanguage', () => { const r = readCode(s.source, { language: lang }); return { decisions: r.items.filter((i) => i.kind === 'decision').length }; });
  }
  row.detected = det.value ?? null;
  row.guessed = gu.value?.language ?? null;
  row.guessSure = gu.value?.sure ?? false;
  row.kind = tk.value ?? null;
  row.decisionsFound = rd.value?.decisions ?? 0;
  row.decisionsWithTrueLanguage = row.calls.readCodeTrueLanguage?.value?.decisions ?? null;
  rows.push(row);
}

// Report.
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const langs = [...new Set(corpus.filter((s) => s.expect.language).map((s) => s.expect.language))].sort();
console.log('Language named right (code snippets):');
console.log(`${'language'.padEnd(12)} ${'n'.padStart(4)}  detectLanguage  guessLanguage  guess sure+right`);
let dT = 0, gT = 0, nT = 0;
for (const l of langs) {
  const rs = rows.filter((r) => r.expect.language === l);
  const d = rs.filter((r) => r.detected === l).length, g = rs.filter((r) => r.guessed === l).length, gs = rs.filter((r) => r.guessed === l && r.guessSure).length;
  dT += d; gT += g; nT += rs.length;
  console.log(`${l.padEnd(12)} ${String(rs.length).padStart(4)}  ${pct(d, rs.length).padStart(14)}  ${pct(g, rs.length).padStart(13)}  ${pct(gs, rs.length).padStart(16)}`);
}
console.log(`${'all'.padEnd(12)} ${String(nT).padStart(4)}  ${pct(dT, nT).padStart(14)}  ${pct(gT, nT).padStart(13)}`);

console.log('\nKind of text (textKind):');
for (const k of ['code', 'prose', 'json', 'html', 'yaml', 'empty', 'binary']) {
  const rs = rows.filter((r) => r.expect.kind === k);
  const counts = {};
  for (const r of rs) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  console.log(`${k.padEnd(8)} ${String(rs.length).padStart(4)}  right ${pct(counts[k] ?? 0, rs.length).padStart(4)}  got ${JSON.stringify(counts)}`);
}

const dec = rows.filter((r) => r.expect.decisions && !r.expect.broken);
console.log(`\nDecisions found where a person sees one (${dec.length} snippets): detected language ${pct(dec.filter((r) => r.decisionsFound > 0).length, dec.length)}, true language given ${pct(dec.filter((r) => r.decisionsWithTrueLanguage > 0).length, dec.length)}`);
for (const l of langs) {
  const rs = dec.filter((r) => r.expect.language === l);
  if (rs.length) console.log(`  ${l.padEnd(12)} ${String(rs.length).padStart(3)}  detected ${pct(rs.filter((r) => r.decisionsFound > 0).length, rs.length).padStart(4)}  true-lang ${pct(rs.filter((r) => r.decisionsWithTrueLanguage > 0).length, rs.length).padStart(4)}`);
}
const core = rows.filter((r) => r.calls.codeToCore);
console.log(`\nCore reading (${core.length} snippets in Core languages): some function read ${pct(core.filter((r) => r.calls.codeToCore.value?.functions > 0).length, core.length)}, wrapped ${pct(core.filter((r) => r.calls.codeToCoreWrapped.value?.functions > 0 && r.calls.codeToCoreWrapped.value.core > 0).length, core.length)}`);

const throws = rows.flatMap((r) => Object.entries(r.calls).filter(([, c]) => c.error).map(([k, c]) => `${r.id} ${k}: ${c.error}`));
console.log(`\nThrew (${throws.length}):`); for (const t of throws.slice(0, 40)) console.log('  ' + t);
const slow = rows.flatMap((r) => Object.entries(r.calls).filter(([, c]) => c.ms > SLOW).map(([k, c]) => `${r.id} ${k}: ${Math.round(c.ms)} ms`));
console.log(`\nSlower than ${SLOW} ms (${slow.length}):`); for (const t of slow.slice(0, 40)) console.log('  ' + t);

const outFile = process.argv[2] ?? '/private/tmp/claude-501/s/544780397666/scratchpad/corpus-baseline.json';
writeFileSync(outFile, JSON.stringify(rows.map((r) => ({ ...r, calls: Object.fromEntries(Object.entries(r.calls).map(([k, c]) => [k, { ...c, ms: Math.round(c.ms * 10) / 10 }])) })), null, 1));
console.log(`\nFull results: ${outFile}`);
