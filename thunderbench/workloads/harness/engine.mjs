// The harness for the Thunder engine: compiles the program in this process, then calls its functions directly.
//   node engine.mjs <program.thunder> <workload> <seed> <size> <warmups> <samples>
// Prints one JSON line: the answer, the time to make the inputs, and one time per measured batch (ns). A Thunder
// error is printed in Thunder words on stderr, and the process exits 1.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { compileCore } from '../../../compiler/src/core/index.mjs';
import { engineForCalls } from '../../../compiler/src/core/engine-core.mjs';

const WORKLOADS = { refunds: ['make_requests', 'decide_refunds'], invoices: ['make_invoices', 'total_invoices'], orders: ['make_orders', 'sum_orders'] };
const [file, workload, ...nums] = process.argv.slice(2);
const [seed, size, warmups, samples] = nums.map(Number);

const r = compileCore(readFileSync(file, 'utf8'), { file: basename(file) });
if (!r.ok) { console.error(r.diagnostics.map((d) => `line ${d.line}: ${d.message}`).join('\n')); process.exit(1); }
// No step limit: the batch is meant to run to the end.
const eng = engineForCalls({ results: [{ ...r, module: 'main', kind: 'src' }], steps: null });
if (eng.failed) { console.error(eng.failed); process.exit(1); }
const mod = eng.mods[0];
const fn = (py) => r.info.funcs.find((f) => f.py === py) ?? (() => { throw new Error(`the program has no ${py}`); })();
const [make, work] = WORKLOADS[workload].map(fn);

try {
  let t0 = process.hrtime.bigint();
  const data = eng.call(mod, make, [BigInt(seed), BigInt(size)]);
  const makeNs = Number(process.hrtime.bigint() - t0);
  let answer = null;
  for (let i = 0; i < warmups; i++) answer = eng.call(mod, work, [data]);
  const times = [];
  for (let i = 0; i < samples; i++) {
    t0 = process.hrtime.bigint();
    const got = eng.call(mod, work, [data]);
    times.push(Number(process.hrtime.bigint() - t0));
    // Every answer is kept and compared, so no batch can be skipped as unused.
    if (answer !== null && got !== answer) { console.error(`batches gave different answers: ${answer} and ${got}`); process.exit(1); }
    answer = got;
  }
  console.log(JSON.stringify({ result: answer, make_ns: makeNs, samples_ns: times }));
} catch (e) {
  console.error(eng.stopOf(e)?.message ?? String(e?.message ?? e));
  process.exit(1);
}
