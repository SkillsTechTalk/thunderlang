// Claims about a rule with a loop: proved by what stays true in every round and what gets smaller. Each wrong note about the
// loop is refused with a round that shows it, and no wrong note can make a wrong claim Proven.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaims, testClaims } from '../src/claims.mjs';
import { proveClaims } from '../src/prove.mjs';
import { proofFiles } from '../src/proof-files.mjs';
import { findZ3 } from '../src/solver-z3.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), DIR = join(HERE, '../../examples/verification'), noZ3 = findZ3().missing ?? false;
const SRC = readFileSync(join(DIR, 'PayOff.thunder'), 'utf8'), SET = JSON.parse(readFileSync(join(DIR, 'PayOff.claims.json'), 'utf8')), LOOP = SET.loops[0];
const prove = async (source, change = {}, more = {}) => { const c = readClaims({ ...SET, ...change }); assert.ok(c.ok, c.problems.join('; ')); return proveClaims([{ path: 'PayOff.thunder', source }], c.claims, more); };
const levels = (r) => r.claims.map((c) => c.evidenceLevel), swap = (a, b) => { assert.ok(SRC.includes(a), a); return SRC.replace(a, b); };
const rule = (name, source, loops, claim, given = []) => prove(source, { rule: { file: 'PayOff.thunder', name }, given, loops, claims: [{ id: 'C', says: 's', ...claim }] });

test('paying off a debt: proved for every amount, from what each round keeps and what shrinks', { skip: noZ3, timeout: 60000 }, async () => {
  const r = await prove(SRC); assert.equal(r.status, 'proven', JSON.stringify(r.claims)); assert.deepEqual([...new Set(r.loops.map((l) => `${l.what} ${l.result}`))].sort(), ['fits proven', 'keeps proven', 'shrinks proven', 'starts proven']);
});

test('a wrong note about the loop is refused, with the round that shows it', { skip: noZ3, timeout: 60000 }, async () => {
  const loops = (change) => ({ loops: [{ ...LOOP, ...change }] }), why = async (change) => { const r = await prove(SRC, loops(change)); assert.deepEqual(levels(r), ['unverified', 'unverified']); return r.claims[0].reason; };
  assert.match(await why({ keeps: [...LOOP.keeps, 'paid is at most $50'] }), /Line 11, the loop: "paid is at most \$50" is not kept by every round\. Before a round, left is \$10\.00, paid is \$4\d\.\d\d, and payments is \S+\. After it, left is \$0\.00, paid is \$5\d/);
  assert.match(await why({ keeps: [...LOOP.keeps, 'paid is more than $0'] }), /"paid is more than \$0" is not true before the first round/);
  assert.match(await why({ shrinks: 'paid' }), /"paid" does not get smaller in every round/);
  assert.match(await why({ shrinks: null }), /Nothing says why this loop ends/);
  assert.match(await why({ keeps: ['left is at least $0'] }), /"paid" could need more digits/);
  assert.match((await prove(SRC, { loops: undefined })).claims[0].reason, /A loop is not modeled\. Say what stays true/);
});

test('a wrong rule, or a wrong claim, is broken by a real run; and a true note that says too little settles nothing', { skip: noZ3, timeout: 60000 }, async () => {
  const lost = await prove(swap('Increase paid by $10', 'Increase paid by $9')); assert.equal(lost.claims[0].evidenceLevel, 'violated'); assert.equal(lost.claims[0].example.says, 'debt is $10.00'); assert.ok(!levels(lost).includes('proven'));
  const stuck = await prove(swap('Decrease left by $10', 'Decrease left by $0')); assert.ok(!levels(stuck).includes('proven')); assert.ok(stuck.loops.some((l) => l.what === 'shrinks' && l.result === 'broken'), 'it never ends');
  const many = (await prove(SRC, { claims: [{ id: 'C', says: 's', then: "answer's payments is at most 5" }] })).claims[0]; assert.equal(many.evidenceLevel, 'violated'); assert.match(many.example.says, /debt is \$/);
  const weak = (await prove(SRC, { claims: [{ id: 'C', says: 's', then: "answer's payments is at least 0" }] })).claims[0]; assert.equal(weak.evidenceLevel, 'unverified'); assert.match(weak.reason, /says too little to settle/);
  const said = await prove(SRC, { loops: [{ ...LOOP, keeps: [...LOOP.keeps, 'payments is at least 0'] }], claims: [{ id: 'C', says: 's', then: "answer's payments is at least 0" }] }); assert.equal(said.status, 'proven');
});

test('loops that count: "rounds" is how many are done, a For each has its own number, and leaving early is followed', { skip: noZ3, timeout: 60000 }, async () => {
  const save = 'To save with months as whole number:\n  Set total to $5\n  Repeat months times:\n    Increase total by $20\n  Give total\n', within = ['months is at least 0', 'months is at most 600'];
  assert.deepEqual(levels(await rule('save', save, [{ keeps: ['total is $20 * rounds + $5'] }], { then: 'answer is at least $5 and answer is at most $12005' }, within)), ['proven']);
  assert.deepEqual(levels(await rule('save', save, [{ keeps: ['total is $20 * rounds'] }], { then: 'answer is at least $5' }, within)), ['unverified']);
  const add = 'To add up with n as whole number:\n  Set total to 0\n  For each i from 1 to n:\n    Increase total by 2\n    If total is more than 100:\n      Leave the loop\n  Give total\n', notes = [{ keeps: ['total is 2 * i - 2', 'total is at most 100'] }];
  assert.deepEqual(levels(await rule('add up', add, notes, { when: 'n is between 0 and 50', then: 'answer is 2 * n' })), ['proven']);
  assert.deepEqual(levels(await rule('add up', add, notes, { then: 'answer is at most 102' })), ['proven']);
  assert.deepEqual(levels(await rule('add up', add, notes, { then: 'answer is at most 100' })), ['violated'], 'the round that leaves has already added');
  const inside = 'To f with n as whole number:\n  Repeat while n is more than 0:\n    Give "early" when n is 7\n    Decrease n by 1\n  Give "end"\n';
  assert.deepEqual(levels(await rule('f', inside, [{ keeps: ['n is at least 0'], shrinks: 'n' }], { when: 'n is less than 7 and n is at least 0', then: 'answer is "end"' }, ['n is at least 0'])), ['unverified'], 'n changes: nothing kept says it only went down');
});

test('one loop inside another', { skip: noZ3, timeout: 60000 }, async () => {
  const src = 'To f with n as whole number:\n  Set total to 0\n  Repeat n times:\n    Set k to 3\n    Repeat while k is more than 0:\n      Increase total by 1\n      Decrease k by 1\n  Give total\n';
  const r = await rule('f', src, [{ keeps: ['total is 3 * rounds'] }, { keeps: ['total + k is 3 * rounds + 3', 'k is at least 0'], shrinks: 'k' }], { then: 'answer is 3 * n' }, ['n is between 0 and 1000']);
  assert.equal(r.status, 'proven', r.claims[0].reason);
});

test('without a solver, a rule with a loop is run on edges and everyday amounts', () => {
  const c = readClaims({ ...SET, claims: [...SET.claims, { id: 'PAY-3', says: 'At most 5 payments', then: "answer's payments is at most 5" }] }).claims, r = testClaims([{ path: 'PayOff.thunder', source: SRC }], c);
  assert.deepEqual(r.claims.map((x) => x.evidenceLevel), ['tested', 'tested', 'violated']); assert.notEqual(r.claims[0].all, true);
});

test('--questions: each question as SMT-LIB, the settled ones as Lean theorems with nothing assumed', { skip: noZ3, timeout: 120000 }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-questions-'));
  try {
    for (const f of ['PayOff.thunder', 'PayOff.claims.json']) writeFileSync(join(d, f), readFileSync(join(DIR, f)));
    const cli = (...a) => spawnSync(process.execPath, [join(HERE, '../src/cli.mjs'), 'prove', 'PayOff.claims.json', ...a], { cwd: d, encoding: 'utf8' });
    const r = cli('--solver', 'z3', '--questions', 'q'); assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /11 questions written to q\. 11 are also Lean theorems/); assert.equal(cli('--questions', 'q').status, 2);
    for (const f of readdirSync(join(d, 'q')).filter((x) => x.endsWith('.smt2'))) assert.match(spawnSync(findZ3().path, [join(d, 'q', f)], { encoding: 'utf8' }).stdout, /^unsat/, f);
    const text = readFileSync(join(d, 'q/Proofs.lean'), 'utf8'); assert.doesNotMatch(text, /\b(sorry|axiom|admit|native_decide)\b/); assert.equal((text.match(/^theorem /gm) ?? []).length, 11);
    // Lean itself, when a copy is already here. (Asking elan's `lean` could download one, so its own program is used.)
    const all = join(homedir(), '.elan/toolchains'), lean = existsSync(all) ? readdirSync(all).sort().map((t) => join(all, t, 'bin/lean')).find(existsSync) : null;
    if (lean) {
      const ok = spawnSync(lean, [join(d, 'q/Proofs.lean')], { encoding: 'utf8' }); assert.equal(ok.status, 0, ok.stdout);
      writeFileSync(join(d, 'wrong.lean'), 'theorem no (v0 : Int) : ¬((0 ≤ v0) ∧ (v0 ≤ 5)) := by\n  omega\n'); assert.equal(spawnSync(lean, [join(d, 'wrong.lean')], { encoding: 'utf8' }).status, 1, 'Lean refuses what is not true');
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
  const asked = []; await prove(SRC, { claims: [{ id: 'C', says: 's', then: "answer's payments is at most 5" }] }, { keep: asked }); const p = proofFiles(asked); assert.ok(p.left.some((x) => /claim C/.test(x.name)), 'a broken claim is no theorem'); assert.equal(p.theorems, asked.length - p.left.length);
});
