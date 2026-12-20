// ThunderBench's verdict: the same with --json and without, and nothing that did not run can pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from '../../thunderbench/checks.mjs';
import { findPython } from '../src/core/project.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../../thunderbench'), required = JSON.parse(readFileSync(join(DIR, 'required.json'), 'utf8'));
const good = () => {
  const six = Object.fromEntries(required.targets.map((t) => [t, { agrees: 1, of: 1, states: ['agrees'] }])), all = { found: { n: 1, of: 1, percent: 100 }, falseAlarms: { n: 0, of: 1, percent: 0 }, missed: [], alarms: [] };
  return { pairs: { ran: true, programs: [{ questions: [{ ask: 'a', ok: true }] }] }, honesty: { ran: true, cases: [{ name: 'a', marked: true }] }, roundTrip: { ran: true, picked: { functions: 1, same: 1 }, made: null }, targets: { ran: true, engines: ['Thunder engine', 'Python'], results: [{ file: 'a', same: true }] }, six: { ran: true, programs: [{}], targets: six }, review: { ran: true, cases: [{ labelTrue: true }], all }, claims: { ran: true, cases: [{ id: 'a', got: 'proven', want: 'proven' }], falseProofs: [], unreplayed: [] }, rewrites: { ran: true, accepted: { n: 1, of: 1 }, refused: { n: 1, of: 1 }, faults: [{ refused: true }] } };
};
const after = (f) => { const r = good(); f(r); const v = verdict(r, required); return [v.status, v.exit]; };

test('pass, fail, and incomplete: a failure wins, a gap is never a pass', () => {
  assert.deepEqual(after(() => {}), ['pass', 0]);
  for (const [what, f] of Object.entries({
    'a question answered differently': (r) => { r.pairs.programs[0].questions[0].ok = false; },
    'a silent guess': (r) => { r.honesty.cases[0] = { name: 'a', marked: false, same: { ok: false } }; },
    'one language differs': (r) => { r.six.targets.csharp.states = ['agrees', 'differs']; },
    'a false proof': (r) => { r.claims.falseProofs = ['a']; },
    'a wrong rewrite let through': (r) => { r.rewrites.faults = [{ id: 'x', refused: false }]; },
    'too many false alarms': (r) => { r.review.all.falseAlarms = { n: 1, of: 10, percent: 10 }; },
    'a failure and a gap': (r) => { r.claims = { ran: false, reason: 'no Z3' }; r.pairs.programs[0].questions[0].ok = false; },
  })) assert.deepEqual(after(f), ['fail', 1], what);
  for (const [what, f] of Object.entries({
    'no solver': (r) => { r.claims = { ran: false, reason: 'no Z3' }; },
    'a track that is not there': (r) => { delete r.review; },
    'a language that is not installed': (r) => { r.six.targets.go.states = ['not installed']; },
    'only one engine': (r) => { r.targets.engines = ['Thunder engine']; },
    'nothing selected': (r) => { r.pairs.programs = []; },
    'no cases of one kind': (r) => { r.review.all.falseAlarms = { n: 0, of: 0, percent: null }; },
  })) assert.deepEqual(after(f), ['incomplete', 2], what);
  assert.equal(verdict(good(), { ...required, tracks: [] }).status, 'incomplete', 'requiring nothing proves nothing');
});

test('--strict --json exits as the verdict in it says; an option it does not know is refused', { skip: findPython().error ?? false, timeout: 300000 }, () => {
  const run = (...a) => spawnSync(process.execPath, [join(DIR, 'run.mjs'), ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const r = run('--strict', '--quick', '--json'), j = JSON.parse(r.stdout); assert.equal(r.status, j.verdict.exit); assert.deepEqual(j.verdict.failures, []); assert.equal(j.verdict.status, 'incomplete'); assert.ok(j.verdict.gaps.some((g) => /^six: left out/.test(g)));
  assert.match(j.fixtures, /^[0-9a-f]{64}$/); assert.equal(run('--srtict').status, 2);
});
