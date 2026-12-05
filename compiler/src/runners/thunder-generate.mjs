// Proof by running, JavaScript inputs: when code has no tests Thunder can run, call each exported function that looks
// free of side effects with inputs made from the values its own body mentions (each number, one either side, 0, empty
// text, null, undefined, true/false). Run under thunder-trace.cjs, which records what happened.
//   node --require thunder-trace.cjs thunder-generate.mjs <root> [maxCalls]
import { readdirSync, statSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseProgram } from '../flow/ts-parse.mjs';

const root = realpathSync(process.argv[2]);
const cap = Number(process.argv[3] || 200);
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'coverage']);
const TEST = /(^|\/)(test|tests|__tests__|spec|specs|fixtures?)\/|\.(test|spec)\.[cm]?js$/;
// A function is called only when its text names nothing that reaches outside: no modules, files, network, processes,
// timers, randomness, or evaluation of text as code.
const UNSAFE = /\b(require|import|fetch|process|globalThis|window|document|fs|child_process|setTimeout|setInterval|setImmediate|Promise|XMLHttpRequest|WebSocket|eval|Function|Math\.random|Date|crypto|console|this|async|await|yield|while)\b/;

// The globals such a function may use. Any other name it uses must be its own, or a safe part of the same file.
const SAFE_GLOBALS = new Set('undefined NaN Infinity Math Number String Boolean BigInt Array Object JSON Map Set WeakMap WeakSet RegExp Symbol Intl Error TypeError RangeError SyntaxError EvalError URIError AggregateError ReferenceError parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI arguments structuredClone'.split(' '));

function walk(n, visit, inClass = false) {
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)) { for (const x of n) walk(x, visit, inClass); return; }
  if (n.type) visit(n, inClass);
  const inside = inClass || n.type === 'Class' || n.type === 'ClassExpr' || Array.isArray(n.members);
  for (const [k, v] of Object.entries(n)) if (k !== 'line' && v && typeof v === 'object') walk(v, visit, inside);
}
const patternNames = (p, out = []) => {
  if (!p) return out;
  if (p.type === 'Id') out.push(p.name);
  else if (p.type === 'Default') patternNames(p.target, out);
  else if (p.type === 'Rest') patternNames(p.arg, out);
  else if (p.type === 'ObjPat') for (const x of p.props) patternNames(x.rest ?? x.value, out);
  else if (p.type === 'ArrPat') for (const x of p.elems) patternNames(x, out);
  return out;
};

/**
 * The exported functions of one file that are safe to call: name -> true. Read from the parsed file, not from the
 * function's text alone, so a helper or an imported name that reaches outside (under any alias) rules it out.
 */
function safeExports(source) {
  let ast;
  try { ast = parseProgram(source); } catch { return new Set(); }
  const bind = new Map(); // name -> [nodes it can be]
  const bad = new Set(); // imported names, and names made in ways not read here
  const add = (name, node) => { if (!bind.has(name)) bind.set(name, []); bind.get(name).push(node); };
  const exported = new Map(); // exported name -> local name or node
  const top = (s) => {
    if (!s) return;
    if (s.type === 'Import') { for (const x of s.names) bad.add(x.local); return; }
    if (s.type === 'Export') {
      if (s.decl) { top(s.decl); if (s.isDefault) exported.set('default', s.decl); else if (s.decl.type === 'Var') for (const d of s.decl.decls) for (const x of patternNames(d.id)) exported.set(x, x); else if (s.decl.name) exported.set(s.decl.name, s.decl.name); }
      else if (s.expr) exported.set('default', s.expr);
      else if (!s.from) for (const x of s.names ?? []) exported.set(x.exported, x.local);
      return;
    }
    if (s.type === 'Function' || s.type === 'Class') { if (s.name) add(s.name, s); return; }
    if (s.type === 'Var') for (const d of s.decls) { if (d.id.type === 'Id') add(d.id.name, d.init ?? { type: 'Lit', value: undefined }); else for (const x of patternNames(d.id)) { add(x, d.init); } }
  };
  for (const s of ast.body) top(s);
  walk(ast.body, (n) => {
    if (n.type !== 'Assign') return;
    if (n.left.type === 'Id') add(n.left.name, n.right);
    else if (n.left.type !== 'Member') for (const x of patternNames(n.left)) bad.add(x);
    else if (n.left.prop && (n.left.object.name === 'exports' || (n.left.object.object?.name === 'module' && n.left.object.prop === 'exports'))) exported.set(n.left.prop, n.right);
    else if (n.left.object.name === 'module' && n.left.prop === 'exports') {
      exported.set('default', n.right);
      for (const p of n.right.props ?? []) if (p.key != null) exported.set(String(p.key), p.value);
    }
  });
  const known = new Map();
  const safeName = (name) => {
    if (bad.has(name)) return false;
    if (!bind.has(name)) return null;
    if (!known.has(name)) {
      known.set(name, true); // a function that calls itself
      const ok = bind.get(name).every(safe);
      known.set(name, ok);
      if (!ok) for (const [k, v] of known) if (v) known.delete(k); // judged again without that assumption
    }
    return known.get(name);
  };
  const safe = (node) => {
    let ok = true;
    const own = new Set();
    walk(node, (n) => {
      for (const p of [...(n.params ?? []), n.param]) for (const x of patternNames(p)) own.add(x);
      if (n.type === 'Var') for (const d of n.decls) for (const x of patternNames(d.id)) own.add(x);
      if ((n.type === 'Function' || n.type === 'Class') && n.name) own.add(n.name);
    });
    walk(node, (n, inClass) => {
      if (!ok) return;
      if (n.type === 'Unknown' || n.type === 'Await' || n.type === 'Tagged' || n.isAsync) ok = false;
      else if (n.type === 'This' && !inClass) ok = false;
      else if (n.type === 'Member' && ['constructor', 'prototype', '__proto__'].includes(n.prop)) ok = false;
      else if (n.type === 'Member' && n.object.name === 'Math' && n.prop === 'random') ok = false;
      else if (n.type === 'Member' && n.prop == null && n.object.type === 'Id' && SAFE_GLOBALS.has(n.object.name) && !own.has(n.object.name)) ok = false;
      else if (n.type === 'Id') {
        const s = safeName(n.name);
        if (s === false || (s === null && !own.has(n.name) && !SAFE_GLOBALS.has(n.name) && !(inClass && (n.name === 'super' || n.name === '#private')))) ok = false;
      }
    });
    return ok;
  };
  const out = new Set();
  const local = (v) => (typeof v === 'string' ? (safeName(v) === true && bind.get(v).some((n) => n.type === 'Function' || n.type === 'Arrow')) : v?.type === 'Id' ? local(v.name) : (v?.type === 'Function' || v?.type === 'Arrow') && safe(v));
  for (const [name, v] of exported) if (local(v)) out.add(name);
  return out;
}

function files(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(m?js|cjs)$/.test(name) && !TEST.test(relative(root, full).split(sep).join('/'))) out.push(full);
  }
  return out;
}

function valuesFor(text) {
  const nums = new Set([0, 1, -1]);
  for (const m of text.matchAll(/(?<![\w.$])(-?\d+(?:\.\d+)?)(?![\w.])/g)) { const n = Number(m[1]); if (Number.isFinite(n) && nums.size < 14) { nums.add(n - 1); nums.add(n); nums.add(n + 1); } }
  const strs = new Set(['', 'x']);
  for (const m of text.matchAll(/(["'])((?:\\.|(?!\1).){0,40})\1/g)) if (strs.size < 10) strs.add(m[2]);
  return [...nums, ...strs, null, undefined, true, false, [], [1, 20, 3]];
}

let calls = 0;
for (const file of files(root)) {
  let mod;
  try { mod = await import(pathToFileURL(file).href); } catch { continue; }
  const source = readFileSync(file, 'utf8');
  const callable = safeExports(source);
  for (const [name, f] of Object.entries(mod)) {
    if (typeof f !== 'function' || /^class\b/.test(Function.prototype.toString.call(f))) continue;
    if (!callable.has(name)) continue;
    const text = Function.prototype.toString.call(f);
    if (UNSAFE.test(text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""')) || !source.includes(text.slice(0, 40))) continue;
    const values = valuesFor(text);
    const arity = Math.max(f.length, 1);
    const total = values.length ** arity;
    let seed = 7;
    const pick = () => { seed = (seed * 48271) % 2147483647; return values[seed % values.length]; };
    const combos = total <= cap ? [...Array(total).keys()].map((i) => Array.from({ length: arity }, (_, k) => values[Math.floor(i / values.length ** k) % values.length])) : Array.from({ length: cap }, () => Array.from({ length: arity }, pick));
    for (const args of combos) {
      calls++;
      try { f(...args.map((a) => (Array.isArray(a) ? [...a] : a))); } catch { /* a Stop is a behavior too */ }
    }
  }
}
process.stdout.write(JSON.stringify({ calls }));
