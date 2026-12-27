// compiler/scripts/coverage-matrix.mjs: construct x backend, worked out by the compiler. Only the quick form runs here
// (what the compiler accepts and checks); --run and --prove need the other languages and Z3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKENDS, CONSTRUCTS, SCHEMA, coverageMatrix, matrixMarkdown } from '../scripts/coverage-matrix.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../scripts/coverage-matrix.mjs');
const m = coverageMatrix();
const cell = (construct, backend) => m.rows.find((r) => r.construct === construct).cells[backend];

test('one row for every construct, one cell for every backend and dimension', () => {
  assert.equal(m.schema, SCHEMA);
  assert.equal(m.rows.length, CONSTRUCTS.length);
  for (const r of m.rows) for (const b of BACKENDS) for (const dim of ['execution', 'checks', 'proof']) assert.ok(r.cells[b.key][dim]?.status, `${r.construct}, ${b.key}, ${dim}`);
});

test('a stored list on Java and C# is refused with TC410, and counted as unsupported for execution and checks', () => {
  for (const b of ['java', 'csharp']) {
    const c = cell('stored-lists', b);
    assert.equal(c.execution.status, 'refused');
    assert.equal(c.execution.code, 'TC410');
    assert.match(c.execution.note, /saved data works only on Python, TypeScript, Go, Rust, and the Thunder engine/);
    assert.equal(c.checks.status, 'unsupported');
  }
  for (const b of ['engine', 'python', 'typescript', 'go', 'rust']) assert.equal(cell('stored-lists', b).execution.status, 'builds', b);
  assert.equal(cell('http', 'go').execution.code, 'TC411');
  assert.equal(cell('python-modules', 'typescript').execution.code, 'TC405');
});

test('unsupported cells are in the denominator', () => {
  const cells = m.rows.length * BACKENDS.length, s = m.summary.execution;
  assert.equal(s.cells, cells);
  assert.equal(Object.values(s.by).reduce((a, b) => a + b, 0), cells);
  assert.ok(s.by.refused >= 12, JSON.stringify(s.by));
  assert.equal(s.supported, cells - s.by.refused - (s.by.fails ?? 0));
  // Without --prove nothing is counted as proved: every proof cell is "not run", and the total is 0.
  assert.equal(m.summary.proof.supported, 0);
  assert.equal(m.summary.proof.by['not run'], cells);
});

test('every wrong use is refused with a code before any code is written', () => {
  for (const r of m.rows) assert.equal(cell(r.construct, 'python').checks.status, 'checked', `${r.construct}: ${cell(r.construct, 'python').checks.note}`);
  assert.equal(cell('stored-lists', 'python').checks.code, 'TC306');
  assert.equal(cell('one-of', 'python').checks.code, 'TC215');
});

test('the Markdown has the three tables and the reasons, and the script writes both files', { timeout: 120000 }, () => {
  const md = matrixMarkdown(m);
  for (const h of ['## Execution', '## Type and effect checks', '## Proof', '## Not supported, and why']) assert.match(md, new RegExp(h));
  assert.match(md, /\| Saved data \(stored lists\) \| ◐ builds \| ◐ builds \| ◐ builds \| ✘ refused TC410 \| ✘ refused TC410 \| ◐ builds \| ◐ builds \|/);
  assert.match(md, /- Saved data \(stored lists\), Java: refused \(TC410\)\./);
  const dir = mkdtempSync(join(tmpdir(), 'thunder-coverage-test-'));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--only', 'stored-lists,money', '--json', join(dir, 'm.json'), '--md', join(dir, 'm.md')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(readFileSync(join(dir, 'm.json'), 'utf8'));
    assert.deepEqual(j.rows.map((x) => x.construct), ['money', 'stored-lists']);
    assert.equal(j.summary.execution.cells, 14);
    assert.equal(j.summary.execution.supported, 12);
    assert.match(readFileSync(join(dir, 'm.md'), 'utf8'), /Total: 12 of 14 cells \(85\.7%\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the matrix kept in docs/ has the same rows and the same refusals as the compiler gives now', () => {
  const kept = JSON.parse(readFileSync(join(dirname(SCRIPT), '../../docs/coverage-matrix.json'), 'utf8'));
  assert.equal(kept.schema, SCHEMA);
  assert.deepEqual(kept.rows.map((r) => r.construct), m.rows.map((r) => r.construct), 'regenerate: node compiler/scripts/coverage-matrix.mjs --run --prove --json docs/coverage-matrix.json --md docs/coverage-matrix.md');
  const refused = (mx) => mx.rows.flatMap((r) => BACKENDS.filter((b) => r.cells[b.key].execution.status === 'refused').map((b) => `${r.construct} ${b.key} ${r.cells[b.key].execution.code}`));
  assert.deepEqual(refused(kept), refused(m), 'regenerate docs/coverage-matrix.json: what the compiler refuses has changed');
});
