// The fair comparison's harness for the Thunder engine (fair.mjs): compiles the program in this process, makes the
// inputs, runs the warm-up batches, says "ready", then runs one batch for each "run" line on stdin.
//   node fair_engine.mjs <program.thunder> <make> <work> <seed> <size> <warmups>
// Prints one JSON line per batch: its time (ns) and its answer. A Thunder error is printed in Thunder words on
// stderr, and the process exits 1.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';
import { compileCore } from '../../../compiler/src/core/index.mjs';
import { engineForCalls } from '../../../compiler/src/core/engine-core.mjs';

const [file, makeName, workName, ...nums] = process.argv.slice(2);
const [seed, size, warmups] = nums.map(Number);

const r = compileCore(readFileSync(file, 'utf8'), { file: basename(file) });
if (!r.ok) { console.error(r.diagnostics.map((d) => `line ${d.line}: ${d.message}`).join('\n')); process.exit(1); }
// No step limit: the batch is meant to run to the end.
const eng = engineForCalls({ results: [{ ...r, module: 'main', kind: 'src' }], steps: null });
if (eng.failed) { console.error(eng.failed); process.exit(1); }
const mod = eng.mods[0];
const fn = (py) => r.info.funcs.find((f) => f.py === py) ?? (() => { console.error(`the program has no ${py}`); process.exit(1); })();
const [make, work] = [fn(makeName), fn(workName)];
const fail = (e) => { console.error(eng.stopOf(e)?.message ?? String(e?.message ?? e)); process.exit(1); };

let data;
try {
  const t0 = process.hrtime.bigint();
  data = eng.call(mod, make, [BigInt(seed), BigInt(size)]);
  const makeNs = Number(process.hrtime.bigint() - t0);
  for (let i = 0; i < warmups; i++) eng.call(mod, work, [data]);
  process.stdout.write(`${JSON.stringify({ ready: true, make_ns: makeNs })}\n`);
} catch (e) { fail(e); }

for await (const line of createInterface({ input: process.stdin })) {
  const cmd = line.trim();
  if (cmd === 'end') break;
  if (cmd !== 'run') continue;
  try {
    const t0 = process.hrtime.bigint();
    const got = eng.call(mod, work, [data]);
    const ns = Number(process.hrtime.bigint() - t0);
    process.stdout.write(`${JSON.stringify({ ns, result: got })}\n`);
  } catch (e) { fail(e); }
}
process.exit(0);
