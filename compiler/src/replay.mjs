// An example that breaks a claim, run again in the real Python, TypeScript, or JavaScript function (thunder prove --replay).
//
// This runs the person's own code, so it happens only when asked for. What it answers is compared with what Thunder's
// translation answered: the same, or not, and "not" is about the translation, never quietly dropped. The function's file
// is loaded as Python or Node would load it, in its own process with a time limit; that is a limit on time, not a sandbox.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findPython } from './core/project.mjs';
import { typescriptRunner } from './core/typescript-run.mjs';

const MARK = 'thunder-replay:';
const PYTHON = `import sys, json, importlib.util, os
path, name, args = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
sys.path.insert(0, os.path.dirname(path))
spec = importlib.util.spec_from_file_location("thunder_replay_target", path)
mod = importlib.util.module_from_spec(spec)
sys.modules["thunder_replay_target"] = mod
def tell(x): print("\\n${MARK}" + json.dumps(x))
try:
    spec.loader.exec_module(mod)
    fn = getattr(mod, name)
except Exception as e:
    tell({"notRun": f"{type(e).__name__}: {e}"}); sys.exit(0)
try:
    v = fn(*args)
    tell({"value": v} if v is None or isinstance(v, (bool, int, str)) else {"number": repr(v)} if isinstance(v, float) else {"other": type(v).__name__})
except Exception as e:
    tell({"stops": f"{type(e).__name__}: {e}"})
`;
const NODE = (path, name, args) => `const tell = (x) => console.log("\\n${MARK}" + JSON.stringify(x));
let fn;
try { const m = await import(${JSON.stringify(pathToFileURL(path).href)}); fn = m[${JSON.stringify(name)}] ?? m.default?.[${JSON.stringify(name)}]; if (typeof fn !== "function") throw new Error(${JSON.stringify(`${name} is not exported`)}); }
catch (e) { tell({ notRun: String(e?.message ?? e) }); process.exit(0); }
try { const v = await fn(...${JSON.stringify(args)}); tell(v === undefined || v === null ? { value: null } : typeof v === "number" ? { number: String(v) } : typeof v === "boolean" || typeof v === "string" ? { value: v } : { other: typeof v }); }
catch (e) { tell({ stops: String(e?.message ?? e) }); }
`;

const words = (r) => ('value' in r ? (r.value === null ? 'nothing' : r.value === true ? 'yes' : r.value === false ? 'no' : String(r.value)) : 'number' in r ? (/^-?\d+\.0$/.test(r.number) ? r.number.slice(0, -2) : r.number) : null);

/**
 * Run `name` in the file at `path` with a broken claim's example ({ values, answer, stops }). `inputs` is the order the
 * function takes them in. Gives { ran: true, same, answer | stops } or { ran: false, reason }.
 */
export function replayExample({ path, language, name, inputs, example, timeout = 10000 }) {
  const no = (reason) => ({ ran: false, reason }), file = resolve(path), args = inputs.map((x) => example.values[x]);
  if (!['python', 'typescript', 'javascript'].includes(language)) return no(`Thunder can run an example again in Python, TypeScript, and JavaScript, not in ${language}.`);
  // A list of whole numbers is handed over as one (JSON keeps each number exactly up to 2^53, and the example says so).
  const wholes = (v) => Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isSafeInteger(x));
  if (args.some((v) => Array.isArray(v) && !wholes(v))) return no('An input is a list with a value Thunder can\'t hand over exactly.');
  if (args.some((v) => v !== null && typeof v === 'object' && !wholes(v))) return no('An input is a record, and Thunder can only hand over single values.');
  if (args.some((v, i) => typeof v === 'string' && /^-?\d+\.\d+$/.test(v) && example.exact?.includes(inputs[i]))) return no('An input is money or an exact decimal, which this language has no value for.');
  let r;
  if (language === 'python') {
    const py = findPython(); if (py.error) return no(py.error);
    r = spawnSync(py.cmd, ['-B', '-c', PYTHON, file, name, JSON.stringify(args)], { encoding: 'utf8', timeout });
  } else {
    const ts = language === 'typescript' ? typescriptRunner() : { args: [] }; if (ts.error || !ts.args) return no(ts.error ?? 'Running TypeScript here needs Node 22.6 or newer.');
    r = spawnSync(process.execPath, [...ts.args, '--input-type=module', '-e', NODE(file, name, args)], { encoding: 'utf8', timeout, env: { ...process.env, NODE_NO_WARNINGS: '1' } });
  }
  if (r.error?.code === 'ETIMEDOUT') return no(`It did not finish in ${timeout / 1000} seconds.`);
  const line = String(r.stdout ?? '').split('\n').filter((l) => l.startsWith(MARK)).at(-1);
  if (!line) return no(`It ended without an answer${r.stderr ? `: ${r.stderr.trim().split('\n').at(-1)}` : '.'}`);
  const said = JSON.parse(line.slice(MARK.length));
  if (said.notRun) return no(`${path} could not be loaded: ${said.notRun}`);
  if ('stops' in said) return { ran: true, same: example.stops != null, stops: said.stops };
  const answer = words(said);
  if (answer === null) return no(`It answered with a ${said.other}, which Thunder does not compare.`);
  return { ran: true, same: example.stops == null && answer === String(example.answer), answer };
}
