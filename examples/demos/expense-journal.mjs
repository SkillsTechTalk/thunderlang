#!/usr/bin/env node
// The expense journal (examples/expense-journal) kept in one file while it moves between languages: one language
// writes the journal, the program stops, and another language starts, reads it back, adds to it, filters it, and
// totals it. Each run's answer and the saved file are checked against the same journal worked out here without the
// compiler, to the cent and byte for byte.
//
//   node examples/demos/expense-journal.mjs            Python, Rust, Go, TypeScript, the Thunder engine, then Python again
//   node examples/demos/expense-journal.mjs --quick    the Thunder engine and TypeScript only (needs nothing but Node)
//
// A language that is not installed is skipped and named. It works in a temporary folder and changes nothing else.
// Exit code 0: every run that could run gave the expected answer and file, and at least two languages took turns.
// 1: one did not, and the demo says which.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOURNAL_WAYS, indent, journalRun, thunder, whichThunder } from './thunder.mjs';

const cap = (t) => t[0].toUpperCase() + t.slice(1);

const HERE = dirname(fileURLToPath(import.meta.url));
const quick = process.argv.includes('--quick');
const order = quick ? ['engine', 'typescript', 'engine'] : ['python', 'rust', 'go', 'typescript', 'engine', 'python'];

const dir = mkdtempSync(join(tmpdir(), 'thunder-journal-demo-')), file = join(dir, 'data', 'expenses.json');
const problems = [], skipped = new Set(), ran = new Set();
const read = () => { try { return readFileSync(file, 'utf8'); } catch { return null; } };
try {
  console.log(`Using ${whichThunder()}`);
  cpSync(join(HERE, '../expense-journal'), dir, { recursive: true, filter: (f) => !/[\\/](data|generated)([\\/]|$)/.test(f) });
  console.log('In a temporary folder: a copy of examples/expense-journal, with no data/expenses.json yet.');
  let n = 0;
  for (const way of order) {
    const w = JOURNAL_WAYS[way];
    if (!w.here()) { if (!skipped.has(way)) console.log(`\n(${w.name} is not installed here${way === 'python' ? ' (it needs 3.10 or newer)' : ''}, so it is skipped.)`); skipped.add(way); continue; }
    const before = read(), want = journalRun(before === null ? [] : JSON.parse(before));
    const args = ['run', 'journal.thunder', ...w.args], r = thunder(args, dir);
    const title = before === null ? `${cap(w.name)} starts the journal.` : `The program stops. ${cap(w.name)} starts, reads the file the last run saved, and adds one more.`;
    console.log(`\n${++n}. ${title}\n   $ thunder ${args.join(' ')}\n${indent(r.all, '     ')}`);
    const after = read(), wrong = [];
    if (r.status !== 0) wrong.push(`exit code ${r.status}, not 0`);
    if (r.out !== want.says) wrong.push(`it printed something else; expected:\n${indent(want.says, '       ')}`);
    if (after !== want.bytes) wrong.push('the saved file is not the journal expected, byte for byte');
    if (wrong.length) { problems.push(...wrong.map((x) => `run ${n} (${w.name}): ${x}`)); console.log(`   ✘ ${wrong.join('\n   ✘ ')}`); continue; }
    ran.add(way);
    const count = want.after.length;
    console.log(`   ✔ the expected answer, to the cent, and the expected file: ${count} expenses${before === null ? ', three to start with and a lunch' : `, the ${count - 1} it read and one new lunch`}`);
  }
  const saved = read();
  if (saved !== null) console.log(`\nThe file after the last run (first expense, last expense):\n${indent(saved.split('\n').slice(0, 8).join('\n'), '  ')}\n  ...\n${indent(saved.split('\n').slice(-9).join('\n'), '  ')}`);
} finally { rmSync(dir, { recursive: true, force: true }); }

if (ran.size < 2) problems.push(`only ${ran.size} language could run here, so nothing moved between languages`);
if (problems.length) { console.log(`\n✘ ${problems.length} result(s) were not as expected:\n${problems.map((p) => `  ${p}`).join('\n')}`); process.exit(1); }
console.log(`\n✔ ${[...ran].map((w) => JOURNAL_WAYS[w].name).join(', ')} took turns on one file; every run read what the last one saved.${skipped.size ? ` Not available here, so not shown: ${[...skipped].map((w) => JOURNAL_WAYS[w].name).join(', ')}.` : ''}`);
