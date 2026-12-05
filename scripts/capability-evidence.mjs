#!/usr/bin/env node
// Run the tests behind every claim in the capability manifest, and say per claim what passed, failed, and was
// skipped, with each skip's reason (usually a toolchain that is not installed here), in the evidence words
// (docs/evidence-words.md): Tested, Partially checked (some tests skipped here, each named), Unverified (none ran),
// Violated (a test failed). A skipped test is never counted as a pass.
//
//   npm run capabilities:evidence            every claim
//   npm run capabilities:evidence coreRust   only the claims named
//
// Exits 1 if any test failed.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CAPABILITY_EVIDENCE } from '../src/lib/capability-evidence.mjs';

const ts = readFileSync('src/lib/capabilities.ts', 'utf8');
const caps = [...ts.matchAll(/\{ key: "([^"]+)", name: "([^"]+)",[^}]*?status: "([^"]+)"/g)].map((m) => ({ key: m[1], name: m[2], status: m[3] }));
const only = process.argv.slice(2);
const rows = [];
let failed = 0;

for (const c of caps) {
  if (only.length && !only.includes(c.key)) continue;
  const files = CAPABILITY_EVIDENCE[c.key] ?? [];
  if (!files.length) { rows.push({ ...c, verdict: c.status === 'planned' || c.status === 'coming' ? 'Not built yet' : 'Unverified', pass: 0, fail: 0, skip: 0, skips: [] }); continue; }
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = r.stdout ?? '';
  const n = (word) => Number(out.match(new RegExp(`^# ${word} (\\d+)$`, 'm'))?.[1] ?? 0);
  const pass = n('pass'), fail = n('fail') + (r.status && !n('fail') ? 1 : 0), skip = n('skipped') + n('skip');
  const skips = [...new Set([...out.matchAll(/# SKIP ?(.*)$/gm)].map((m) => m[1].trim() || 'no reason given'))];
  failed += fail;
  // The evidence words (docs/evidence-words.md): a skipped test is an unchecked part, never a pass.
  const verdict = fail ? 'Violated' : pass ? (skip ? 'Partially checked' : 'Tested') : 'Unverified';
  rows.push({ ...c, verdict, pass, fail, skip, skips });
}

for (const r of rows) {
  console.log(`${r.verdict.padEnd(18)} ${r.name} [${r.key}, ${r.status}]: ${r.pass} passed, ${r.fail} failed, ${r.skip} skipped`);
  for (const s of r.skips) console.log(`${' '.repeat(19)}not checked here: ${s}`);
}
const count = (v) => rows.filter((r) => r.verdict === v).length;
console.log(`\n${rows.length} claims: ${count('Tested')} Tested, ${count('Partially checked')} Partially checked, ${count('Unverified')} Unverified, ${count('Violated')} Violated, ${count('Not built yet')} not built yet.`);
console.log('Tested means the tests that ran passed, on this machine. Partially checked names each part that did not run here.');
process.exit(failed ? 1 : 0);
