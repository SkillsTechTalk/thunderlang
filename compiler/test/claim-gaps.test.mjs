// Three gaps in Needs and Promise lines, closed: thunder test --all-targets checks them too, a promise can say
// "is in [a list written out]" and still be proved, and the VS Code grammar colors them as the site does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineClaims, testClaims } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = join(HERE, '../src/cli.mjs'), EX = join(HERE, '../../examples/verification');
const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const skip = z3.missing ? 'Z3 is not installed' : false;
const cli = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
const temp = (files) => { const d = mkdtempSync(join(tmpdir(), 'thunder-gaps-')); for (const [n, s] of Object.entries(files)) writeFileSync(join(d, n), s); return d; };

const RULE = (limit, promise) => `To refund with amount as money and days as whole number:\n  Needs amount is at least $0\n  ${promise}\n  Give "approve" when amount is at most ${limit} and days is at most 30\n  Give "review"\n`;
const levels = (r) => r.claims.map((c) => [c.id, c.evidenceLevel]);
const setOf = (source) => { const r = inlineClaims('r.thunder', source); assert.equal(r.ok, true, JSON.stringify(r.problems)); return r.sets[0]; };

test('thunder test --all-targets checks every Needs and Promise too, with the same failures and exit code', { timeout: 600000 }, () => {
  const broken = `${RULE('$150', 'Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100')}\nTest "a big refund":\n  Expect refund with $120 and 3 to be "approve"\n`;
  const d = temp({ 'r.thunder': broken });
  try {
    const r = cli(['test', 'r.thunder', '--all-targets'], d);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /Needs and promises, checked on every call the tests make \(on the Thunder engine\): 1 call to refund\./);
    assert.match(r.stdout, /FAIL  Promise "nothing is approved above \$100"  \(refund, r\.thunder, line 3\)/);
    assert.match(r.stdout, /Broken in Test "a big refund" \(r\.thunder, line 7\): when amount is \$120\.00 and days is 3, refund gives "approve"\./);
    const j = JSON.parse(cli(['test', 'r.thunder', '--all-targets', '--json'], d).stdout);
    assert.equal(j.claims.broken.length, 1);
    assert.equal(j.claims.broken[0].says, 'nothing is approved above $100');
  } finally { rmSync(d, { recursive: true, force: true }); }
  // The same promises kept: nothing broken is said, and the exit code is what the languages decide.
  const good = cli(['test', 'RefundPromises.thunder', '--all-targets'], EX);
  assert.match(good.stdout, /None was broken on these calls/);
  assert.notEqual(good.status, 1, good.stdout + good.stderr);
});

test('"is in" a list written out: tried on edge cases, held or broken with an input', () => {
  const held = testClaims([{ path: 'r.thunder', source: RULE('$100', 'Promise "approve or review": the answer is in ["approve", "review"]') }], setOf(RULE('$100', 'Promise "approve or review": the answer is in ["approve", "review"]')));
  assert.deepEqual(levels(held), [['REFUND-1', 'tested']]);
  const src = RULE('$100', 'Promise "few days": when the answer is "approve", days is in [0, 1, 2, 30]');
  const broken = testClaims([{ path: 'r.thunder', source: src }], setOf(src));
  assert.deepEqual(levels(broken), [['REFUND-1', 'violated']]);
  const money = RULE('$100', 'Promise "round amounts": when the answer is "approve", amount is in [$0, $50, $100]');
  assert.deepEqual(levels(testClaims([{ path: 'r.thunder', source: money }], setOf(money))), [['REFUND-1', 'violated']]);
});

test('"is in" a list written out is proved by Z3, or broken with a case that is run again', { skip }, async () => {
  const one = async (promise) => { const src = RULE('$100', promise); return proveClaims([{ path: 'r.thunder', source: src }], setOf(src)); };
  assert.deepEqual(levels(await one('Promise "approve or review": the answer is in ["approve", "review"]')), [['REFUND-1', 'proven']]);
  assert.deepEqual(levels(await one('Promise "small and soon": when amount is in [$1, $2.50] and days is in [3, 4], the answer is "approve"')), [['REFUND-1', 'proven']]);
  assert.deepEqual(levels(await one('Promise "soon": when days is in [1, 2], the answer is "approve"')), [['REFUND-1', 'violated']]);
  const bad = await one('Promise "never review": the answer is in ["approve", "deny"]');
  assert.deepEqual(levels(bad), [['REFUND-1', 'violated']]);
  assert.match(JSON.stringify(bad.claims[0]), /review/);
  // The checked-in example says it the short way, and every promise is proved.
  const r = cli(['prove', 'RefundPromises.thunder', '--solver', 'z3'], EX);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Proven +REFUND-3 +the answer is approve or review[\s\S]*the answer is in \["approve", "review"\]/);
});

test('a list that is not written out stays Unverified, with the reason', { skip }, async () => {
  const src = 'To pick with xs as list of whole number:\n  Promise "one of them": the answer is in xs\n  Give first of xs\n';
  const read = inlineClaims('p.thunder', src);
  assert.equal(read.ok, true, JSON.stringify(read.problems));
  const r = await proveClaims([{ path: 'p.thunder', source: src }], read.sets[0]);
  assert.deepEqual(levels(r), [['PICK-1', 'unverified']]);
  assert.match(r.claims[0].reason, /not modeled/);
});

test('the VS Code grammar colors Needs, Promise, the "when" after its name, and "the answer"; both copies match', () => {
  const a = readFileSync(join(HERE, '../syntaxes/thunder.tmLanguage.json'), 'utf8'), b = readFileSync(join(HERE, '../../editors/vscode/syntaxes/thunder.tmLanguage.json'), 'utf8');
  assert.equal(a, b);
  const g = JSON.parse(a), rule = g.repository['core-claim'];
  assert.ok(g.patterns.findIndex((p) => p.include === '#core-claim') < g.patterns.findIndex((p) => p.include === '#core-keyword'));
  const begin = new RegExp(rule.begin);
  for (const line of ['  Needs amount is at least $0', '  Promise "x": the answer is 1', 'Promise "y":']) assert.equal(begin.exec(line)?.[1], line.trim().split(' ')[0], line);
  for (const line of ['  Set needs to 1', '  Needsy is 1', '  needs becomes 2']) assert.equal(begin.exec(line), null, line);
  assert.equal(rule.beginCaptures[1].name, 'keyword.control.thunder');
  const scope = (word) => rule.patterns.find((p) => p.match && new RegExp(p.match).test(word));
  const line = ' when the answer is "approve", amount is at most $100';
  const when = rule.patterns.find((p) => p.match?.includes('when'));
  assert.equal(new RegExp(when.match).exec(`:${line}`)?.[1], 'when');
  assert.equal(new RegExp(when.match).exec('Give "a" when x'), null, 'only the "when" right after the name');
  assert.equal(when.captures[1].name, 'keyword.control.thunder');
  const answer = scope('the answer');
  assert.equal(new RegExp(answer.match).exec(line)?.[1], 'the answer');
  assert.equal(answer.captures[1].name, 'keyword.other.thunder', 'the same as the site: a soft Thunder word');
  assert.equal(rule.end, '$');
});
