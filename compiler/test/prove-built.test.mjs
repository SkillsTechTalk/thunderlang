// The code Thunder wrote, proved to answer as the rule does for every input: what is proved, what is found, and what is
// refused. A proof must never be wrong, so altered code that is "Proven" is run, and has to agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileCore } from '../src/core/index.mjs';
import { NotRead, readGenerated } from '../src/core/read-generated.mjs';
import { claimsEverywhere } from '../src/claims-everywhere.mjs';
import { claimModel, readClaims, valuesText, varsFor } from '../src/claims.mjs';
import { proveBuilt } from '../src/prove-built.mjs';
import { findZ3 } from '../src/solver-z3.mjs';
import { randomRule, rng } from './support/random-rules.mjs';

const z3 = findZ3();
if (z3.missing && process.env.THUNDER_REQUIRE_Z3) throw new Error(`These tests need Z3: ${z3.missing}`);
const opts = { skip: z3.missing ? 'Z3 is not installed' : false, timeout: 300000 };
const HERE = dirname(fileURLToPath(import.meta.url)), EX = join(HERE, '../../examples/verification'), CLI = join(HERE, '../src/cli.mjs');
const example = (name) => [[{ path: `${name}.thunder`, source: readFileSync(join(EX, `${name}.thunder`), 'utf8') }], readClaims(readFileSync(join(EX, `${name}.claims.json`), 'utf8')).claims];
const about = (source, name, inputs = {}) => [[{ path: 'R.thunder', source }], { schema: 'thunder-claims-v1', rule: { file: 'R.thunder', name, version: null }, inputs, given: [], claims: [] }];
const put = (code, end, from, to) => { const f = Object.keys(code).find((x) => x.endsWith(end)); assert.ok(code[f].includes(from), from); code[f] = code[f].replace(from, () => to); };
const ALL = ['python', 'typescript', 'csharp', 'java', 'go', 'rust'];
const CHARGE = `An Outcome has:
  ok is yes or no
  fee is money

To charge with amount as money and days as whole number and member as yes/no and cap as optional money:
  Set base to $5 when member otherwise $8
  If days is more than 30 or not member and amount is more than $50:
    Increase base by 7% of amount
  Otherwise if amount is positive:
    Decrease base by $1
  Stop "too much" when cap is not nothing and base is more than cap
  Give an Outcome with ok no and fee $0 when days mod 7 is 0
  Give an Outcome with ok (early with days) is yes and fee round base to 1 places

To early with days as whole number:
  Give days is between 0 and 30
`, LIMITS = { amount: { from: '0', to: '1000' }, days: { from: 0, to: 60 } };

test('the code for the example rules is proved in all six languages, also where they are not installed', opts, async () => {
  for (const [files, set] of [example('Transfer'), example('Refund'), about(CHARGE, 'charge', LIMITS)]) {
    const r = await proveBuilt(files, set); assert.ok(r.ok, r.reason);
    assert.deepEqual(r.results.map((x) => [x.target, x.status, x.reason]), ALL.map((t) => [t, 'proven', null]));
    assert.match(r.trusted.join(), /small runtime/);
  }
});

test('random rules: the code is proved in every language, or there are too many ways through', opts, async () => {
  const seen = { proven: 0, incomplete: 0 };
  for (let seed = 1; seed <= 14; seed++) {
    const r = await proveBuilt(...about(randomRule(seed), 'decide', { amount: { from: -100, to: 100 } })); if (!r.ok) { assert.match(r.reason, /ways through|deeper than/); continue; }
    for (const x of r.results) { assert.ok(x.status === 'proven' || /ways through/.test(x.reason), `seed ${seed}, ${x.target}: ${x.reason} ${JSON.stringify(x.example)}`); seen[x.status]++; }
  }
  assert.ok(seen.proven > 60, JSON.stringify(seen));
});

test('altered code is never proved by mistake: what is called the same is run, and what is called different was run', opts, async () => {
  const turn = [['">"', '">="'], ['"<="', '"<"'], ['||', '&&'], ['&&', '||'], ['T.add', 'T.sub'], ['T.sub', 'T.add'], ['30n', '31n'], ['"5"', '"6"'], ['"8"', '"8.00"'], ['"0.07"', '"0.08"'], ['!member', 'member'], ['false', 'true'], ['2n', '1n'], ['1n', '2n'], ['7n', '8n'], ['"too much"', '"too many"'], ['!==', '==='], ['amount', 'base'], ['true', 'false']];
  const [files, set] = about(CHARGE, 'charge', LIMITS), next = rng(5), seen = { proven: 0, violated: 0, incomplete: 0 }, tried = new Set();
  const total = () => seen.proven + seen.violated + seen.incomplete;
  while (total() < 14) {
    const first = !total(), [from, to] = first ? ['"8"', '"8.00"'] : turn[Math.floor(next() * turn.length)], nth = first ? 0 : Math.floor(next() * 4), alter = (text) => {
      const at = text.indexOf('export function charge('), end = text.indexOf('export const THUNDER_TESTS'); let i = at; for (let k = 0; k <= nth; k++) { i = text.indexOf(from, i + 1); if (i < 0 || i > end) return null; }
      return text.slice(0, i) + to + text.slice(i + from.length);
    };
    const key = `${from} ${nth}`; if (tried.has(key)) continue; tried.add(key); let made = true;
    const r = await proveBuilt(files, set, { targets: ['typescript'], change: (_, code) => { const t = alter(code['r.ts']); if (t) code['r.ts'] = t; else made = false; } }); if (!made) continue;
    const [x] = r.results, says = `${from} to ${to} (${nth}): ${x.reason} ${JSON.stringify(x.example)}`; seen[x.status]++;
    assert.doesNotMatch(x.reason ?? '', /problem in Thunder/, says);
    if (x.status === 'violated') assert.notEqual(x.example.thunder, x.example.here, says);
    if (x.status === 'proven') { const run = claimsEverywhere(files, set, { targets: ['typescript'], change: (_, out) => { const f = join(out, 'r.ts'); writeFileSync(f, alter(readFileSync(f, 'utf8'))); } }); assert.equal(run.report.targets[0].state, 'agrees', says); }
  }
  assert.ok(seen.violated >= 8 && seen.proven >= 1, JSON.stringify(seen));
});

test('a change the tests miss is found by the proof, run in the language, and named with its line', opts, () => {
  const dir = mkdtempSync(join(tmpdir(), 'thunder-prove-built-'));
  try {
    for (const f of ['Transfer.thunder', 'Transfer.claims.json']) cpSync(join(EX, f), join(dir, f));
    const thunder = (...a) => { const r = spawnSync(process.execPath, [CLI, ...a], { cwd: dir, encoding: 'utf8' }); return { ...r, json: () => JSON.parse(r.stdout) }; };
    assert.equal(thunder('build', 'Transfer.thunder', '--target', 'typescript').status, 0);
    const code = join(dir, 'generated/typescript/transfer.ts'), was = readFileSync(code, 'utf8'), prove = (...a) => thunder('prove', 'Transfer.claims.json', '--built', 'generated', ...a);
    const good = prove('--solver', 'z3'); assert.equal(good.status, 0, good.stderr); assert.match(good.stdout, /Proven: transfer\.ts answers as the rule does, for every input\./); assert.match(good.stdout, /Proven covers every input above/);
    const line = was.split('\n').find((l) => l.includes('T.add(recipient, amount)'));
    writeFileSync(code, was.replace(line, () => `      if (T.compare("==", amount, T.money("7.31"))) {\n        return T.newRecord(Outcome, [["accepted", true], ["sender", sender], ["recipient", recipient]]);\n      }\n${line}`));
    assert.equal(prove().status, 0, 'the inputs that ran do not show it');
    const bad = prove('--solver', 'z3', '--json'); assert.equal(bad.status, 1); const t = bad.json().everywhere.report.targets[0], d = t.differences[0];
    assert.deepEqual([t.state, t.proof.evidenceLevel, d.where.by, d.where.edits[0].file], ['differs', 'violated', 'edit', 'transfer.ts']); assert.match(d.input, /amount is \$7\.31/); assert.ok(d.breaks.length); assert.notEqual(d.thunder, d.here); assert.notEqual(d.moves?.thunder, d.moves?.here ?? null, 'two descriptions that read the same are not shown');
    // Around the functions, and next to them.
    writeFileSync(code, `${was}\nconst extra = 1;\n`); const around = prove('--solver', 'z3'); assert.equal(around.status, 0); assert.match(around.stdout, /Not proved for every input: The code around the functions was changed/); assert.match(around.stdout, /Where it does not say Proven/);
    writeFileSync(code, was); writeFileSync(join(dir, 'generated/typescript/more.ts'), 'export {};\n'); assert.match(prove('--solver', 'z3').stdout, /Thunder did not write this file, and the code could use it\. \(more\.ts\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('code the reader does not know is refused, never guessed', opts, async () => {
  const [files, set] = example('Transfer'), why = async (target, end, from, to) => { const x = (await proveBuilt(files, set, { targets: [target], change: (_, c) => put(c, end, from, to) })).results[0]; assert.equal(x.status, 'incomplete', `${from} to ${to}`); return x.reason; };
  const py = (from, to) => why('python', 'transfer.py', from, to), ts = (from, to) => why('typescript', 'transfer.ts', from, to);
  assert.match(await py('return Outcome(accepted=False', 'print("x"); return Outcome(accepted=False'), /not read back|not expected/);
  assert.match(await py('    if amount <= Money("0")', '    Money = 3\n    if amount <= Money("0")'), /value of (?:this|the) rule|changed/);
  assert.match(await py('amount <= Money("0")', 'amount < Money("0") < sender'), /read back only as/);
  assert.match(await py('amount <= Money("0")', 'amount <= Money(f"0")'), /not read back/);
  assert.match(await py('amount <= Money("0")', 'amount <= 1'), /not modeled/);
  assert.match(await py('from thunder_runtime import Money', 'from other import Money'), /around the functions/);
  assert.match(await py('class Outcome:', 'class Outcome(dict):'), /around the functions/);
  assert.match(await ts('T.add(recipient, amount)', 'T.twice(recipient, amount)'), /T\.twice is not read back/);
  assert.match(await ts('T.add(recipient, amount)', 'T.add(recipient, helper(amount))'), /calls helper, which is not in this file/);
  assert.match(await ts('"sender", sender', '"sender", sender, 1'), /expected/);
  assert.match(await ts('throw T.fail(e)', 'return null'), /around the rule|not end/);
  assert.match(await why('go', 'transfer.go', 'T.M("0")', 'T.I(010)'), /not read back|not something|expected/);
  // A loop in the rule itself is not modeled, and the file says so.
  const loop = await proveBuilt(...about('To add up with n as whole number:\n  Set total to 0\n  For each x from 1 to n:\n    Increase total by x\n  Give total\n', 'add up')); assert.equal(loop.ok, false); assert.match(loop.reason, /loop/i);
  assert.throws(() => readGenerated('', 'cobol'), NotRead);
});

test('one function that cannot be read does not hide the others, and two with one name count as none', () => {
  const recs = compileCore(CHARGE, { file: 'R.thunder' }).program.body.filter((b) => b.k === 'record');
  const r = readGenerated('def a(x):  # thunder:1\n    return x + 1  # thunder:2\n\ndef b(x):  # thunder:4\n    for y in x:  # thunder:5\n        pass\n\ndef c(x):  # thunder:8\n    return x  # thunder:9\n\ndef c(x):  # thunder:8\n    return 1  # thunder:9\n', 'python', recs);
  assert.ok(r.functions.get('a').func); assert.match(r.functions.get('b').problem, /for y in x/); assert.equal(r.functions.get('b').line, 5); assert.match(r.functions.get('c').problem, /twice/); assert.match(r.types.get('Outcome'), /not what Thunder writes/);
  assert.equal(r.functions.get('a').func.body[0].line, 2);
});

test('an example with an optional input is written and run as it was given', () => {
  const [files, set] = about(CHARGE, 'charge', LIMITS), m = claimModel(files, set), v = { amount: '10', days: 3, member: false, cap: '2' };
  assert.match(valuesText(m, v), /cap is \$2/); assert.equal(varsFor(m, v).get('i3.nothing'), false); assert.equal(varsFor(m, { ...v, cap: null }).get('i3.nothing'), true); assert.equal(varsFor(m, { ...v, amount: null }), null);
  const r = claimsEverywhere(files, set, { targets: ['typescript'], examples: [{ values: v }], change: (_, out) => { const f = join(out, 'r.ts'); writeFileSync(f, readFileSync(f, 'utf8').replace('T.compare(">", base, cap)', 'T.compare(">", base, T.money("100"))')); } });
  const d = r.report.targets[0].differences.find((x) => /cap is \$2/.test(x.input)); assert.equal(d.thunder, 'stops: too much');
  const said = claimsEverywhere(files, set, { targets: ['typescript'], examples: [{ values: v }], change: (_, out) => { const f = join(out, 'r.ts'); writeFileSync(f, readFileSync(f, 'utf8').replace('"too much"', '"no"')); } });
  assert.equal(said.report.targets[0].state, 'differs', 'stopping with another message is another answer');
});
