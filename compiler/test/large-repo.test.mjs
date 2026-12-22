// A small version of scripts/large-repo.mjs: more files than a review reads, and a Thunder project edited and built again in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builds, reviews } from '../scripts/large-repo.mjs';

test('a review says the same among many files, sees the far file that uses a limit, and runs a test in the last of 310 Thunder files', { timeout: 600000 }, () => {
  const r = reviews({ files: 900, thunder: 310, only: ['constant-changed', 'caller-sees-it', 'comment-added'] });
  assert.deepEqual(r.wrong, []); assert.equal(r.brokenTest, 'seen'); assert.equal(r.farUser, true); assert.match(r.limits.join(), /were not read/);
});
test('building again after edits gives, byte for byte, what a clean build gives', { timeout: 600000 }, () => {
  const b = builds({ thunder: 8, edits: 36, seed: 7 }); assert.deepEqual(b.wrong, []); assert.ok(b.leftOverNamed > 0, 'removed files were left over and named');
});
