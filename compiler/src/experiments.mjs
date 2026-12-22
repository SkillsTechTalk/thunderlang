// thunder experiment wasm | native <file>: two ways to run a small part of Thunder without any of the six languages.
// An experiment, and said so in every result: it can change or go away. (docs/experiments.md)
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileCore } from './core/index.mjs';
import { toIr } from './core/ir.mjs';
import { runIr, value, say, TooLong } from './core/ir-run.mjs';
import { toSmall } from './core/small.mjs';
import { edge, runWasm, MIN, MAX } from './core/small-run.mjs';
import { toWasm } from './core/to-wasm.mjs';
import { toLlvm, cHeader, cTester } from './core/to-llvm.mjs';
import { dice, literals, make } from './ir-check.mjs';

const ROUNDS = 20000, USE = 'Use: thunder experiment wasm|native <file.thunder> [--out <folder>] [--check] [--runs 1000] [--seed 1] [--json]';
/** What a program needs to know about the module: names, kinds, texts, and where each stop is. Never the steps. */
export const about = (small) => ({ schema: small.schema, file: small.file, functions: small.functions.map((f) => ({ name: f.name, says: f.says, line: f.at, inputs: f.inputs.map((p) => ({ name: p.name, says: p.says, k: p.k })), gives: f.gives })), texts: small.texts, sites: small.sites });

/** Turns LLVM text into machine code with the clang on this computer. `clang` is a program you already have: nothing is downloaded. */
function clang(args, cwd) {
  const r = spawnSync(process.env.THUNDER_CLANG || 'clang', args, { cwd, encoding: 'utf8', timeout: 120000 });
  if (r.error?.code === 'ENOENT') return { missing: 'clang is not on this computer. It comes with Xcode\'s command line tools and with LLVM.' };
  return r.status === 0 ? { ok: true } : { failed: (r.stderr || r.error?.message || 'clang stopped').slice(0, 2000) };
}

/**
 * The same inputs to the reference evaluator and to the module. `runAll(rows)` gives, for each [f, inputs], { gives } or { stops }.
 * Results: [{ name, line, result: 'same' | 'different' | 'not compared', runs, tooBig, tooLong, example }].
 */
export async function checkSmall(ir, small, runAll, { runs = 1000, seed = 1 } = {}) {
  const roll = dice(seed), seen = literals(ir), e = edge(small), fits = (f, given) => { try { f.inputs.forEach((p, i) => e.into(p.k, given[i])); return true; } catch { return false; } }, rows = [], edges = [MIN, MIN + 1n, -1n, 0n, 1n, MAX - 1n, MAX, 3037000500n];
  for (const f of small.functions) { const inputs = ir.functions.find((x) => x.name === f.name).inputs; for (let i = 0; i < (inputs.length ? runs : 1); i++) { const given = inputs.map((p) => (p.kind.k === 'whole' && roll(8) === 0 ? edges[roll(edges.length)] : make(p.kind, roll, seen, ir))); if (fits(f, given)) rows.push([f, given]); } }
  const got = await runAll(rows), out = new Map(small.functions.map((f) => [f, { name: f.says, line: f.at, result: 'not compared', runs: 0, tooBig: 0, tooLong: 0 }]));
  rows.forEach(([f, given], i) => {
    const o = out.get(f), b = got[i]; if (b.stops?.tooBig) { o.tooBig++; return; } if (b.stops?.tooLong) { o.tooLong++; return; }
    let a; try { a = runIr(ir, f.name, given.map((v) => value(v, ir))); } catch (e) { if (!(e instanceof TooLong)) throw e; o.tooLong++; return; }
    const words = (x) => (x.stops ? `stops on line ${x.stops.line}: ${x.stops.says}` : `gives ${x.says}`), want = words(a.stops ? a : { says: say(a.gives) }), is = words(b); o.runs++; if (o.result !== 'different') o.result = 'same';
    if (want !== is) { const inputs = f.inputs.map((p, k) => `${p.says} is ${typeof given[k] === 'string' ? JSON.stringify(given[k]) : say(value(given[k], ir))}`).join(', '); if (o.result === 'same' || inputs.length < o.example.inputs.length) o.example = { inputs, reference: want, module: is }; o.result = 'different'; }
  });
  return [...out.values()];
}
export const wasmRunner = (bytes, small) => async (rows) => { const { call } = await runWasm(bytes, small, { rounds: ROUNDS }); return rows.map(([f, given]) => call(f.name, given)); };
/** Builds the machine code with a small C program around it, in a folder of its own, and runs that. */
export const nativeRunner = (small) => async (rows) => {
  const d = mkdtempSync(join(tmpdir(), 'thunder-native-'));
  try {
    writeFileSync(join(d, 'small.ll'), toLlvm(small)); writeFileSync(join(d, 'thunder_small.h'), cHeader(small)); writeFileSync(join(d, 'tester.c'), cTester(small));
    const c = clang(['-O2', '-Wno-override-module', '-o', 'tester', 'small.ll', 'tester.c'], d); if (!c.ok) throw new Error(c.missing ?? c.failed);
    const e = edge(small), at = new Map(small.functions.map((f, i) => [f, i])), input = rows.map(([f, given]) => [at.get(f), ...f.inputs.map((p, i) => e.into(p.k, given[i]))].join(' ')).join('\n');
    const r = spawnSync(join(d, 'tester'), [String(ROUNDS)], { input: `${input}\n`, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120000 }), lines = (r.stdout ?? '').trim().split('\n'); if (r.status !== 0 || lines.length !== rows.length) throw new Error(`The machine code stopped early (${r.signal ?? r.status}).`);
    return rows.map(([f], i) => { const [bad, x, v] = lines[i].split(' '); return bad === '1' ? { stops: e.stopped(Number(x), BigInt(v)) } : { says: e.say(f.gives, x) }; });
  } finally { rmSync(d, { recursive: true, force: true }); }
};

export async function experimentCommand(args, { out = console.log, err = console.error } = {}) {
  const takes = new Set(['--out', '--runs', '--seed']), opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; }, plain = args.filter((a, i) => !a.startsWith('--') && !takes.has(args[i - 1])), [kind, file] = plain;
  const bad = args.find((a) => a.startsWith('--') && !['--out', '--runs', '--seed', '--check', '--json'].includes(a)), runs = Number(opt('--runs') ?? 1000), seed = Number(opt('--seed') ?? 1), json = args.includes('--json'), folder = opt('--out');
  if (bad || !['wasm', 'native'].includes(kind) || !file || plain.length > 2 || (args.includes('--out') && (!folder || folder.startsWith('--'))) || !Number.isInteger(runs) || runs < 1 || runs > 1e6 || !Number.isInteger(seed)) { err(`${bad ? `thunder experiment: I don't know ${bad}.\n` : ''}${USE}`); return 2; }
  let text; try { text = readFileSync(file, 'utf8'); } catch { err(`thunder experiment: there is no file ${file}.`); return 2; }
  const r = compileCore(text, { file: basename(file) }); if (!r.ok) { for (const d of r.diagnostics) err(`${file}, line ${d.line}: ${d.message}  [${d.code}]`); return 2; }
  const ir = toIr(r), small = toSmall(ir), name = basename(file).replace(/\.thunder$/i, ''), where = kind === 'wasm' ? 'WebAssembly' : 'machine code', files = [];
  if (!small.functions.length) { err(`Nothing in ${file} fits this experiment yet:`); for (const l of small.left) err(`  ${l.name}, line ${l.line}: ${l.why}`); return 3; }
  const bytes = kind === 'wasm' ? toWasm(small) : null;
  if (folder) {
    mkdirSync(folder, { recursive: true }); const put = (n, t) => { writeFileSync(join(folder, n), t); files.push(join(folder, n)); };
    put(`${name}.json`, `${JSON.stringify(about(small), null, 2)}\n`);
    if (kind === 'wasm') { put(`${name}.wasm`, bytes); put('thunder-run.mjs', readFileSync(new URL('./core/small-run.mjs', import.meta.url))); }
    else { put(`${name}.ll`, toLlvm(small, { folder: dirname(resolve(file)) })); put('thunder_small.h', cHeader(small)); const c = clang(['-O2', '-c', '-g', '-Wno-override-module', '-o', `${name}.o`, `${name}.ll`], folder); if (!c.ok) { err(`thunder experiment: ${c.missing ?? c.failed}`); return 3; } files.push(join(folder, `${name}.o`)); }
  }
  let checked = null; if (args.includes('--check') || !folder) { try { checked = await checkSmall(ir, small, kind === 'wasm' ? wasmRunner(bytes, small) : nativeRunner(small), { runs, seed }); } catch (e) { err(`thunder experiment: ${e.message}`); return 3; } }
  const wrong = checked?.some((c) => c.result === 'different'), code = wrong ? 1 : small.left.length || checked?.some((c) => c.result !== 'same') ? 3 : 0;
  if (json) { out(JSON.stringify({ schema: 'thunder-experiment-v1', kind, file, experimental: true, ...(bytes ? { bytes: bytes.length } : {}), files, functions: small.functions.map((f) => f.says), left: small.left, ...(checked ? { evidence: 'tested', runs, seed, checked } : {}) }, null, 2)); return code; }
  out(`An experiment: ${where} for the functions that fit.${bytes ? ` ${bytes.length} bytes.` : ''}`);
  for (const f of checked ?? []) { out(f.result === 'same' ? `  ✓ ${f.name}: the same as Thunder's reference on ${f.runs} inputs${f.tooBig ? ` (${f.tooBig} more needed over 64 bits, and it stopped)` : ''}${f.tooLong ? ` (${f.tooLong} ran too long to compare)` : ''}.` : f.result === 'different' ? `  ✗ ${f.name}: different when ${f.example.inputs}.\n      The reference ${f.example.reference}\n      The ${where} ${f.example.module}` : `  ? ${f.name}: not compared. No run was short and small enough.`); }
  if (!checked) for (const f of small.functions) out(`  ${f.says}`);
  for (const l of small.left) out(`  – ${l.name}: left out. ${l.why} (line ${l.line})`);
  for (const f of files) out(`  wrote ${f}`);
  if (checked) out(wrong ? '\nA difference is a fault in Thunder, not in your program. Please report it.' : '\nTested: the same on these inputs. This is not a proof for every input.');
  return code;
}
