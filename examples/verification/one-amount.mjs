#!/usr/bin/env node
// Every test passes, and one amount is still wrong. Thunder writes Transfer.thunder in a language, in a temporary folder. Then a
// line is hidden in that code: a transfer of exactly $7.31 says it went through, and no money moves.
//
//   1. the tests run on the changed code                 ─▶ they all pass: none of them tries $7.31
//   2. the same code is compared for every input         ─▶ $7.31 is found, run to be sure, and the line is shown
//
//   node examples/verification/one-amount.mjs             in Python
//   node examples/verification/one-amount.mjs typescript  in python, typescript, csharp, java, go, or rust
//
// It needs Z3 (https://github.com/Z3Prover/z3), which you install yourself. Nothing outside a temporary folder is changed. Exit
// code 0 means both steps went as described. 2 means Z3 or the language is missing, so nothing was shown. --json gives the facts.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = process.env.THUNDER_CLI ?? join(HERE, '../../compiler/src/cli.mjs');
// In each language: the file, the line of the accepted transfer, and what is hidden above it.
const pairs = 'T.newRecord(Outcome, "accepted", true, "sender", sender, "recipient", recipient)', is731 = 'T.compare("==", amount, T.money("7.31"))';
const HIDE = {
  python: ['Python', 'transfer.py', 'return Outcome(accepted=True', ['if amount == Money("7.31"):', '    return Outcome(accepted=True, sender=sender, recipient=recipient)']],
  typescript: ['TypeScript', 'transfer.ts', '["accepted", true]', [`if (${is731}) {`, '  return T.newRecord(Outcome, [["accepted", true], ["sender", sender], ["recipient", recipient]]);', '}']],
  csharp: ['C#', 'transfer.cs', '"accepted", true', [`if (${is731}) {`, `    return ${pairs};`, '}']],
  java: ['Java', 'app/Transfer.java', '"accepted", true', [`if (${is731}) {`, `    return ${pairs};`, '}']],
  go: ['Go', 'transfer.go', 'Py: "accepted", V: true', ['if T.Compare("==", amount, T.M("7.31")) {', '\treturn T.NewRecord(Outcome, T.Pair{Py: "accepted", V: true}, T.Pair{Py: "sender", V: sender}, T.Pair{Py: "recipient", V: recipient})', '}']],
  rust: ['Rust', 'm_transfer.rs', '("accepted", T::yes(true))', ['if T::yes_no(T::compare("==", amount.clone(), T::money("7.31"))) {', '    return T::new_record(kind_Outcome(), vec![("accepted", T::yes(true)), ("sender", sender.clone()), ("recipient", recipient.clone())]);', '}']],
};

const args = process.argv.slice(2), json = args.includes('--json'), want = args.find((a) => !a.startsWith('--')) ?? 'python';
if (!Object.hasOwn(HIDE, want)) { console.error(`Pick one: ${Object.keys(HIDE).join(', ')}`); process.exit(2); }
const [name, file, mark, hidden] = HIDE[want], say = (...t) => { if (!json) console.log(t.join('')); };
const must = (ok, what) => { if (!ok) throw new Error(`Not as expected: ${what}`); };

function show(dir) {
  const thunder = (...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return { status: r.status, out: r.stdout, err: r.stderr }; };
  const prove = (...a) => { const r = thunder('prove', 'Transfer.claims.json', '--built', 'generated', '--json', ...a); let j; try { j = JSON.parse(r.out); } catch { throw new Error(r.err || r.out); } return { status: r.status, claims: j.claims, code: j.everywhere?.report?.targets[0], reason: j.reason ?? j.claims?.find((c) => c.reason)?.reason }; };
  for (const f of ['Transfer.thunder', 'Transfer.claims.json']) cpSync(join(HERE, f), join(dir, f));
  const built = thunder('build', 'Transfer.thunder', '--target', want); must(built.status === 0, built.err);
  const at = join(dir, 'generated', want, file), lines = readFileSync(at, 'utf8').split('\n'), i = lines.findIndex((l) => l.includes(mark)); must(i > 0, `the accepted transfer is in ${file}`);
  const pad = lines[i].match(/^\s*/)[0]; lines.splice(i, 0, ...hidden.map((l) => pad + l)); writeFileSync(at, lines.join('\n'));

  const tests = prove(); if (tests.code?.state === 'not installed') { console.error(`Not shown: ${tests.code.why}`); return 2; }
  must(tests.status === 0 && tests.code.state === 'agrees' && tests.code.ran > 100, 'every test passes on the changed code');
  say(`A line is hidden in the ${name}. Exactly $7.31 says it went through, and no money moves.\n`);
  say(`1. The tests: ${tests.code.ran} of ${tests.code.ran} pass. Nothing looks wrong.`, '\n   thunder prove Transfer.claims.json --built generated\n');

  const proof = prove('--solver', 'z3'), d = proof.code?.differences?.[0];
  if (!d && proof.claims.every((c) => c.evidenceLevel === 'unverified')) { console.error(`Not shown: ${proof.reason}`); return 2; }
  must(proof.status === 1 && proof.code.state === 'differs', 'the changed code differs'); must(proof.claims.every((c) => c.evidenceLevel === 'proven'), 'the rule itself is proven');
  const e = d.where.edits[0]; must(d.where.by === 'edit' && e.file === file && e.now.some((l) => l.includes('7.31')) && d.input.includes('amount is $7.31 '), 'the amount and its line are found');
  say('2. Every input at once: one amount is wrong.', '\n   thunder prove Transfer.claims.json --built generated --solver z3\n');
  say(`   When ${d.input}:`, `\n     Thunder ${d.moves.thunder}`, `\n     ${name} ${d.moves.here}`, `\n     Breaks: ${d.breaks[0].says}`);
  say(`   ${e.file}, line ${e.line}:`, ...e.now.map((l) => `\n     + ${l}`));
  if (json) console.log(JSON.stringify({ language: name, tests: tests.code.ran, input: d.input, thunder: d.moves.thunder, here: d.moves.here, breaks: d.breaks[0].says, file: e.file, line: e.line, added: lines.slice(i, i + hidden.length).map((l) => l.slice(pad.length)) }, null, 2));
  return 0;
}

const dir = mkdtempSync(join(tmpdir(), 'thunder-one-amount-'));
try { process.exitCode = show(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
