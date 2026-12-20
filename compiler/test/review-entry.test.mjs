// @skillstech/thunderlang/review: one function other tools call for the whole review of a git repository, from ESM or
// CommonJS, with the answer `thunder review` gives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewGit } from '../src/review-git.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RULE = 'export function canExport(isAdmin: boolean, sameOrg: boolean): string {\n  if (isAdmin && sameOrg) return "Allow";\n  return "Deny";\n}\n';
const CLAIMS = { schema: 'thunder-claims-v1', rule: { file: 'export.ts', name: 'canExport' }, enforce: 'block', claims: [{ id: 'EXPORT-1', says: "Nobody exports another organization's data", never: 'answer is "Allow" and not sameOrg' }] };

test('the review entry reads the repository it is told to, and says what the command says', () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-review-entry-')), git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main'); writeFileSync(join(dir, 'export.ts'), RULE); writeFileSync(join(dir, 'export.claims.json'), JSON.stringify(CLAIMS)); git('add', '-A'); git('commit', '-qm', 'a');
  assert.equal(reviewGit('HEAD', null, [], { cwd: dir }).blocked, false, 'no change, nothing to say');
  writeFileSync(join(dir, 'export.ts'), RULE.replace('&&', '||')); git('commit', '-qam', 'b');
  const r = reviewGit('HEAD~1', 'HEAD', [], { cwd: dir });
  assert.equal(r.blocked, true); assert.equal(r.claims[0].evidenceLevel, 'violated'); assert.equal(r.items[0].kind, 'claim-broken');
  let out = ''; try { out = execFileSync(process.execPath, [join(HERE, '../src/cli.mjs'), 'review', 'HEAD~1', 'HEAD', '--format', 'json'], { cwd: dir, encoding: 'utf8' }); } catch (e) { assert.equal(e.status, 1); out = e.stdout; }
  assert.deepEqual(JSON.parse(out), JSON.parse(JSON.stringify(r)));
  assert.throws(() => reviewGit('nowhere', null, [], { cwd: dir }), /nowhere is not a commit in this repository/);
  assert.throws(() => reviewGit('HEAD', null, [], { cwd: tmpdir() }), /not inside a git repository/);
});

test('the package gives the entry to ESM and CommonJS', () => {
  const pkg = JSON.parse(readFileSync(join(HERE, '../package.json'), 'utf8')).exports['./review'];
  assert.deepEqual(Object.keys(pkg).sort(), ['import', 'require', 'types']);
  assert.match(readFileSync(join(HERE, '../scripts/build-cjs.mjs'), 'utf8'), /src\/review-git\.mjs'\), out: join\(dist, 'review\.cjs'\)/);
});
