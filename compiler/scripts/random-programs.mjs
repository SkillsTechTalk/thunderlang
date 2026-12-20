#!/usr/bin/env node
// Random Thunder programs, run on the Thunder engine and in every language Thunder writes. They must all say the same:
// the same answers, and the same words (and code, and line) when a program stops.
//
//   node compiler/scripts/random-programs.mjs                        one round, a new seed each day
//   node compiler/scripts/random-programs.mjs --seed 7 --rounds 5    the same programs every time
//   node compiler/scripts/random-programs.mjs --targets go,rust --keep out
//
// Every test asks for an answer that is never right ("?"), so it fails with what it got; those words are what is
// compared. A difference is made small (the one function, the one call) and written out as a program to keep in
// compiler/test/random-programs.test.mjs. Exit 1: a difference. 2: a language could not be checked.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testEverywhere, PORTABLE } from '../src/core/everywhere.mjs';
import { compileCore } from '../src/core/index.mjs';

const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const WHOLE = ['0', '1', '-1', '2', '3', '7', '-7', '10', '99', '2147483647', '-2147483648', '2147483648', '4294967296', '9007199254740993', '9223372036854775807', '-9223372036854775808', '123456789012345678901234567890'];
const NUMBER = ['0.0', '0.1', '0.2', '-0.5', '2.5', '-2.5', '1.005', '3.14159', '1000000.01', '0.000001', '99999999999999.99', '1234567890123456789.123456789'];
const MONEY = ['$0', '$0.01', '$0.10', '$0.005', '$19.99', '-$5', '$100', '$2.345', '$1000000.01', '$9999999999.99', '$0.333'];
const TEXT = ['""', '"a"', '"Ada"', '"  padded  "', '"a,b,,c"', '"straße"', '"ÉCOLE"', '"İstanbul"', '"👩‍👧 hi"', '"日本語"', '"e\u0301"', '"one two  three."', '"A1b2"', '"don\'t stop"', '"line\\nbreak"', '"10"', '"\\u00a0x"'].filter((t) => !t.includes('\\u'));

/** A source of random typed Thunder. The same seed writes the same program. */
export function randomProgram(seed, { functions = 12, calls = 6 } = {}) {
  const next = seeded(seed), int = (n) => Math.floor(next() * n), pick = (xs) => xs[int(xs.length)], chance = (p) => next() < p;
  const lit = (k) => ({ whole: () => pick(WHOLE), number: () => pick(NUMBER), money: () => pick(MONEY), text: () => pick(TEXT), yesno: () => pick(['yes', 'no']),
    wholes: () => `[${Array.from({ length: int(5) }, () => pick(WHOLE.slice(0, 12))).join(', ')}]`, texts: () => `[${Array.from({ length: int(4) }, () => pick(TEXT)).join(', ')}]`, moneys: () => `[${Array.from({ length: 1 + int(3) }, () => pick(MONEY)).join(', ')}]` })[k]();
  const KIND = { whole: 'whole number', number: 'number', money: 'money', text: 'text', yesno: 'yes/no', wholes: 'list of whole number', texts: 'list of text', moneys: 'list of money' };
  const simple = (e) => /^(?:-?[\w$.]+|"[^"]*"|\[[^[\]]*\])$/.test(e) && !e.startsWith('-') ? e : `(${e})`;

  /** An expression of one kind. `loose` leaves out brackets that are not needed, so that precedence is tried too. */
  function ex(k, vars, depth) {
    const own = vars.filter((v) => v.k === k);
    if (depth <= 0 || chance(0.18)) return own.length && chance(0.8) ? pick(own).n : lit(k);
    const e = (kk, d = depth - 1) => ex(kk, vars, d), p = (kk) => simple(e(kk)), maybe = (kk) => (chance(0.35) ? e(kk) : p(kk));
    const num = () => pick(['whole', 'number']);
    const ways = {
      whole: [() => `${maybe('whole')} ${pick(['+', '-', '*'])} ${p('whole')}`, () => `${p('whole')} mod ${p('whole')}`, () => `${p('whole')} / ${p('whole')} ${pick(['without the remainder', 'rounded down', 'rounded up'])}`,
        () => `${p(num())} ${pick(['rounded down', 'rounded up'])}`, () => `the whole part of ${p(num())}`, () => `the remainder of ${p('whole')} / ${p('whole')}`, () => `the length of ${p(pick(['text', 'texts', 'wholes']))}`, () => `the absolute value of ${p('whole')}`,
        () => `the count of ${p('whole')} in ${p('wholes')}`, () => `the ${pick(['sum', 'largest', 'smallest', 'first', 'last'])} of ${p('wholes')}`, () => `${p('wholes')} at ${pick(['1', '2', '3', '0'])}`, () => `round ${p('number')}`, () => `(${e('whole')} when ${e('yesno')} otherwise ${e('whole')})`, () => `${pick(['2', '3', '10'])} ** ${pick(['0', '1', '5', '20'])}`],
      number: [() => `${maybe(num())} ${pick(['+', '-', '*'])} ${p('number')}`, () => `${p(num())} / ${p(num())}`, () => `round ${p('number')} to ${pick(['0', '1', '2', '3'])} places`, () => `the average of ${p('wholes')}`, () => `the absolute value of ${p('number')}`, () => `${p('money')} / ${p('money')}`],
      money: [() => `${maybe('money')} ${pick(['+', '-'])} ${p('money')}`, () => `${p('money')} ${pick(['*', '/'])} ${p(num())}`, () => `${p(num())} * ${p('money')}`, () => `round ${p('money')} to 2 places`, () => `${pick(['7%', '12.5%', '100%', '33.3%'])} of ${p('money')}`, () => `the ${pick(['sum', 'average', 'largest', 'smallest'])} of ${p('moneys')}`, () => `the absolute value of ${p('money')}`, () => `(${e('money')} when ${e('yesno')} otherwise ${e('money')})`],
      text: [() => `the ${pick(['lowercase', 'uppercase', 'trimmed'])} of ${p('text')}`, () => `"${pick(['', 'x ', '= '])}{${ex(pick(['whole', 'number', 'money', 'yesno', 'wholes', 'texts']), vars.filter((v) => v), 0).replace(/^".*/, '1')}}${pick(['', '!'])}"`, () => `${p('text')} + ${p('text')}`, () => `${p('text')} replacing ${pick(['"a"', '" "', '"é"', '"ß"'])} with ${pick(['""', '"-"', '"aa"'])}`, () => `${p('texts')} joined with ${pick(['", "', '""'])}`, () => `the first ${pick(['1', '2', '0', '9'])} of ${p('text')}`, () => `the last ${pick(['1', '2', '9'])} of ${p('text')}`, () => `${p('text')} reversed`, () => `the JSON text of ${p(pick(['whole', 'number', 'text', 'texts', 'yesno']))}`, () => `${p(num())} as text`],
      yesno: [() => { const k = pick(['whole', 'number', 'money']); return `${p(k)} ${pick(['is', 'is not', 'is at least', 'is at most', 'is more than', 'is less than'])} ${p(k)}`; }, () => { const k = pick(['whole', 'money']); return `${p(k)} is between ${lit(k)} and ${lit(k)}`; }, () => `${p('text')} ${pick(['is', 'is not', 'contains', 'starts with', 'ends with'])} ${p('text')}`,
        () => `${maybe('yesno')} ${pick(['and', 'or'])} ${maybe('yesno')}`, () => `${maybe('yesno')} ${pick(['and', 'or'])} ${maybe('yesno')}`, () => `not ${p('yesno')}`, () => `${p('whole')} is in ${p('wholes')}`, () => `${p(pick(['text', 'wholes', 'texts']))} is empty`, () => `${p('text')} is in ${p('texts')}`, () => `x is more than ${pick(WHOLE)} for ${pick(['any', 'every'])} x in ${p('wholes')}`],
      wholes: [() => `${p('wholes')} ${pick(['sorted', 'sorted descending', 'reversed'])}`, () => `x ${pick(['+', '*', '-'])} ${pick(['1', '2', '7'])} for each x in ${p('wholes')} where x is more than ${pick(['0', '-1', '2'])}`, () => `${p('wholes')} where it is ${pick(['more', 'less'])} than ${pick(['1', '7'])}`, () => `items ${pick(['1', '2'])} to ${pick(['2', '3', 'the end'])} of ${p('wholes')}`, () => `${p('wholes')} + ${p('wholes')}`, () => `the length of t for each t in ${p('texts')}`],
      texts: [() => `${p('text')} split at ${pick(['","', '" "', '"a"'])}`, () => `the ${pick(['parts', 'words'])} of ${p('text')}`, () => `${p('texts')} ${pick(['sorted', 'reversed'])}`, () => `the uppercase of t for each t in ${p('texts')}`],
      moneys: [() => `${p('moneys')} ${pick(['sorted', 'reversed'])}`, () => `x * ${pick(['2', '0.5', '3'])} for each x in ${p('moneys')}`],
    };
    return pick(ways[k])();
  }

  const L = [], tests = [], KINDS = Object.keys(KIND);
  L.push('A Parcel has:', '  weight is whole number', '  price is money', '  label is text', '  Never allow a negative weight', '', 'A Shape is one of:', '  Circle with size as number', '  Box with wide as whole number and tall as whole number', '  Dot', '');
  for (let i = 1; i <= functions; i++) {
    const params = Array.from({ length: 1 + int(3) }, (_, j) => ({ n: ['first thing', 'amount', 'other'][j], k: pick(KINDS) })), ret = pick(KINDS), vars = [...params], name = `rule${i}`;
    const at = L.length; L.push(`To ${name} with ${params.map((p) => `${p.n} as ${KIND[p.k]}`).join(' and ')}:`);
    const put = (d, t) => L.push(`${'  '.repeat(d)}${t}`);
    const steps = (d, n) => {
      for (let s = 0; s < n; s++) {
        const way = int(7), depth = 1 + int(3);
        if (way === 0) { put(d, `If ${ex('yesno', vars, depth)}:`); steps(d + 1, 1); if (chance(0.5)) { put(d, 'Otherwise:'); steps(d + 1, 1); } }
        else if (way === 1) put(d, `Give ${ex(ret, vars, depth)} when ${ex('yesno', vars, depth)}`);
        else if (way === 2 && d === 1) { const k = pick(KINDS), v = { n: `kept ${'abcdefgh'[vars.length]}`, k }; put(d, `Set ${v.n} to ${ex(k, vars, depth)}`); vars.push(v); }
        else if (way === 3) { const v = vars.find((x) => x.n.startsWith('kept') && ['whole', 'number', 'money'].includes(x.k)); if (v) { put(d, `For each n in ${simple(ex('wholes', vars, 1))}:`); put(d + 1, v.k === 'money' ? `Increase ${v.n} by $1` : `${pick(['Increase', 'Decrease'])} ${v.n} by n`); if (chance(0.3)) put(d + 1, 'Leave the loop when n is more than 5'); } else put(d, `Give ${ex(ret, vars, depth)} when ${ex('yesno', vars, 1)}`); }
        else if (way === 4) put(d, `Stop "${pick(['no', 'not {amount}', 'über'])}" when ${ex('yesno', vars, 1)}`.replace('{amount}', params.length > 1 ? '{amount}' : 'now'));
        else if (way === 5) { const v = `${'  '.repeat(d)}`; put(d, `Set box to a Parcel with weight ${simple(ex('whole', vars, 1))} and price ${simple(ex('money', vars, 1))} and label ${simple(ex('text', vars, 1))}`); if (chance(0.5)) put(d, `Increase box's price by ${simple(ex('money', vars, 1))}`); void v; put(d, `Give ${({ whole: 'box\'s weight', money: 'box\'s price', text: pick(['box\'s label', '"{box}"']), yesno: 'box is box' })[ret] ?? ex(ret, vars, 1)} when ${ex('yesno', vars, 1)}`); }
        else { put(d, `Set shape to ${pick(['a Circle with size 2.5', `a Box with wide ${pick(WHOLE)} and tall 3`, 'a Dot'])}`); put(d, 'Depending on shape:'); put(d + 1, 'Circle:'); put(d + 2, `Give ${ex(ret, vars, 1)}`); put(d + 1, 'Box:'); put(d + 2, `Give ${ret === 'whole' ? 'shape\'s wide * shape\'s tall' : ex(ret, vars, 1)}`); put(d + 1, 'Dot:'); put(d + 2, `Give ${ex(ret, vars, 1)} when ${ex('yesno', vars, 1)}`); }
      }
    };
    steps(1, 1 + int(4)); put(1, `Give ${ex(ret, vars, 1 + int(4))}`); L.push('');
    // Only functions the checker accepts are kept: what it refuses never reaches a language.
    if (!compileCore(L.join('\n'), { file: 'random.thunder' }).ok) { L.length = at; continue; }
    for (let c = 0; c < calls; c++) tests.push({ name, text: `Test "${name} call ${c + 1}":\n  Set got to ${name} with ${params.map((p) => { const v = lit(p.k); return v.startsWith('-') ? `(${v})` : v; }).join(' and ')}\n  Expect "{got}" to be "?"\n` });
  }
  return { rules: L.join('\n'), tests: tests.filter((t) => compileCore(`${L.join('\n')}\n${t.text}`, { file: 'random.thunder' }).ok) };
}

/** Run a program everywhere. Gives testEverywhere's report. */
export function runRandom(source, { targets } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-random-')), file = join(dir, 'random.thunder');
  try { writeFileSync(file, source); return testEverywhere({ root: null, single: file, cwd: dir, ...(targets ? { targets } : {}), timeout: 240000 }); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The smallest program that still differs in this way: the one function, then fewer of its lines. */
function smaller(p, test, target) {
  const t = p.tests.find((x) => x.text.startsWith(`Test "${test}"`)); if (!t) return null;
  const blocks = p.rules.split(/\n(?=To |A )/), own = blocks.find((b) => b.startsWith(`To ${t.name} `)), data = blocks.filter((b) => b.startsWith('A '));
  const make = (b) => `${[...data, b].join('\n')}\n${t.text}`, differs = (b) => { const src = make(b); if (!compileCore(src, { file: 'random.thunder' }).ok) return false; const r = runRandom(src, { targets: [target] }).targets[0]; return !['agrees', 'not installed'].includes(r.state); };
  let best = own; if (!differs(best)) return make(own);
  for (let again = true, tries = 0; again && tries < 40;) { again = false; const lines = best.split('\n'); for (let i = 1; i < lines.length && tries < 40; i++) { const cut = lines.filter((_, j) => j !== i).join('\n'); if (cut.trim().split('\n').length < 2) continue; tries++; if (differs(cut)) { best = cut; again = true; break; } } }
  return make(best);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
  const seed = Number(arg('seed', Math.floor(Date.now() / 86400000))), rounds = Number(arg('rounds', 1)), targets = arg('targets')?.split(',') ?? Object.keys(PORTABLE), keep = arg('keep', null);
  let bad = 0, open = 0, ran = 0;
  for (let i = 0; i < rounds; i++) {
    const p = randomProgram(seed + i), r = runRandom(`${p.rules}\n${p.tests.map((t) => t.text).join('\n')}`, { targets });
    if (r.problems) { console.log(`seed ${seed + i}: ${r.problems[0].message}`); bad++; continue; }
    ran += p.tests.length; console.log(`seed ${seed + i}: ${p.tests.length} calls; ${r.targets.map((t) => `${t.name} ${t.state}${t.differences ? ` (${t.differences.length})` : ''}`).join(', ')}`);
    for (const t of r.targets) {
      if (t.state === 'agrees') continue; if (t.state === 'not installed') { open++; continue; } bad++;
      if (!t.differences?.length) { console.log(t.why?.split('\n').slice(0, 8).join('\n')); if (keep) { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, `seed-${seed + i}-${t.target}.thunder`), `${p.rules}\n${p.tests.map((x) => x.text).join('\n')}`); } continue; }
      const seen = new Set();
      for (const d of t.differences) { const fn = d.test.split(' ')[0]; if (seen.has(fn)) continue; seen.add(fn); console.log(`  ${d.test}\n    Thunder: ${d.thunder}\n    ${t.name}: ${d.here}`); if (keep) { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, `seed-${seed + i}-${t.target}-${fn}.thunder`), smaller(p, d.test, t.target)); } }
    }
  }
  console.log(bad ? `${ran} calls: at least one language gave another answer.` : `${ran} calls: every language checked gave Thunder's answer${open ? `; ${open} checks did not run (not installed)` : ''}.`);
  process.exitCode = bad ? 1 : open ? 2 : 0;
}
