#!/usr/bin/env node
// Follow a wrong answer back to the line it came from. Two faults, put in on purpose, in a copy of Transfer.thunder:
//
//   1. the code made from the rule gives the recipient $9 of the $10     ─▶ found in the generated code
//   2. the rule itself gives the recipient $1 too little                 ─▶ found in the Thunder file
//
//   node examples/verification/follow-a-defect.mjs                 in C# (or, without .NET, in TypeScript)
//   node examples/verification/follow-a-defect.mjs python          in python, typescript, csharp, java, go, or rust
//
// Nothing outside a temporary folder is changed. Exit code 0 means each fault was found where it was put, the test made
// from it failed, and the repaired code passed. 2 means the language is not installed here, so nothing was shown.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = process.env.THUNDER_CLI ?? join(HERE, '../../compiler/src/cli.mjs');
const FILES = { csharp: 'transfer.cs', typescript: 'transfer.ts', python: 'transfer.py', java: 'app/Transfer.java', go: 'transfer.go', rust: 'm_transfer.rs' };
// The one change: $9 in place of the amount, where the recipient's new balance is worked out.
const WRONG = {
  csharp: ['T.add(recipient, amount)', 'T.add(recipient, T.money("9"))'], java: ['T.add(recipient, amount)', 'T.add(recipient, T.money("9"))'], typescript: ['T.add(recipient, amount)', 'T.add(recipient, T.money("9"))'],
  python: ['recipient + amount', 'recipient + Money("9")'], go: ['T.Add(recipient, amount)', 'T.Add(recipient, T.M("9"))'], rust: ['T::add(recipient.clone(), amount.clone())', 'T::add(recipient.clone(), T::money("9"))'],
};
const NAME = { csharp: 'C#', typescript: 'TypeScript', python: 'Python', java: 'Java', go: 'Go', rust: 'Rust' };
const INPUT = 'amount is $10 and sender is $25 and recipient is $5';

const dir = mkdtempSync(join(tmpdir(), 'thunder-defect-'));
const thunder = (...args) => { const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return { status: r.status, out: r.stdout, err: r.stderr }; };
const prove = (...args) => { const r = thunder('prove', 'Transfer.claims.json', '--json', ...args); try { return { ...r, json: JSON.parse(r.out) }; } catch { throw new Error(r.err || r.out); } };
const must = (ok, what) => { if (!ok) throw new Error(`Not as expected: ${what}`); };
const say = (...t) => console.log(...t);

function show(want) {
  for (const f of ['Transfer.thunder', 'Transfer.claims.json']) cpSync(join(HERE, f), join(dir, f));
  const rule = join(dir, 'Transfer.thunder'), code = join(dir, 'generated', want, FILES[want]), good = readFileSync(rule, 'utf8');
  const built = thunder('build', 'Transfer.thunder', '--target', want); must(built.status === 0, `${want} was not built: ${built.err}`);

  say(`1. The rule is right, and the ${NAME[want]} made from it is changed by hand.`);
  const before = readFileSync(code, 'utf8'); must(before.includes(WRONG[want][0]), 'the line to change is there');
  writeFileSync(code, before.replace(...WRONG[want]));
  const r = prove('--built', 'generated', '--try', INPUT, '--save-test', 'Transfer.thunder'), t = r.json.everywhere.report?.targets[0];
  if (t?.state === 'not installed') { say(`   Not shown: ${t.why}`); return 2; }
  const d = t?.differences?.[0];
  must(r.status === 1 && t.state === 'differs', 'the changed code differs'); must(r.json.claims.every((c) => c.evidenceLevel === 'tested'), 'the rule still holds');
  must(d.where.by === 'edit' && d.where.thunder.line === 9 && d.where.edits.length === 1 && d.where.edits[0].file === FILES[want], 'the changed line is found'); must(/\$15\.00, recipient: \$14\.00/.test(d.here) && d.breaks.some((c) => c.id === 'TRANSFER-1'), 'it loses a dollar');
  const e = d.where.edits[0];
  say(`   When ${d.input}:`, `\n     Thunder ${d.moves.thunder}`, `\n     ${t.name} ${d.moves.here}. $1 is gone (${d.breaks[0].says}: broken).`);
  say(`   ${e.file}, line ${e.line}:`, `\n     - ${e.was[0]}`, `\n     + ${e.now[0]}`, `\n   made from ${e.thunder.file}, line ${e.thunder.line}:`, `\n       ${e.thunder.text}`);
  const kept = d.asTest.text.split('\n')[0], runs = () => { const x = prove('--built', 'generated'); return { ...x, t: x.json.everywhere.report.targets[0] }; };
  must(readFileSync(rule, 'utf8').includes(kept), 'the test is in the Thunder file');
  const again = runs(); must(again.t.state === 'differs' && again.t.differences.some((x) => `Test "${x.test}":` === kept), 'the kept test fails on the changed code');
  must(thunder('build', 'Transfer.thunder', '--target', want).status === 0, 'it builds again');
  const fixed = runs(); must(fixed.status === 0 && fixed.t.state === 'agrees', 'the repaired code agrees');
  say('   The input is now a test in Transfer.thunder. It failed on the changed code; built again, it passes.\n');

  say('2. Now the rule itself is wrong, and the code made from it does what it says.');
  const kept2 = readFileSync(rule, 'utf8'); writeFileSync(rule, kept2.replace('recipient recipient + amount\n', 'recipient recipient + amount - $1\n'));
  must(thunder('build', 'Transfer.thunder', '--target', want).status === 0, 'the wrong rule builds');
  const w = prove('--built', 'generated', '--try', INPUT), wt = w.json.everywhere.report.targets[0], broken = w.json.claims.filter((c) => c.evidenceLevel === 'violated');
  must(w.status === 1 && wt.state === 'agrees' && w.json.fault?.in === 'rule' && w.json.fault.line === 9 && broken.some((c) => c.id === 'TRANSFER-1'), 'the fault is in the rule');
  say(`   ${broken.map((c) => `${c.id} (${c.says})`).join('\n   ')}: broken.`, `\n   ${wt.name} and Thunder agree on every input, so the code is not the problem.`, `\n   ${w.json.fault.file}, line ${w.json.fault.line}:`, `\n       ${w.json.fault.text}`);
  writeFileSync(rule, kept2); must(kept2.startsWith(good.trimEnd()), 'the rule is as it was');
  must(thunder('build', 'Transfer.thunder', '--target', want).status === 0 && runs().status === 0, 'the repaired rule holds');
  say('   Put back, every claim holds and the code agrees.');
  return 0;
}

try {
  const asked = process.argv[2]; if (asked && !FILES[asked]) { console.error(`I can show this in ${Object.keys(FILES).join(', ')}.`); process.exitCode = 2; } else {
    let code = show(asked ?? 'csharp'); if (code === 2 && !asked) { say('   Shown in TypeScript instead.\n'); rmSync(join(dir, 'generated'), { recursive: true }); code = show('typescript'); }
    process.exitCode = code;
  }
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { rmSync(dir, { recursive: true, force: true }); }
