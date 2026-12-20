// thunder prove --all-targets: the rule's broken examples and its edges, run in every language against Thunder's answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaims, testClaims } from '../src/claims.mjs';
import { claimsEverywhere } from '../src/claims-everywhere.mjs';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '../../examples/verification');
const rule = (name) => { const set = readClaims(readFileSync(join(HERE, `${name}.claims.json`), 'utf8')).claims; return { set, files: [{ path: set.rule.file, source: readFileSync(join(HERE, set.rule.file), 'utf8') }] }; };
const found = ({ files, set }) => testClaims(files, set).claims.flatMap((c) => c.examples ?? []);
const checked = (r) => r.report.targets.filter((t) => t.state !== 'not installed');

test('a C# version that stops one cent early is caught on the very input that breaks the strict rule; the other five agree', { timeout: 400000 }, () => {
  const good = rule('Refund'), examples = found(rule('RefundStrict')); assert.ok(examples.length);
  const change = (target, dir) => { if (target !== 'csharp') return; for (const f of readdirSync(dir).filter((x) => x.endsWith('.cs') && x !== 'ThunderRuntime.cs')) { const p = join(dir, f); writeFileSync(p, readFileSync(p, 'utf8').replaceAll('T.money("100")', 'T.money("99.99")')); } };
  const r = claimsEverywhere(good.files, good.set, { examples, change }); assert.equal(r.ok, true, r.reason); assert.ok(r.cases >= 50);
  for (const t of checked(r)) assert.equal(t.state, t.target === 'csharp' ? 'differs' : 'agrees', JSON.stringify(t).slice(0, 400));
  const cs = r.report.targets.find((t) => t.target === 'csharp');
  if (cs.state === 'differs') { assert.equal(r.level, 'violated'); assert.ok(cs.differences.some((d) => d.test === 'amount is $100.00 and days is 0' && d.thunder === 'approve'), JSON.stringify(cs.differences).slice(0, 400)); }
});

test('the same inputs every time, stops and nothing included, and what can\'t be written is counted', { timeout: 200000 }, () => {
  const source = 'To share with total as whole number and people as whole number:\n  Stop "nobody to share with" when people is at most 0\n  Give nothing when total is 0\n  Give total + people\n';
  const { claims: set } = readClaims(JSON.stringify({ schema: 'thunder-claims-v1', rule: { file: 'share.thunder', name: 'share', version: '1' }, claims: [{ id: 'S', says: 'Someone is there', when: 'people is at most 0', never: 'answer is 5' }] }));
  const run = () => claimsEverywhere([{ path: 'share.thunder', source }], set, { targets: ['typescript'] }), a = run(), b = run();
  assert.equal(a.ok, true, a.reason); assert.equal(a.report.targets[0].state, 'agrees', JSON.stringify(a.report.targets[0]).slice(0, 500)); assert.equal(a.report.tests.failed.length, 0);
  assert.equal(a.level, 'tested'); assert.equal(JSON.stringify(a), JSON.stringify(b));
  const word = claimsEverywhere([{ path: 'share.thunder', source }], set, { targets: ['typescript'], seed: 2 }); assert.notEqual(word.cases === a.cases && JSON.stringify(word) === JSON.stringify(a), true);
});
