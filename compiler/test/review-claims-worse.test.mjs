// A claim that was already broken can be broken further. The cases a change newly breaks are that change's doing.
//
//   the claim: refunds are approved only up to 100
//
//   before 100, after 1000    101 to 1000 are newly approved            blocks
//   before 101, after 1000    101 was wrong already; 102 to 1000 are new blocks
//   before 101, after 101     nothing new                               shown, not blocked
//   before 1000, after 101    fewer wrong than before                   shown, not blocked
//   before 101, after 100     mended                                    said
//
// What is said, the item, `blocked`, the summary line, and the command's exit status all come from one decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { thunderReview, renderReview } from '../src/review.mjs';
import { reviewClaims, brokenOnBothSides } from '../src/review-claims.mjs';
import { coreChanges } from '../src/core-changes.mjs';
import { readClaims } from '../src/claims.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.mjs');
const RULE = (limit, note = '') => `${note}To refund with amount as whole number:\n  Give "approve" when amount is at most ${limit}\n  Give "review"\n`;
const CLAIMS = (enforce = 'block', more = {}) => JSON.stringify({ schema: 'thunder-claims-v1', rule: { name: 'refund', version: '1', file: 'refund.thunder' },
  claims: [{ id: 'MAX', says: 'Refunds at most 100', when: 'answer is "approve"', then: 'amount is at most 100', enforce, ...more }] });
const files = (rule, claims = CLAIMS()) => [{ path: 'refund.thunder', source: rule }, ...(claims == null ? [] : [{ path: 'refund.claims.json', source: claims }])];
const review = (before, after) => thunderReview(before, after, { claims: reviewClaims, core: coreChanges });
const claimItems = (r) => r.items.filter((x) => /^claim-/.test(x.kind));
const amounts = (examples) => examples.map((e) => e.values.amount);

/** Everything that says "blocked" in one review says the same. */
function oneDecision(r, what) {
  const blocking = claimItems(r).filter((x) => x.blocks);
  assert.equal(r.blocked, blocking.length > 0, `${what}: blocked and the items`);
  assert.equal(/Blocked by a claim\.$/.test(r.says), r.blocked, `${what}: the summary line`);
  assert.equal(r.claims.some((c) => c.blocks), r.blocked, `${what}: the list of claims`);
  for (const x of claimItems(r)) assert.equal(/This claim blocks the change|It still blocks here/.test(x.says), !!x.blocks, `${what}: ${x.says}`);
  for (const x of blocking) assert.equal(x.severity, 'risk', what);
  assert.equal(/Blocked by a claim\./.test(renderReview(r)), r.blocked, `${what}: the Markdown`);
  return r;
}

test('a claim that held and is now broken blocks, as before', () => {
  const r = oneDecision(review(files(RULE(100)), files(RULE(1000))), '100 to 1000');
  assert.equal(r.blocked, true);
  const [x] = claimItems(r);
  assert.deepEqual([x.kind, x.severity], ['claim-broken', 'risk']);
  assert.match(x.says, /^"Refunds at most 100" no longer holds: when amount is 101, it gives approve \(was review\)\./);
  assert.deepEqual([r.claims[0].before, r.claims[0].evidenceLevel, r.claims[0].change], ['tested', 'violated', 'broken']);
});

test('already broken at 101, now approved up to 1000: the new cases block, each replayed on the rule from before', () => {
  const r = oneDecision(review(files(RULE(101)), files(RULE(1000))), '101 to 1000');
  assert.equal(r.blocked, true);
  const [x] = claimItems(r);
  assert.deepEqual([x.kind, x.severity, x.blocks], ['claim-broken', 'risk', true]);
  assert.match(x.says, /^"Refunds at most 100" was already broken before this change, and this change breaks it in more cases: when amount is \d+, it gives approve \(was review\)\./);
  assert.match(x.says, /1 case tried was already broken before, and still is\./);
  // Every example is one this change broke: over 101 (so the rule from before said review) and approved now.
  assert.ok(x.evidence.examples.length >= 1);
  for (const e of x.evidence.examples) {
    assert.ok(e.values.amount > 101 && e.values.amount <= 1000, JSON.stringify(e));
    assert.deepEqual([e.before, e.answer], ['review', 'approve']);
  }
  assert.ok(!amounts(x.evidence.examples).includes(101), '101 was wrong already: it is not this change');
  assert.ok(amounts(x.evidence.examples).includes(102) && amounts(x.evidence.examples).includes(1000), 'the limits of both versions were tried');
  assert.deepEqual(x.evidence.counterexample.before, 'review');
  assert.deepEqual([x.evidence.newlyBroken, x.evidence.stillBroken, x.evidence.noLongerBroken], [3, 1, 0]);
  // The count is of the cases tried. Nothing here says how many inputs there are in all.
  assert.doesNotMatch(x.says, /every input|all inputs|899/);
  assert.deepEqual([r.claims[0].before, r.claims[0].evidenceLevel, r.claims[0].change, r.claims[0].blocks], ['violated', 'violated', 'worse', true]);
});

test('already broken, and an edit that breaks nothing more: shown, not blamed, not blocked', () => {
  const r = oneDecision(review(files(RULE(101)), files(RULE(101, '# Refunds are looked at each morning.\n'))), '101 to 101');
  assert.equal(r.blocked, false);
  assert.equal(r.summary.risk, 0);
  const [x] = claimItems(r);
  assert.deepEqual([x.kind, x.severity, x.blocks], ['claim-broken', 'meaning', undefined]);
  assert.match(x.says, /was already broken before this change, and still is: when amount is 101, it gives approve\./);
  assert.match(x.says, /This change breaks it in no more of the \d+ cases tried\. Other inputs were not tried\./);
  assert.deepEqual([x.evidence.newlyBroken, x.evidence.stillBroken, x.evidence.noLongerBroken], [0, 1, 0]);
  assert.deepEqual([r.claims[0].change, r.claims[0].blocks], ['still-broken', false]);
});

test('broken up to 1000, now only at 101: better, still broken, and not called newly broken', () => {
  const r = oneDecision(review(files(RULE(1000)), files(RULE(101))), '1000 to 101');
  assert.equal(r.blocked, false);
  const [x] = claimItems(r);
  assert.deepEqual([x.kind, x.severity], ['claim-broken', 'meaning']);
  assert.match(x.says, /was already broken before this change, and still is: when amount is 101, it gives approve\./);
  assert.match(x.says, /breaks it in no more of the \d+ cases tried, and it now holds in 3 where it was broken before\./);
  assert.doesNotMatch(x.says, /no longer holds|breaks it in more cases/);
  assert.deepEqual([x.evidence.newlyBroken, x.evidence.stillBroken, x.evidence.noLongerBroken], [0, 1, 3]);
  assert.equal(r.claims[0].change, 'better');
});

test('broken at 101, now 100: the repair is said, as Tested', () => {
  const r = oneDecision(review(files(RULE(101)), files(RULE(100))), '101 to 100');
  assert.equal(r.blocked, false);
  const [x] = claimItems(r);
  assert.deepEqual([x.kind, x.severity], ['claim-repaired', 'meaning']);
  assert.match(x.says, /^"Refunds at most 100" was broken before this change, and holds now on all \d+ edge cases tried \(other inputs were not tried\)\./);
  assert.deepEqual([r.claims[0].before, r.claims[0].evidenceLevel, r.claims[0].change], ['violated', 'tested', 'repaired']);
});

test('"report" shows the same risk and never blocks; "block" blocks', () => {
  for (const [from, to] of [[100, 1000], [101, 1000]]) {
    const block = oneDecision(review(files(RULE(from)), files(RULE(to))), `block ${from}`);
    const report = oneDecision(review(files(RULE(from), CLAIMS('report')), files(RULE(to), CLAIMS('report'))), `report ${from}`);
    assert.deepEqual([block.blocked, report.blocked], [true, false]);
    const [b] = claimItems(block), [x] = claimItems(report);
    assert.deepEqual([x.kind, x.severity, x.blocks], ['claim-broken', 'risk', undefined]);
    assert.equal(`${x.says} This claim blocks the change.`, b.says, 'the same finding, without the last sentence');
    assert.deepEqual(x.evidence.examples, b.evidence.examples);
    assert.equal(report.summary.risk, block.summary.risk);
  }
});

test('the decision is made on every case tried, before any are left out of what is shown', () => {
  // Six cases were wrong already (101, 103, 104, 105, 109, 110). The first four shown are among them. 999 and 1000 are new.
  const rule = (top) => `To refund with amount as whole number:\n  Give "approve" when amount is at most 104\n  Give "approve" when amount is at most ${top}\n  Give "review"\n`;
  const same = oneDecision(review(files(rule(110)), files(`# checked each morning\n${rule(110)}`)), 'six old');
  assert.equal(same.blocked, false);
  const old = claimItems(same)[0];
  assert.equal(old.evidence.examples.length, 4);
  assert.ok(amounts(old.evidence.examples).every((n) => n > 100 && n <= 110), 'the four shown were wrong before');
  assert.equal(old.evidence.stillBroken, 6);
  const worse = oneDecision(review(files(rule(110)), files(rule(1000))), 'six old, two new');
  assert.equal(worse.blocked, true);
  const [x] = claimItems(worse);
  assert.deepEqual([x.evidence.newlyBroken, x.evidence.stillBroken], [3, 6]);
  assert.deepEqual(amounts(x.evidence.examples).sort((a, b) => a - b), [111, 999, 1000]);
  for (const e of x.evidence.examples) assert.equal(e.before, 'review');
  assert.match(x.says, /6 cases tried were already broken before, and still are\./);
});

test('a change cannot lower the bar it is held to: the claim from before still decides', () => {
  const before = files(RULE(101));
  const weaker = CLAIMS('block').replace('amount is at most 100', 'amount is at most 5000');
  const quiet = CLAIMS('report');
  for (const [what, claims, kinds] of [['edited', weaker, ['claim-broken', 'claim-changed']], ['no longer blocking', quiet, ['claim-broken', 'claim-changed']], ['removed', null, ['claim-broken', 'claim-changed']], ['unreadable', '{ not json', ['claim-broken', 'claim-unchecked']]]) {
    const r = review(before, files(RULE(1000), claims));
    assert.equal(r.blocked, true, what);
    assert.deepEqual(claimItems(r).map((x) => x.kind), kinds, what);
    assert.match(claimItems(r)[0].says, /this change breaks it in more cases/, what);
    assert.match(r.says, /Blocked by a claim\.$/, what);
  }
  // The same edits to the claim with the rule left as it was: the old defect is shown, and the edit asks for a person.
  const edited = review(before, files(RULE(101), weaker));
  assert.deepEqual(claimItems(edited).map((x) => [x.kind, x.severity]), [['claim-changed', 'risk'], ['claim-broken', 'meaning']]);
});

test('other rules, names, and amounts: both sides are compared under the same claim', () => {
  const rule = (free) => `To ship with weight as whole number, member as yes/no:\n  Give "free" when member and weight is at most ${free}\n  Give "paid"\n`;
  const claims = JSON.stringify({ schema: 'thunder-claims-v1', rule: { name: 'ship', version: '2', file: 'ship.thunder' }, claims: [{ id: 'HEAVY', says: 'Nothing over 40 ships free', when: 'weight is more than 40', then: 'answer is "paid"', enforce: 'block' }] });
  const side = (free) => [{ path: 'ship.thunder', source: rule(free) }, { path: 'ship.claims.json', source: claims }];
  const table = [[40, 55, true, 'broken'], [41, 55, true, 'worse'], [55, 41, false, 'better'], [41, 40, false, 'repaired']];
  for (const [from, to, blocked, change] of table) {
    const r = oneDecision(review(side(from), side(to)), `${from} to ${to}`);
    assert.deepEqual([r.blocked, r.claims[0].change], [blocked, change], `${from} to ${to}`);
    if (change !== 'worse') continue;
    const [x] = claimItems(r);
    for (const e of x.evidence.examples) { assert.equal(e.values.member, true); assert.ok(e.values.weight > 41 && e.values.weight <= 55, JSON.stringify(e)); assert.deepEqual([e.before, e.answer], ['paid', 'free']); }
  }
  // The two versions on their own: the same counts, from the function the review uses.
  const at = (free) => ({ files: [{ path: 'ship.thunder', source: rule(free) }], set: readClaims(claims).claims });
  const split = brokenOnBothSides(at(41), at(55), 'HEAVY');
  assert.deepEqual([split.newly > 0, split.still > 0, split.fixed, split.unknown], [true, true, 0, 0]);
});

test('thunder review exits 1 only when a blocking claim is newly broken or broken further', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tl-claims-worse-'));
  try {
    const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
    const commit = (rule, claims, what) => { writeFileSync(join(dir, 'refund.thunder'), rule); writeFileSync(join(dir, 'refund.claims.json'), claims); git('add', '-A'); git('commit', '-qm', what, '--allow-empty'); };
    const run = (...a) => spawnSync(process.execPath, [CLI, 'review', 'HEAD~1', 'HEAD', ...a], { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    commit(RULE(101), CLAIMS(), 'broken at 101');
    // 1. Broken further, and the claim blocks.
    commit(RULE(1000), CLAIMS(), 'up to 1000');
    let json = run('--format', 'json'), r = JSON.parse(json.stdout);
    assert.equal(json.status, 1, json.stderr);
    assert.equal(r.blocked, true);
    assert.match(r.says, /Blocked by a claim\.$/);
    assert.ok(r.items.some((x) => x.kind === 'claim-broken' && x.blocks && /breaks it in more cases/.test(x.says)));
    const md = run();
    assert.equal(md.status, 1);
    assert.match(md.stdout, /Blocked by a claim\./);
    assert.match(md.stdout, /This claim blocks the change\./);
    // 2. Back to 101 with a note: the old defect is there, this change adds nothing to it.
    commit(RULE(101, '# looked at each morning\n'), CLAIMS(), 'back to 101');
    commit(RULE(101, '# looked at every morning\n'), CLAIMS(), 'a note');
    json = run('--format', 'json'); r = JSON.parse(json.stdout);
    assert.equal(json.status, 0, json.stderr);
    assert.equal(r.blocked, false);
    assert.doesNotMatch(json.stdout, /blocks the change|Blocked by a claim/);
    assert.ok(r.items.some((x) => x.kind === 'claim-broken' && x.severity === 'meaning'));
    // 3. The same worsening under a claim that only reports.
    commit(RULE(101), CLAIMS('report'), 'report only');
    commit(RULE(1000), CLAIMS('report'), 'up to 1000, reported');
    json = run('--format', 'json'); r = JSON.parse(json.stdout);
    assert.equal(json.status, 0, json.stderr);
    assert.equal(r.blocked, false);
    assert.equal(r.summary.risk, 1);
    assert.doesNotMatch(json.stdout, /blocks the change|Blocked by a claim/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
