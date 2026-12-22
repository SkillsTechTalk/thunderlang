// tools/pilot: an app's rule beside the same rule in Thunder. It has to be able to say no.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as module from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), skip = module.registerHooks ? false : 'needs Node 22.15';
const pilot = async (change, options = {}) => {
  const { runPilot } = await import('../../tools/pilot/pilot.mjs'), d = mkdtempSync(join(tmpdir(), 'thunder-pilot-test-'));
  try {
    cpSync(join(ROOT, 'examples/adoption/move-a-rule'), d, { recursive: true, filter: (f) => !/generated|__pycache__/.test(f) });
    change?.((f, a, b) => { const t = readFileSync(join(d, f), 'utf8'); assert.ok(t.includes(a), a); writeFileSync(join(d, f), t.replace(a, () => b)); });
    return await runPilot(d, { random: 4000, fast: true, ...options });
  } finally { rmSync(d, { recursive: true, force: true }); }
};

test('the same rule twice: nothing different, the defect is caught at its smallest, a harmless change is not flagged', { skip }, async () => {
  const r = await pilot();
  assert.deepEqual([r.cases.oldWrong, r.cases.thunderWrong, r.random.different, r.harmless.flagged, r.repaired, r.rollback.oldAnswersUnchanged], [[], [], [], null, true, true]);
  assert.deepEqual(r.defect.caught.smallest, { input: { cents: 5000, member: false }, expected: { fee: 0 }, got: { fee: 495 } }); assert.equal(r.defect.line, 5);
  assert.equal(r.status, 'incomplete', 'the six languages were not run, so it is not ready');
});
test('it says no: a wrong rule, an app that differs from the written rule, a defect nobody notices, a "harmless" change that is not', { skip }, async () => {
  const wrong = await pilot((edit) => edit('delivery rule.thunder', 'Give $4.95', 'Give $4.96'));
  assert.equal(wrong.status, 'not ready'); assert.ok(wrong.cases.thunderWrong.length && wrong.random.different.length);
  const app = await pilot((edit) => { edit('deliveryOld.ts', '>= 5000', '> 5000'); edit('pilot.mjs', 'pick.whole(0, 10000)', 'pick.whole(0, 4000)'); });
  assert.deepEqual(app.cases.oldWrong.map((c) => c.id), ['fifty dollars']); assert.match(app.status, /a person must decide/);
  const missed = await pilot((edit) => edit('pilot.mjs', "find: 'at least $50', replace: 'more than $50'", "find: 'less than $0', replace: 'less than $0.00'"));
  assert.equal(missed.defect.caught, null); assert.equal(missed.status, 'not ready');
  const loud = await pilot((edit) => edit('pilot.mjs', "replace: 'total is at least $50 or member'", "replace: 'total is at least $60 or member'"));
  assert.ok(loud.harmless.flagged); assert.equal(loud.status, 'not ready');
});
test('a difference with a known cause is counted and shown, hides no other, and is never "ready"', { skip }, async () => {
  const held = "export const undecided = { why: 'Who pays at exactly $50?', when: ({ cents }) => cents === 5000 };\nexport const random ="; const differ = (edit) => { edit('deliveryOld.ts', '>= 5000', '> 5000'); edit('pilot.mjs', 'pick.whole(0, 10000)', 'pick.whole(4995, 5005)'); edit('pilot.mjs', 'export const random =', held); };
  const r = await pilot(differ); assert.deepEqual(r.random.different, []); assert.ok(r.random.undecided.different > 0 && r.random.undecided.notCompared >= r.random.undecided.different); assert.match(r.status, /a person must decide/);
  const more = await pilot((edit) => { differ(edit); edit('delivery rule.thunder', 'Give $4.95', 'Give $4.96'); }); assert.ok(more.random.different.length); assert.equal(more.status, 'not ready');
});
