// The release check itself (scripts/release-matrix.mjs, run in full by hand and in its own workflow): that it passes here,
// says what it could not check, and can fail. And rounding said after the value, which its program uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTarget, runner } from '../scripts/release-matrix.mjs';
import { compileCore } from '../src/core/index.mjs';
import { runInProcess } from '../src/core/engine.mjs';

const run = runner(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs'));

test('TypeScript: an old build, a wrong answer, and files changed, renamed, and removed', { timeout: 120000 }, () => {
  const r = checkTarget(run, 'typescript', { slow: false }); assert.deepEqual(r.filter((x) => x.state !== 'passed'), []); assert.equal(r.length, 4);
});

test('a language that is not installed is missing, and a wrong result is a failure', () => {
  assert.deepEqual(checkTarget(() => ({ status: 2, text: 'Running Rust needs the Rust toolchain (rustc and cargo): install it.' }), 'rust').map((x) => x.state), ['missing']);
  const lies = checkTarget((args, cwd) => (args[0] === 'run' ? { status: 0, text: 'ça va 👍 few $0.03 9223372036854775808' } : run(args, cwd)), 'python', { slow: false });
  if (lies[0].state !== 'missing') assert.ok(lies.some((x) => x.state === 'failed'));
});

test('"rounded to 2 places" after a value is "round … to 2 places"; names that end in "rounded" still work', () => {
  const says = (line) => { const r = compileCore(`${line}\n`, { file: 'a.thunder' }); assert.deepEqual(r.diagnostics, [], line); return runInProcess({ entry: r }).stdout.trim(); };
  assert.equal(says('say $100 / 3 rounded to 2 places'), '$33.33'); assert.equal(says('say 2.345 rounded to 1 decimal place + 1'), '3.3'); assert.equal(says('say $1.50 * 7% rounded to cents'), says('say round ($1.50 * 7%) to 2 places'));
  assert.equal(says('Set total rounded to 5\nsay total rounded'), '5'); assert.equal(says('say 7 / 2 rounded up'), '4');
});
