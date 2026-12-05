// The Thunder 2.0 specification (docs/spec-2.md, roadmap 4.1) stays true to the compiler: its examples compile, its
// diagnostics table lists exactly the codes the compiler has, and the language version behaves as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore, CODES } from '../src/core/index.mjs';
import { projectLanguage, LANGUAGE_VERSION } from '../src/core/project.mjs';

const SPEC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'spec-2.md'), 'utf8');

test('every example in the specification compiles with no problems', () => {
  const blocks = [...SPEC.matchAll(/```thunder\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 2);
  for (const src of blocks) assert.deepEqual(compileCore(src, { file: 'spec.thunder' }).diagnostics.map((d) => `${d.code} line ${d.line}: ${d.message}`), [], src);
});

test('the diagnostics table lists exactly the codes the compiler has, with the same meaning', () => {
  const rows = [...SPEC.matchAll(/^\| (TC\d{3}) \| (.+?) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map(([c]) => c), Object.keys(CODES));
  for (const [code, meaning] of rows) assert.equal(meaning, CODES[code], code);
});

test('the language version: 2, read when missing, a newer one refused with what to do', () => {
  assert.equal(LANGUAGE_VERSION, '2');
  assert.equal(projectLanguage(undefined), '2');
  assert.equal(projectLanguage('2'), '2');
  assert.equal(projectLanguage('2.1'), '2.1');
  assert.throws(() => projectLanguage('3'), /written in Thunder language 3, and this compiler speaks language 2\. Install a newer ThunderLang/);
  assert.throws(() => projectLanguage('1'), /older than any version Thunder keeps/);
  assert.throws(() => projectLanguage('two'), /is not a language version/);
});
