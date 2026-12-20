// The one-minute comparison in thunderbench/people/README.md shows two rules and an answer key. Run the rules as
// written there and compare with the key, so the page people answer from can never disagree with the compiler.
// It also keeps the page honest about people: until a round is recorded, it must say nothing was measured.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCore, runInProcess } from '../src/program.mjs';

const page = readFileSync(new URL('../../thunderbench/people/README.md', import.meta.url), 'utf8');
const part = page.slice(page.indexOf('## A one-minute comparison anyone can run'), page.indexOf('## Rounds'));

test('the answer key for the two shipping rules is what the rules give', () => {
  const rules = [...part.matchAll(/```thunder\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(rules.length, 2);
  const rows = part.split('\n').filter((l) => /^\| \$/.test(l)).map((l) => l.split('|').map((c) => c.trim()).filter(Boolean));
  assert.deepEqual(rows.map((r) => r[0]), ['$49.99', '$50', '$50.01']);
  rules.forEach((rule, i) => {
    const entry = compileCore(`${rule}\n${rows.map(([amount]) => `Say shipping with ${amount}`).join('\n')}\n`, { file: 'rule.thunder' });
    assert.equal(entry.ok, true, JSON.stringify(entry.diagnostics));
    const out = runInProcess({ entry, cwd: '.', steps: 1000 });
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(out.stdout.trimEnd().split('\n'), rows.map((r) => r[i + 1]), `rule ${'AB'[i]}`);
  });
  // The two rules differ on the line and nowhere else in the key.
  assert.deepEqual(rows.filter((r) => r[1] !== r[2]).map((r) => r[0]), ['$50']);
});

test('no result about people is stated until a round is recorded', () => {
  const rounds = page.slice(page.lastIndexOf('## Rounds')).trim();
  if (rounds !== '## Rounds\n\nNone yet.') return; // a recorded round speaks for itself
  assert.match(part, /\*\*Measured so far: nothing\.\*\*/);
  assert.doesNotMatch(part, /\d+\s?%|\d+ (times|x) (faster|more)|faster than|more accurate than/i);
});
