// SECURITY.md and the release workflow, checked against the repository, so neither can quietly go out of date:
// the package named for reports is the one the manifest publishes, the supported versions match the version being
// released, every test SECURITY.md points to exists, and each limit it describes is run here with made-up input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parseYaml, toJS } from '../src/yaml.mjs';
import { readCode } from '../src/read.mjs';
import { workshopJob, restoreWorkshop, SUPPLY_PLANNER } from '../src/workshop.mjs';
import { beginnerJob } from '../src/beginner.mjs';

const at = (path) => new URL(`../../${path}`, import.meta.url);
const text = (path) => readFileSync(at(path), 'utf8');
const manifest = JSON.parse(text('compiler/package.json'));
const extension = JSON.parse(text('editors/vscode/package.json'));
const policy = text('SECURITY.md');

test('SECURITY.md names the package and extension the manifests publish, and keeps reports private', () => {
  assert.ok(policy.includes(`\`${manifest.name}\``), `SECURITY.md should name ${manifest.name}`);
  const scoped = [...policy.matchAll(/@[a-z0-9-]+\/[a-z0-9-]+/g)].map((m) => m[0]);
  assert.deepEqual([...new Set(scoped)], [manifest.name], 'no other package name');
  assert.ok(policy.includes(`\`${extension.publisher}.${extension.name}\``));
  assert.match(policy, /report security vulnerabilities privately/i);
  assert.match(policy, /Do \*\*not\*\* open a public issue/);
  assert.match(policy, /Email \*\*[^*\s]+@[^*\s]+\*\*/);
});

test('the supported versions are the line being released, not a stage the project has left', () => {
  const major = manifest.version.split('.')[0];
  assert.doesNotMatch(policy, /pre-1\.0/);
  const rows = policy.split('\n').filter((l) => /^\| \d+\.x/.test(l)).map((l) => l.split('|').map((c) => c.trim()).filter(Boolean));
  assert.deepEqual(rows[0], [`${major}.x, latest release`, 'Yes']);
  assert.ok(rows.slice(1).every(([, fix]) => fix.startsWith('No')));
  assert.ok(rows.some(([version]) => version === `${Number(major) - 1}.x and earlier`));
  // The promise the policy leans on is in the specification it links to.
  assert.match(policy, /\(\.\/docs\/spec-2\.md#7-the-compatibility-promise\)/);
  assert.match(text('docs/spec-2.md'), /^## 7\. The compatibility promise$/m);
});

test('every test SECURITY.md points to exists', () => {
  const cited = [...new Set([...policy.matchAll(/`(compiler\/test\/[\w.-]+\.test\.mjs)`/g)].map((m) => m[1]))];
  assert.ok(cited.length >= 5);
  for (const file of cited) assert.ok(existsSync(at(file)), file);
});

test('the release workflow: actions pinned to a full commit, the identity token only in the publishing jobs', () => {
  const source = text('.github/workflows/release.yml');
  const flow = toJS(parseYaml(source));
  assert.deepEqual(flow.permissions, { contents: 'read' }, 'the workflow itself can only read');
  const uses = source.split('\n').filter((l) => /^\s*-?\s*uses:/.test(l));
  assert.ok(uses.length >= 4);
  for (const line of uses) assert.match(line, /uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, line.trim());
  const jobs = Object.entries(flow.jobs);
  const publishing = jobs.filter(([, job]) => job.permissions?.['id-token'] === 'write').map(([name]) => name);
  assert.deepEqual(publishing.sort(), ['npm', 'npm-trust', 'vscode']);
  for (const [name, job] of jobs) {
    assert.deepEqual(Object.keys(job.permissions).sort(), ['contents', 'id-token'], name);
    assert.equal(job.permissions.contents, 'read', name);
    // Each job runs only in the repository the registries trust by name.
    assert.match(String(job.if), /github\.repository == 'SkillsTechTalk\/thunderlang'/, name);
  }
  // Trusted publishing stays: no stored registry token, and both publishes ask for the identity token.
  assert.doesNotMatch(source, /secrets\./);
  assert.match(source, /npm publish --access public/);
  assert.match(source, /vsce@\^[\d.]+ publish --oidc/);
  for (const job of ['npm', 'vscode']) assert.ok(flow.jobs[job].steps.some((s) => /^npm ci$/.test(String(s.run).trim())), `${job} installs from the lockfile`);
});

test('the published compiler has no runtime dependencies', () => {
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  for (const [name, meta] of Object.entries(manifest.peerDependenciesMeta ?? {})) assert.equal(meta.optional, true, name);
});

test('reading code does not run it', () => {
  globalThis.__thunderReadRan = [];
  try {
    const js = 'globalThis.__thunderReadRan.push("top");\nfunction fee(total) {\n  globalThis.__thunderReadRan.push("call");\n  if (total >= 50) return "free";\n  return "paid";\n}\nfee(80);\nprocess.exit(7);\n';
    const read = readCode(js, { language: 'javascript' });
    assert.ok(read.items.length >= 1);
    const py = 'import os\nos._exit(7)\ndef fee(total):\n    if total >= 50:\n        return "free"\n    return "paid"\n';
    assert.ok(readCode(py, { language: 'python' }).items.length >= 1);
    assert.deepEqual(globalThis.__thunderReadRan, []);
  } finally { delete globalThis.__thunderReadRan; }
});

test('the workshop and the lessons refuse input over their limits, and say so', () => {
  const big = workshopJob({ source: `${SUPPLY_PLANNER}\n# ${'x'.repeat(100000)}` });
  assert.equal(big.ok, false); assert.match(big.error, /100,000 characters/);
  const press = { kind: 'press', label: 'Add supply', nth: 1 };
  const many = workshopJob({ source: SUPPLY_PLANNER, actions: Array.from({ length: 501 }, () => press) });
  assert.equal(many.ok, false); assert.match(many.error, /500 interactions/);
  assert.equal(workshopJob({ source: SUPPLY_PLANNER, actions: Array.from({ length: 3 }, () => press) }).ok, true);
  const session = (extra) => JSON.stringify({ version: 1, source: SUPPLY_PLANNER, before: SUPPLY_PLANNER, actions: [], ...extra });
  assert.ok(restoreWorkshop(session({})));
  assert.equal(restoreWorkshop(session({ actions: [{ kind: 'run', label: 'x', nth: 1 }] })), null);
  assert.equal(restoreWorkshop(session({ actions: [{ kind: 'type', label: 'x', nth: 1, value: 'y'.repeat(10001) }] })), null);
  assert.equal(restoreWorkshop(session({ pad: 'z'.repeat(250000) })), null);
  const lesson = beginnerJob({ lessonId: 'say', source: `Say "Ready"\n# ${'x'.repeat(4000)}` });
  assert.equal(lesson.ok, false); assert.match(lesson.problem.message, /4,000 characters/);
  for (const source of ['Repeat forever:\n  Say "again"', 'Use os as os']) assert.equal(beginnerJob({ lessonId: 'say', source }).ok, false);
});
