// Shared by the demos in this folder: which thunder to run, how to run it, and which languages are installed.
//
// By default the demos run the compiler in this repository (compiler/src/cli.mjs). To try an installed or packed
// compiler instead, point THUNDER_CLI at it: a .mjs file is run with this Node, anything else (such as
// node_modules/.bin/thunder) is run as a command.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CLI = process.env.THUNDER_CLI ?? join(HERE, '../../compiler/src/cli.mjs');
const viaNode = /\.[cm]?js$/.test(CLI);

/** Runs thunder with these words in this folder. Gives the exit code and what it printed. */
export function thunder(args, cwd, env = {}) {
  const [cmd, all] = viaNode ? [process.execPath, [CLI, ...args]] : [CLI, args];
  const r = spawnSync(cmd, all, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`Could not run ${CLI}: ${r.error.message}`);
  return { status: r.status, out: r.stdout, err: r.stderr, all: `${r.stdout}${r.stderr}` };
}

/** True when this command runs here (for example `has('cargo')`). */
export const has = (cmd, ...args) => {
  const r = spawnSync(cmd, args.length ? args : ['--version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
};
// Thunder needs Python 3.10 or newer (or the one THUNDER_PYTHON names).
const NEW_ENOUGH = ['-c', 'import sys; sys.exit(sys.version_info < (3, 10))'];
export const hasPython = () => [process.env.THUNDER_PYTHON, 'python3', 'python'].some((p) => p && has(p, ...NEW_ENOUGH));

/** The first line `thunder --version` prints, and where that thunder is. */
export const whichThunder = () => `${thunder(['--version']).out.split('\n')[0]}\n  from ${CLI}`;

export const indent = (text, by = '    ') => text.replace(/\s+$/, '').split('\n').map((l) => (l ? by + l : l)).join('\n');

/** The same rule with only the first three promises and the first three tests: the fourth promise and the edge
 * tests taken out. (compiler/test/demos.test.mjs checks that this is the copy kept in the compiler's tests.) */
export function oneWay(strong) {
  const lines = strong.split('\n'), at = lines.findIndex((l) => l.includes('"every eligible refund is approved"'));
  lines.splice(at, 2);
  const text = lines.join('\n'), cut = text.indexOf('\n# The first two promises');
  return `${text.slice(0, cut).replace(/\n+$/, '')}\n`;
}

// What examples/expense-journal/journal.thunder should do on one run, worked out here without the compiler, so each
// target's answer and file can be checked against it. Money is counted in whole cents.
const SEED = [['Café au lait', '3.80', '2026-12-01', 'food'], ['東京 train pass', '41.25', '2026-12-02', 'travel'], ['Groceries — weekly', '62.17', '2026-12-03', 'food']];
export const toCents = (text) => { const [whole, frac = ''] = text.replace(/,/g, '').split('.'); return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2)); };
export const money = (c) => `$${(c / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(c % 100n).toString().padStart(2, '0')}`;
const daysAfter = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const expense = (description, amount, spent_on, category, note = null) => ({ description, amount, spent_on, category, note });

/** The entries before a run → what the run prints and the entries it saves. */
export function journalRun(before) {
  const after = before.map((e) => ({ ...e }));
  if (after.length === 0) after.push(...SEED.map((s) => expense(...s)));
  const run = after.length - 2;
  after.push(expense(`Lunch ${run}`, '12.35', daysAfter('2026-12-03', run), 'food'));
  if (after[0].note === null) after[0].note = 'paid in cash';
  const food = after.filter((e) => e.category === 'food'), sum = (list) => list.reduce((t, e) => t + toCents(e.amount), 0n), latest = after.at(-1);
  const says = [`${after.length} expenses, ${food.length} for food`, `Food: ${money(sum(food))}`, `All: ${money(sum(after))}`, `Latest: ${latest.description} on ${latest.spent_on}`, `First note: ${after[0].note}`];
  return { says: `${says.join('\n')}\n`, after, bytes: `${JSON.stringify(after, null, 2)}\n` };
}

/** How each target is asked for: the words after `thunder run journal.thunder`, and whether it can run here. */
export const JOURNAL_WAYS = {
  python: { name: 'Python', args: ['--target', 'python'], here: () => hasPython() },
  typescript: { name: 'TypeScript', args: ['--target', 'typescript'], here: () => true },
  go: { name: 'Go', args: ['--target', 'go'], here: () => has('go', 'version') },
  rust: { name: 'Rust', args: ['--target', 'rust'], here: () => has('cargo') },
  engine: { name: 'the Thunder engine', args: ['--engine', 'thunder'], here: () => true },
};
