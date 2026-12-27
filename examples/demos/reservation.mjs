#!/usr/bin/env node
// The reservation service (examples/reservation) answering one request per run, with the languages taking turns: each
// run is a fresh process that reads the saved holds and stock, answers the one new request, saves, and stops. So a
// retry is always a retry after a restart, and often in another language. Every reply, the saved stock, and the keys
// that hold stock are checked against examples/demos/reservation-model.mjs, worked out without the compiler.
//
//   node examples/demos/reservation.mjs            Python, Rust, Go, TypeScript, and the Thunder engine take turns
//   node examples/demos/reservation.mjs --quick    the Thunder engine and TypeScript only (needs nothing but Node)
//
// Then: a run that stops with a problem saves nothing, and the rule with one comparison changed fails its tests with
// a message Thunder writes from the failed run. A language that is not installed is skipped and named. It works in
// temporary folders and changes nothing else. Exit code 0: every step gave the expected result; 1: one did not.
//
// "At the same time" is modeled as the two orders the requests can come in, each run on its own: a run answers its
// requests one at a time, and two runs at the same time on the same files are not tried here.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOURNAL_WAYS, has, indent, thunder, whichThunder } from './thunder.mjs';
import { ONE_ITEM, TWO_ITEMS, replay, requestRecord, rowText, saysFor } from './reservation-model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), EXAMPLE = join(HERE, '../reservation');
const quick = process.argv.includes('--quick');
const wanted = quick ? ['engine', 'typescript'] : ['python', 'rust', 'go', 'typescript', 'engine'];
const skipped = wanted.filter((w) => !JOURNAL_WAYS[w].here()), ways = wanted.filter((w) => !skipped.includes(w));
const problems = [], ran = new Set();
const fresh = (folder) => {
  const dir = mkdtempSync(join(tmpdir(), `thunder-reservation-${folder}-`));
  cpSync(join(EXAMPLE, folder), dir, { recursive: true, filter: (f) => !/[\\/](data|generated)([\\/]|$)/.test(f) });
  mkdirSync(join(dir, 'data'));
  return dir;
};
const readJson = (dir, name) => { const f = join(dir, 'data', name); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; };
const snapshot = (dir, names) => names.map((n) => { const f = join(dir, 'data', n); return existsSync(f) ? readFileSync(f, 'utf8') : null; });
const words = ([action, key, ...q]) => `${action} ${key}${q.length ? ` ${q.join(' ')}` : ''}`;

console.log(`Using ${whichThunder()}`);
if (skipped.length) console.log(`Not installed here, so skipped: ${skipped.map((w) => JOURNAL_WAYS[w].name).join(', ')}.`);
console.log(`Each request is one run: ${ways.map((w) => JOURNAL_WAYS[w].name).join(', ')} take turns, and every run starts fresh from the saved files.`);

// 1. Every request of every order, one run each.
let step = 0;
for (const program of [ONE_ITEM, TWO_ITEMS]) {
  const items = program.opening.length, stockFile = items === 1 ? 'stock.json' : 'items.json';
  for (const order of program.orders) {
    const dir = fresh(program.folder), requests = program.requests(order), rows = replay(program.opening, requests);
    console.log(`\n${++step}. examples/reservation/${program.folder}, from ${program.opening.join(' and ')} units, ${order} first:`);
    try {
      rows.forEach((row, i) => {
        const way = ways[i % ways.length], w = JOURNAL_WAYS[way];
        writeFileSync(join(dir, 'data', 'requests.json'), `${JSON.stringify([...readJson(dir, 'requests.json'), requestRecord(row[0])], null, 2)}\n`);
        const r = thunder(['run', 'reservation.thunder', ...w.args], dir), wrong = [];
        if (r.status !== 0) wrong.push(`exit code ${r.status}, not 0:\n${indent(r.all, '       ')}`);
        else if (r.out !== `${saysFor(row)}\n`) wrong.push(`it said ${JSON.stringify(r.out.trim())}, not ${JSON.stringify(saysFor(row))}`);
        const saved = readJson(dir, 'requests.json'), stock = readJson(dir, stockFile).map((s) => s.left), holds = readJson(dir, 'holds.json');
        const holding = holds.filter((h) => (items === 1 ? h.reply === 'accepted' : h.active)).map((h) => h.key).sort();
        if (saved.at(-1)?.reply !== row[1]) wrong.push(`the saved reply is ${JSON.stringify(saved.at(-1)?.reply)}, not "${row[1]}"`);
        if (JSON.stringify(stock) !== JSON.stringify(row[2])) wrong.push(`the saved stock is ${stock.join(' and ')}, not ${row[2].join(' and ')}`);
        if (JSON.stringify(holding) !== JSON.stringify(row[3])) wrong.push(`the saved holds are ${holding.join(', ') || 'none'}, not ${row[3].join(', ') || 'none'}`);
        program.opening.forEach((open, j) => {
          const held = holds.filter((h) => (items === 1 ? h.reply === 'accepted' : h.active)).reduce((t, h) => t + (items === 1 ? h.quantity : [h.first, h.second][j]), 0);
          if (stock[j] + held !== open) wrong.push(`item ${j + 1}: ${stock[j]} left and ${held} held is not ${open}`);
        });
        console.log(`   ${String(i + 1).padStart(2)}. ${w.name.padEnd(18)} ${words(row[0]).padEnd(16)} → ${rowText(row)}  ${wrong.length ? '✘' : '✔'}`);
        if (wrong.length) { problems.push(...wrong.map((x) => `${program.folder}, ${order} first, request ${i + 1} (${w.name}): ${x}`)); console.log(`       ✘ ${wrong.join('\n       ✘ ')}`); }
        else ran.add(way);
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

// 2. A run that stops with a problem saves nothing: not the stock, not the holds, not the replies before it.
{
  const dir = fresh(TWO_ITEMS.folder), files = ['items.json', 'holds.json', 'requests.json'];
  console.log(`\n${++step}. A run that stops with a problem saves nothing.`);
  try {
    writeFileSync(join(dir, 'data', 'requests.json'), `${JSON.stringify([requestRecord(['reserve', 'X', 4, 2])], null, 2)}\n`);
    const first = thunder(['run', 'reservation.thunder', ...JOURNAL_WAYS[ways[0]].args], dir);
    const queued = [...readJson(dir, 'requests.json'), requestRecord(['reserve', 'Q', 1, 1]), { ...requestRecord(['cancel', 'X']), action: 'hold' }];
    writeFileSync(join(dir, 'data', 'requests.json'), `${JSON.stringify(queued, null, 2)}\n`);
    const before = snapshot(dir, files), r = thunder(['run', 'reservation.thunder', ...JOURNAL_WAYS[ways[0]].args], dir), after = snapshot(dir, files);
    console.log(`   Saved: X holds 4 and 2. Waiting: Q wants 1 and 1, then a request to "hold" X, which is not a request.\n   $ thunder run reservation.thunder ${JOURNAL_WAYS[ways[0]].args.join(' ')}\n${indent(r.all, '     ')}`);
    const wrong = [];
    if (first.status !== 0) wrong.push(`the first run failed:\n${indent(first.all, '       ')}`);
    if (r.status === 0) wrong.push('the run did not stop');
    if (!/A request is reserve or cancel, not hold\./.test(r.all)) wrong.push('it did not say why it stopped');
    if (JSON.stringify(before) !== JSON.stringify(after)) wrong.push('a saved file changed');
    // The request that is not one is taken out; the next run answers Q as new, from the stock that was saved.
    writeFileSync(join(dir, 'data', 'requests.json'), `${JSON.stringify(queued.slice(0, -1), null, 2)}\n`);
    const again = thunder(['run', 'reservation.thunder', ...JOURNAL_WAYS[ways.at(-1)].args], dir);
    const want = rowText(replay(TWO_ITEMS.opening, [['reserve', 'X', 4, 2], ['reserve', 'Q', 1, 1]]).at(-1));
    if (again.status !== 0 || again.out !== `reserve Q: ${want}\n`) wrong.push(`asked again, Q was not answered as new: ${again.all.trim()}`);
    else if (readJson(dir, 'requests.json').at(-1)?.reply !== 'accepted') wrong.push('asked again, the reply for Q was not saved');
    if (wrong.length) { problems.push(...wrong.map((x) => `the stopped run: ${x}`)); console.log(`   ✘ ${wrong.join('\n   ✘ ')}`); }
    else console.log(`   ✔ It stopped, and every saved file is byte for byte what it was: Q took nothing, and no reply was saved.\n     It printed a reply for Q before it stopped, and that reply was never kept: the answer is the reply saved in\n     data/requests.json, never a line a run printed. With the bad request taken out, the next run (${JOURNAL_WAYS[ways.at(-1)].name})\n     answered Q as new: ${rowText(replay(TWO_ITEMS.opening, [['reserve', 'X', 4, 2], ['reserve', 'Q', 1, 1]]).at(-1))}.`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// 3. One comparison changed in the rule: the failure is written by Thunder from the failed run, not by this script.
{
  const dir = fresh(ONE_ITEM.folder), file = join(dir, 'reservation.thunder');
  const right = '  Give requested is more than 0 and requested is at most available\n';
  const changed = '  Give requested is more than 0 and requested is less than available\n';
  console.log(`\n${++step}. The rule with one comparison changed.\n   - ${right.trim()}\n   + ${changed.trim()}`);
  try {
    const text = readFileSync(file, 'utf8');
    if (!text.includes(right)) throw new Error('the rule line is not in examples/reservation/one-item/reservation.thunder');
    writeFileSync(file, text.replace(right, changed));
    const r = thunder(['test', 'reservation.thunder', '--engine', 'thunder'], dir);
    console.log(`   $ thunder test reservation.thunder --engine thunder\n${indent(r.all, '     ')}`);
    const wrong = [];
    if (r.status !== 1) wrong.push(`exit code ${r.status}, not 1`);
    if (!/Expect try reserve with "E" and 2 to be "accepted; left 0", but it was declined; left 2\./.test(r.out)) wrong.push('the failed test does not show what was expected and what came instead');
    if (!/when requested is 2 and available is 2, can reserve gives no\./.test(r.out)) wrong.push('the broken promise does not name the input that broke it');
    if (has('z3', '--version')) {
      const z3 = thunder(['prove', 'reservation.thunder', '--solver', 'z3'], dir);
      console.log(`   $ thunder prove reservation.thunder --solver z3   (only the line that broke)\n${indent(z3.out.split('\n').filter((l, i, all) => /✘ Violated/.test(l) || /✘ Violated/.test(all[i - 1] ?? '') || /✘ Violated/.test(all[i - 2] ?? '')).join('\n'), '     ')}`);
      if (z3.status !== 1 || !/✘ Violated {4}CAN-RESERVE-3/.test(z3.out)) wrong.push('thunder prove did not find the broken promise');
    } else console.log('   (Z3 is not installed here, so thunder prove is not shown.)');
    if (wrong.length) { problems.push(...wrong.map((x) => `the changed rule: ${x}`)); console.log(`   ✘ ${wrong.join('\n   ✘ ')}`); }
    else console.log('   ✔ The tests fail where the stock is exactly enough, and say which promise broke, for which input.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (ways.length < 2 && !quick) problems.push(`only ${ways.length} language could run here, so no retry moved between languages`);
if (problems.length) { console.log(`\n✘ ${problems.length} result(s) were not as expected:\n${problems.map((p) => `  ${p}`).join('\n')}`); process.exit(1); }
console.log(`\n✔ Every step gave the expected result. ${[...ran].map((w) => JOURNAL_WAYS[w].name).join(', ')} took turns, one request per run; no retry took stock twice.`);
