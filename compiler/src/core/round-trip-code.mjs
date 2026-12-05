// Round trip for any language, checked by running. Node only.
//
// The ORIGINAL program runs in its own language (java, node, go, dotnet), and the Core printed from it is compiled to
// Python and run there; both get the same inputs. Three things are compared, as for Python (round-trip.mjs): the value
// given back, what was printed, and whether it stopped with an error. "Same" is claimed only when all three match.
// Errors match when both stopped; the two messages are kept, and whether they are the same words is reported apart
// (Java says "/ by zero", Core "You divided by zero").

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { compileCore, PYTHON_RUNTIME, toTypeScript } from './index.mjs';
import { TS_RUNTIME } from './runtime-typescript.mjs';
import { findPython } from './project.mjs';
import { findJava } from './java-run.mjs';
import { sameValue, samePrinted } from './round-trip.mjs';

const CORE_HARNESS = String.raw`
import io, json, sys, contextlib, importlib
from decimal import Decimal
from types import SimpleNamespace as O
plan = json.load(open(sys.argv[1]))
core = importlib.import_module("from_core")
def norm(v):
    if isinstance(v, bool) or v is None or isinstance(v, str): return v
    if isinstance(v, (int, float, Decimal)): return {"number": str(v), "float": isinstance(v, float)}
    if type(v).__name__ == "Money": return {"number": str(v.amount), "float": False}
    if isinstance(v, (list, tuple)): return [norm(x) for x in v]
    if isinstance(v, O) and hasattr(v, "_tk"): return {"record": {k: norm(getattr(v, k)) for k in v._tk}}
    if isinstance(v, dict): return {"map": [[norm(k), norm(x)] for k, x in v.items()]}
    return {"other": repr(v)}
def make(v):
    if isinstance(v, dict) and set(v.keys()) == {"$float"}: return Decimal(str(v["$float"]))  # Core holds decimals, never binary floats
    if isinstance(v, dict):
        o = O(**{**{k: make(x) for k, x in v.items()}, **{k.lower(): make(x) for k, x in v.items()}})  # Core's Python reads Balance as balance
        o._tk = list(v.keys())
        return o
    if isinstance(v, list): return [make(x) for x in v]
    if isinstance(v, float): return Decimal(repr(v))  # 1.5 in the plan is the decimal 1.5 in Core
    return v
results = []
for call in plan["calls"]:
    fn = getattr(core, call["core"])
    rs = []
    for case in call["inputs"]:
        out = io.StringIO()
        try:
            made = [make(a) for a in case]
            with contextlib.redirect_stdout(out):
                value = fn(*made)
            value = norm(value)
            if call.get("fields"): value = [value] + [norm(getattr(made[0], k.lower(), getattr(made[0], k, None))) for k in call["fields"]]
            rs.append({"value": value, "printed": out.getvalue(), "error": None})
        except Exception as e:
            rs.append({"value": None, "printed": out.getvalue(), "error": str(e)})
    results.append(rs)
print(json.dumps(results))
`;

/** The Python function compiled from "To <coreName>:". */
function pythonNameOf(core, compiledPython, coreName) {
  const line = core.split('\n').findIndex((l) => l === `To ${coreName}:` || l.startsWith(`To ${coreName} with `)) + 1;
  return line ? new RegExp(`^def (\\w+)\\(.*# thunder:${line}$`, 'm').exec(compiledPython)?.[1] : undefined;
}

function runCore(core, calls) {
  const py = findPython();
  if (py.error) return { error: `Python 3.10+ is needed to run the Core: ${py.error}` };
  const compiled = compileCore(core, { file: 'from_code.thunder' });
  if (compiled.diagnostics.length) return { error: `The Core does not compile: ${compiled.diagnostics[0].message}` };
  const names = calls.map((c) => pythonNameOf(core, compiled.python, c.coreName));
  if (names.some((n) => !n)) return { error: `The compiled Core has no function for ${calls[names.findIndex((n) => !n)].coreName}` };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-core-'));
  try {
    writeFileSync(join(dir, 'from_core.py'), compiled.python);
    writeFileSync(join(dir, 'thunder_runtime.py'), PYTHON_RUNTIME);
    writeFileSync(join(dir, 'harness.py'), CORE_HARNESS);
    writeFileSync(join(dir, 'plan.json'), JSON.stringify({ calls: calls.map((c, i) => ({ core: names[i], inputs: c.inputs, ...(c.object ? { fields: c.object.keys } : {}) })) }));
    const r = spawnSync(py.cmd, ['harness.py', 'plan.json'], { cwd: dir, encoding: 'utf8', timeout: 60000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    if (r.status !== 0) return { error: `The Core did not run: ${(r.stderr || r.error?.message || '').trim().split('\n').at(-1)}` };
    return { results: JSON.parse(r.stdout) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ── the Core, compiled to TypeScript (a second target) ──
const TS_CORE_DRIVER = (calls) => `
import * as T from './thunder_runtime.mjs';
import * as core from './from_core.ts';
const norm = (v) => v === null || v === undefined ? null : v instanceof T.RecordVal && v._tk ? { record: Object.fromEntries(v._tk.map((k) => [k, norm(v.f.get(k))])) } : typeof v === 'bigint' ? { number: String(v), float: false } : v instanceof T.Dec ? { number: v.toString(), float: false } : v instanceof T.Money ? { number: v.amount.toString(), float: false } : Array.isArray(v) ? v.map(norm) : typeof v === 'object' ? { other: String(v) } : v;
const make = (v) => v && typeof v === 'object' && !Array.isArray(v) && '$float' in v ? T.Dec.parse(String(v.$float)) : Array.isArray(v) ? v.map(make) : v && typeof v === 'object' ? record(v) : typeof v === 'number' ? T.fromJs(v, 'an input') : v;
const record = (v) => { const keys = [...new Set([...Object.keys(v), ...Object.keys(v).map((k) => k.toLowerCase())])]; const r = new T.RecordVal(T.recordKind('O', keys.map((k) => ({ py: k, type: { k: 'any' } })))); for (const [k, x] of Object.entries(v)) { r.f.set(k, make(x)); r.f.set(k.toLowerCase(), make(x)); } r._tk = Object.keys(v); return r; };
const calls = ${JSON.stringify(calls)};
const write = process.stdout.write.bind(process.stdout); let out = '';
const all = [];
for (const c of calls) {
  const rs = [];
  for (const args of c.inputs) {
    out = ''; process.stdout.write = (t) => { out += t; return true; };
    try { const made = args.map(make); const v = core[c.core](...made); process.stdout.write = write; rs.push({ value: c.fields ? [norm(v), ...c.fields.map((k) => norm(made[0].f.has(k.toLowerCase()) ? made[0].f.get(k.toLowerCase()) : made[0].f.get(k)))] : norm(v), printed: out, error: null }); }
    catch (e) { process.stdout.write = write; rs.push({ value: null, printed: out, error: String(e?.message ?? e) }); }
  }
  all.push(rs);
}
write(JSON.stringify(all) + '\\n');
`;

function runCoreTypeScript(core, calls) {
  const node = nodeFor('typescript');
  if (node.error) return { error: node.error };
  const compiled = compileCore(core, { file: 'from_code.thunder' });
  if (compiled.diagnostics.length) return { error: `The Core does not compile: ${compiled.diagnostics[0].message}` };
  const ts = toTypeScript(compiled.program, compiled.info, { source: 'from_code.thunder' });
  const names = calls.map((c) => { const line = core.split('\n').findIndex((l) => l === `To ${c.coreName}:` || l.startsWith(`To ${c.coreName} with `)) + 1; return line ? new RegExp(`^export function (\\w+)\\(.*// thunder:${line}$`, 'm').exec(ts)?.[1] : undefined; });
  if (names.some((n) => !n)) return { error: `The TypeScript compiled from the Core has no function for ${calls[names.findIndex((n) => !n)].coreName}` };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-ts-'));
  try {
    writeFileSync(join(dir, 'from_core.ts'), ts);
    writeFileSync(join(dir, 'thunder_runtime.mjs'), TS_RUNTIME);
    writeFileSync(join(dir, 'package.json'), '{ "type": "module" }');
    writeFileSync(join(dir, 'driver.mjs'), TS_CORE_DRIVER(calls.map((c, i) => ({ core: names[i], inputs: c.inputs, ...(c.object ? { fields: c.object.keys } : {}) }))));
    const r = spawnSync(node.cmd, [...node.args, 'driver.mjs'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0) return { error: `The Core as TypeScript did not run: ${(r.stderr || '').trim().split('\n').find((l) => /Error/.test(l)) ?? (r.stderr || '').trim().split('\n')[0]}` };
    return { results: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ── the original, run in its own language ──
// Each driver prints one JSON array per call: [{ value, printed, error }] with values written as the Python harness
// writes them ({ number, float } for numbers).

/** The class a static method is written in (Java, C#): the nearest class above its line; else the first class. */
function classOfMethod(source, name) {
  const lines = String(source).split('\n');
  const at = lines.findIndex((l) => /\bstatic\b/.test(l) && new RegExp(`\\b${name}\\s*(?:<[^>]*>)?\\s*(?:\\(|=>)`).test(l));
  for (let i = at; i >= 0; i--) { const m = /\bclass\s+([A-Za-z_]\w*)/.exec(lines[i]); if (m) return m[1]; }
  return /\bclass\s+([A-Za-z_]\w*)/.exec(source)?.[1];
}

/** The source being run (Java, C#): where an input's class is read from, to make an object of it. */
let LITERAL_SOURCE = '';

/**
 * The fields of a class, struct, or record written in the source, in order: [{ name, type }], and whether it is a
 * positional record (made with its constructor). Null when the class is not written there.
 */
function classFields(source, cls) {
  const lines = String(source).split('\n');
  const i = lines.findIndex((l) => new RegExp(`\\b(class|record|struct)\\s+${cls}\\b`).test(l));
  if (i < 0) return null;
  const pos = new RegExp(`\\brecord\\s+(?:struct\\s+|class\\s+)?${cls}\\s*\\(([^)]*)\\)`).exec(lines[i]);
  if (pos) return { positional: true, fields: pos[1].split(',').map((p) => /^\s*(?:final\s+)?(.+?)\s+([A-Za-z_]\w*)\s*$/.exec(p)).filter(Boolean).map((m) => ({ name: m[2], type: m[1].trim() })) };
  const fields = [];
  const ind = /^\s*/.exec(lines[i])[0].length;
  for (let k = i + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.trim() && /^\s*}/.test(l) && /^\s*/.exec(l)[0].length <= ind) break;
    const m = /^\s*(?:(?:public|private|protected|internal|readonly|final)\s+)*([\w<>[\],.? ]+?)\s+([A-Za-z_]\w*)\s*(?:=[^;]*;|;|\{\s*get)/.exec(l);
    if (m && !/\bstatic\b|\bconst\b/.test(l) && !/^(return|throw|new)$/.test(m[1].trim())) fields.push({ name: m[2], type: m[1].trim() });
  }
  return { positional: false, fields };
}

/** A JSON input value as a literal of the language, for an input of the given type. */
function literal(lang, v, type) {
  const t = String(type ?? '').trim();
  if (v && typeof v === 'object' && !Array.isArray(v) && '$float' in v) v = Number(v.$float);
  // An object of a class written in the source (Java, C#): made with its constructor when it is a positional record,
  // otherwise without one, and given the fields of the input.
  if (v && typeof v === 'object' && !Array.isArray(v) && (lang === 'java' || lang === 'csharp')) {
    const c = classFields(LITERAL_SOURCE, t);
    if (!c) throw new Error(`an input of type ${t} cannot be made: its class is not written in the source`);
    const types = Object.fromEntries(c.fields.map((f) => [f.name, f.type]));
    if (c.positional) return `new ${t}(${c.fields.map((f) => literal(lang, v[f.name] ?? null, f.type)).join(', ')})`;
    const kv = Object.entries(v).map(([k, x]) => `"${k}", ${literal(lang, x, types[k])}`).join(', ');
    return lang === 'java' ? `ThunderDriver.make(${t}.class${kv ? `, ${kv}` : ''})` : `ThunderDriver.Make<${t}>(${kv})`;
  }
  // Rust Option<T>: None for null, Some(value) otherwise.
  if (lang === 'rust' && /^Option\s*<(.+)>$/.test(t)) { const inner = /^Option\s*<(.+)>$/.exec(t)[1]; return v === null ? 'None' : `Some(${literal(lang, v, inner)})`; }
  if (Array.isArray(v) && lang === 'rust') {
    const r = t.replace(/^&(?:'\w+\s+)?/, '');
    const el = /^\[(.+)\]$/.exec(r)?.[1] ?? /^Vec<(.+)>$/.exec(r)?.[1];
    const items = v.map((x) => literal(lang, x, el)).join(', ');
    return /^Vec</.test(r) ? `${t.startsWith('&') ? '&' : ''}vec![${items}]` : `&[${items}]`;
  }
  if (Array.isArray(v)) {
    const el = /^(.+)\[\]$/.exec(t)?.[1] ?? /^\[\](.+)$/.exec(t)?.[1] ?? /^(?:List|ArrayList|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection)<(.+)>$/.exec(t)?.[1];
    const items = v.map((x) => literal(lang, x, el)).join(', ');
    if (lang === 'java') return /^(List|ArrayList)</.test(t) ? `new java.util.ArrayList<>(java.util.List.of(${items}))` : `new ${el}[]{${items}}`;
    if (lang === 'csharp') return /^(List|IList)</.test(t) ? `new System.Collections.Generic.List<${el}>{${items}}` : `new ${el}[]{${items}}`;
    if (lang === 'go') return `[]${el}{${items}}`;
    return `[${items}]`;
  }
  if (lang === 'rust' && Array.isArray(v) === false && typeof v === 'string' && /^String$/.test(t)) return `String::from(${JSON.stringify(v)})`;
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return String(v);
  if (v === null) return lang === 'go' ? 'nil' : 'null';
  if (typeof v === 'number') {
    if (/^(double|float64|Double|f64|f32|Float)$/.test(t)) return Number.isInteger(v) ? `${v}.0` : String(v);
    if (/^(long|Long)$/.test(t) && lang === 'java') return `${v}L`;
    if (/^decimal$/.test(t)) return `${v}m`;
    return String(v);
  }
  if (typeof v === 'object' && /script$/.test(lang)) return JSON.stringify(v);
  throw new Error(`an input of this kind cannot be written in ${lang}: ${JSON.stringify(v)}`);
}

const JAVA_JSON = String.raw`
  static String q(String s) { StringBuilder b = new StringBuilder("\""); for (char c : s.toCharArray()) { if (c == '"' || c == '\\') b.append('\\').append(c); else if (c == '\n') b.append("\\n"); else if (c < 32) b.append(String.format("\\u%04x", (int) c)); else b.append(c); } return b.append('"').toString(); }
  static String j(Object v) {
    if (v == null) return "null";
    if (v instanceof String) return q((String) v);
    if (v instanceof Boolean) return v.toString();
    if (v instanceof Double || v instanceof Float) return "{\"number\":" + q(v.toString()) + ",\"float\":true}";
    if (v instanceof Number) return "{\"number\":" + q(v.toString()) + ",\"float\":false}";
    if (v instanceof java.util.List) { StringBuilder b = new StringBuilder("["); for (Object x : (java.util.List<?>) v) { if (b.length() > 1) b.append(','); b.append(j(x)); } return b.append(']').toString(); }
    if (v.getClass().isArray()) { StringBuilder b = new StringBuilder("["); int n = java.lang.reflect.Array.getLength(v); for (int i = 0; i < n; i++) { if (i > 0) b.append(','); b.append(j(java.lang.reflect.Array.get(v, i))); } return b.append(']').toString(); }
    if (v.getClass().getPackageName().isEmpty() && !v.getClass().isEnum()) { StringBuilder b = new StringBuilder("{\"record\":{"); boolean f1 = true; for (java.lang.reflect.Field f : v.getClass().getDeclaredFields()) { if (java.lang.reflect.Modifier.isStatic(f.getModifiers())) continue; try { f.setAccessible(true); if (!f1) b.append(','); f1 = false; b.append(q(f.getName())).append(':').append(j(f.get(v))); } catch (Exception e) { return "{\"other\":" + q(v.toString()) + "}"; } } return b.append("}}").toString(); }
    return "{\"other\":" + q(v.toString()) + "}";
  }`;

function javaDriver(source, calls) {
  // The file is named after its public class (javac requires it), else after the first class.
  const cls = /\bpublic\s+(?:final\s+|abstract\s+)*class\s+([A-Za-z_]\w*)/.exec(source)?.[1] ?? /\bclass\s+([A-Za-z_]\w*)/.exec(source)?.[1];
  const body = calls.map((c, ci) => c.inputs.map((args) => {
    const o = c.object;
    // A method: the object is made without its constructor and given the fields of the plan, then called.
    const make = o ? `${o.cls} o = (${o.cls}) U.allocateInstance(${o.cls}.class); ${Object.entries(args[0]).map(([k, v]) => `put(o, "${k}", ${literal('java', v, Object.fromEntries(o.fields)[k])});`).join(' ')} ` : '';
    const call = o ? `o.${o.method}(${args.slice(1).map((a, i) => literal('java', a, c.params[i + 1]?.type)).join(', ')})` : `${classOfMethod(source, c.name) ?? cls}.${c.name}(${args.map((a, i) => literal('java', a, c.params[i]?.type)).join(', ')})`;
    const after = o ? `val = "[" + val + ${o.keys.map((k) => `"," + j(get(o, "${k}"))`).join(' + ') || '""'} + "]";` : '';
    return `    { java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream(); System.setOut(new java.io.PrintStream(buf, true, "UTF-8")); String val = "null"; String err = null;
      try { ${make}${c.returns === 'void' ? `${call};` : `val = j(${call});`} ${after} } catch (Throwable t) { err = String.valueOf(t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage()); }
      System.setOut(real); if (!first[${ci}]) parts[${ci}].append(','); first[${ci}] = false; parts[${ci}].append("{\\"value\\":" + val + ",\\"printed\\":" + q(buf.toString("UTF-8")) + ",\\"error\\":" + (err == null ? "null" : q(err)) + "}"); }`;
  }).join('\n')).join('\n');
  return { files: { [`${cls}.java`]: source, 'ThunderDriver.java': `public class ThunderDriver {${JAVA_JSON}
  static final sun.misc.Unsafe U; static { try { java.lang.reflect.Field f = sun.misc.Unsafe.class.getDeclaredField("theUnsafe"); f.setAccessible(true); U = (sun.misc.Unsafe) f.get(null); } catch (Exception e) { throw new RuntimeException(e); } }
  static java.lang.reflect.Field fld(Object o, String n) throws Exception { java.lang.reflect.Field f = o.getClass().getDeclaredField(n); f.setAccessible(true); return f; }
  static void put(Object o, String n, Object v) throws Exception { fld(o, n).set(o, v); }
  static Object get(Object o, String n) throws Exception { return fld(o, n).get(o); }
  @SuppressWarnings("unchecked") static <T> T make(Class<T> c, Object... kv) { try { T o = (T) U.allocateInstance(c); for (int i = 0; i < kv.length; i += 2) put(o, (String) kv[i], kv[i + 1]); return o; } catch (Exception e) { throw new RuntimeException(e); } }
  public static void main(String[] a) throws Exception {
    java.io.PrintStream real = System.out;
    StringBuilder[] parts = new StringBuilder[${calls.length}]; boolean[] first = new boolean[${calls.length}];
    for (int i = 0; i < parts.length; i++) { parts[i] = new StringBuilder("["); first[i] = true; }
${body}
    StringBuilder all = new StringBuilder("[");
    for (int i = 0; i < parts.length; i++) { if (i > 0) all.append(','); all.append(parts[i]).append(']'); }
    real.println(all.append(']'));
  }
}
` } };
}

function runJava(source, calls) {
  let jdk = findJava();
  if (jdk.error) for (const home of ['/opt/homebrew/opt/openjdk@17', '/opt/homebrew/opt/openjdk']) { if (existsSync(join(home, 'bin', 'javac'))) { jdk = findJava({ env: { THUNDER_JAVA_HOME: home } }); if (!jdk.error) break; } }
  if (jdk.error) return { error: jdk.error };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-java-'));
  try {
    LITERAL_SOURCE = source;
    const { files } = javaDriver(source, calls);
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    const c = spawnSync(jdk.javac, ['-nowarn', '-encoding', 'UTF-8', '-d', 'out', ...Object.keys(files)], { cwd: dir, encoding: 'utf8', timeout: 120000 });
    if (c.status !== 0) return { error: `javac: ${(c.stderr || '').trim().split('\n').slice(0, 3).join(' ')}` };
    const r = spawnSync(jdk.java, ['-cp', 'out', 'ThunderDriver'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0) return { error: `java: ${(r.stderr || '').trim().split('\n')[0]}` };
    return { results: JSON.parse(r.stdout) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const JS_DRIVER = (file, calls) => `
import { format } from 'node:util';
import * as m from './${file}';
const norm = (v) => v === undefined || v === null ? null : typeof v === 'number' ? { number: String(v), float: true } : Array.isArray(v) ? v.map(norm) : typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? { record: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)])) } : typeof v === 'object' ? { other: JSON.stringify(v) } : v;
const make = (v) => v && typeof v === 'object' && !Array.isArray(v) && '$float' in v ? Number(v.$float) : Array.isArray(v) ? v.map(make) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, make(x)])) : v;
const calls = ${JSON.stringify(calls.map((c) => ({ name: c.name, inputs: c.inputs, ...(c.object ? { object: c.object } : {}) })))};
const real = console.log; let out = '';
console.log = (...a) => { out += format(...a) + '\\n'; };
const all = [];
for (const c of calls) {
  const rs = [];
  for (const args of c.inputs) {
    out = '';
    try {
      if (c.object) { const o = Object.assign(Object.create(m[c.object.cls].prototype), make(args[0])); const v = o[c.object.method](...args.slice(1).map(make)); rs.push({ value: [norm(v), ...c.object.keys.map((k) => norm(o[k]))], printed: out, error: null }); continue; }
      const v = m[c.name](...args.map(make)); rs.push({ value: norm(v), printed: out, error: null }); }
    catch (e) { rs.push({ value: null, printed: out, error: String(e?.message ?? e) }); }
  }
  all.push(rs);
}
real(JSON.stringify(all));
`;

/** A Node new enough to run TypeScript by removing its types (22.6 or newer). */
function nodeFor(lang) {
  if (lang !== 'typescript') return { cmd: process.execPath, args: [] };
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 23) return { cmd: process.execPath, args: [] };
  if (major === 22) return { cmd: process.execPath, args: ['--experimental-strip-types', '--no-warnings'] };
  const nvm = join(homedir(), '.nvm', 'versions', 'node');
  const found = existsSync(nvm) ? readdirSync(nvm).filter((v) => Number(/^v(\d+)/.exec(v)?.[1]) >= 23).sort().at(-1) : null;
  if (found) return { cmd: join(nvm, found, 'bin', 'node'), args: [] };
  return { error: 'Running TypeScript needs Node 22.6 or newer (it removes the types); none was found' };
}

function runScript(lang, source, calls) {
  const node = nodeFor(lang);
  if (node.error) return { error: node.error };
  const file = lang === 'typescript' ? 'original.mts' : 'original.mjs';
  const exported = (n) => new RegExp(`export\\s+(?:async\\s+)?(?:function\\s*\\*?|const|let|var)\\s+${n}\\b|export\\s*\\{[^}]*\\b${n}\\b`).test(source);
  const missing = [...new Set(calls.map((c) => (c.object ? c.object.cls : c.name)))].filter((n) => !exported(n) && !new RegExp(`export\\s+class\\s+${n}\\b`).test(source));
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-js-'));
  try {
    writeFileSync(join(dir, file), `${source}\n${missing.length ? `export { ${missing.join(', ')} };\n` : ''}`);
    writeFileSync(join(dir, 'driver.mjs'), JS_DRIVER(file, calls));
    const r = spawnSync(node.cmd, [...node.args, 'driver.mjs'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0) return { error: `node: ${(r.stderr || '').trim().split('\n').find((l) => /Error/.test(l)) ?? (r.stderr || '').trim().split('\n')[0]}` };
    return { results: JSON.parse(r.stdout) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function runGo(source, calls) {
  const go = spawnSync('go', ['version'], { encoding: 'utf8' });
  if (go.status !== 0) return { error: 'Running Go needs the go command, and it was not found' };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-go-'));
  try {
    const src = source.replace(/^package\s+\w+/m, 'package main').replace(/^func\s+main\s*\(\s*\)/m, 'func originalMain()');
    const imports = ['"encoding/json"', '"fmt"', '"os"', '"io"', '"reflect"'];
    const body = calls.map((c) => `\tfunc() { rs := []map[string]any{}
${c.inputs.map((args) => c.object
    ? `\t\trs = append(rs, capture(func() any { o := &${c.object.cls}{${Object.entries(args[0]).map(([k, v]) => `${k}: ${literal('go', v, Object.fromEntries(c.object.fields)[k])}`).join(', ')}}; ${c.returns ? 'v := ' : ''}o.${c.object.method}(${args.slice(1).map((a, i) => literal('go', a, c.params[i + 1]?.type)).join(', ')}); return []any{${c.returns ? 'v' : 'nil'}${c.object.keys.map((k) => `, o.${k}`).join('')}} }))`
    : `\t\trs = append(rs, capture(func() any { ${c.returns ? 'return ' : ''}${c.name}(${args.map((a, i) => literal('go', a, c.params[i]?.type)).join(', ')})${c.returns ? '' : '; return nil'} }))`).join('\n')}
\t\tall = append(all, rs) }()`).join('\n');
    const driver = `package main

import (
${imports.map((i) => `\t${i}`).join('\n')}
)

var _ = fmt.Sprint

func norm(v any) any {
\tif v == nil { return nil }
\trv := reflect.ValueOf(v)
\tswitch rv.Kind() {
\tcase reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64, reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
\t\treturn map[string]any{"number": fmt.Sprint(v), "float": false}
\tcase reflect.Float32, reflect.Float64:
\t\treturn map[string]any{"number": fmt.Sprint(v), "float": true}
\tcase reflect.String, reflect.Bool:
\t\treturn v
\tcase reflect.Slice, reflect.Array:
\t\tout := []any{}
\t\tfor i := 0; i < rv.Len(); i++ { out = append(out, norm(rv.Index(i).Interface())) }
\t\treturn out
\t}
\treturn map[string]any{"other": fmt.Sprint(v)}
}

func capture(f func() any) (res map[string]any) {
\tr, w, _ := os.Pipe()
\treal := os.Stdout
\tos.Stdout = w
\tdone := make(chan string)
\tgo func() { b, _ := io.ReadAll(r); done <- string(b) }()
\tres = map[string]any{"value": nil, "error": nil}
\tfunc() {
\t\tdefer func() { if p := recover(); p != nil { res["error"] = fmt.Sprint(p) } }()
\t\tres["value"] = norm(f())
\t}()
\tw.Close()
\tos.Stdout = real
\tres["printed"] = <-done
\treturn
}

func main() {
\tall := [][]map[string]any{}
${body}
\tb, _ := json.Marshal(all)
\tfmt.Fprintln(os.Stdout, string(b))
}
`;
    writeFileSync(join(dir, 'original.go'), src);
    writeFileSync(join(dir, 'driver_main.go'), driver);
    writeFileSync(join(dir, 'go.mod'), 'module roundtrip\n\ngo 1.21\n');
    const r = spawnSync('go', ['run', '.'], { cwd: dir, encoding: 'utf8', timeout: 180000, env: { ...process.env, GOFLAGS: '-mod=mod' } });
    if (r.status !== 0) return { error: `go: ${(r.stderr || '').trim().split('\n').slice(0, 2).join(' ')}` };
    return { results: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function runCSharp(source, calls) {
  const dotnet = spawnSync(process.env.THUNDER_DOTNET || 'dotnet', ['--version'], { encoding: 'utf8' });
  if (dotnet.status !== 0) return { error: 'Running C# needs the .NET SDK (dotnet), and it was not found' };
  const major = Number(dotnet.stdout.trim().split('.')[0]);
  const cls = /\bclass\s+([A-Za-z_]\w*)/.exec(source)?.[1];
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-cs-'));
  try {
    LITERAL_SOURCE = source;
    const body = calls.map((c) => `    { var rs = new List<object>();
${c.inputs.map((args) => {
  if (c.object) {
    // A method: the object is made without its constructor, given the fields of the plan, then called.
    const o = c.object, types = Object.fromEntries(o.fields);
    const make = `var o = (${o.cls})System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(${o.cls})); ${Object.entries(args[0]).map(([k, v]) => `Put(o, "${k}", ${literal('csharp', v, types[k])});`).join(' ')}`;
    const call = c.property ? `o.${o.method}` : `o.${o.method}(${args.slice(1).map((a, i) => literal('csharp', a, c.params[i + 1]?.type)).join(', ')})`;
    return `      rs.Add(Capture(() => { ${make} ${c.returns === 'void' ? `${call}; object v = null;` : `object v = ${call};`} return new List<object> { v${o.keys.map((k) => `, Get(o, "${k}")`).join('')} }; }));`;
  }
  const call = c.property ? `${classOfMethod(source, c.name) ?? cls}.${c.name}` : `${classOfMethod(source, c.name) ?? cls}.${c.name}(${args.map((a, i) => literal('csharp', a, c.params[i]?.type)).join(', ')})`; return `      rs.Add(Capture(() => { ${c.returns === 'void' ? `${call}; return null;` : `return ${call};`} }));`; }).join('\n')}
      all.Add(rs); }`).join('\n');
    const driver = `using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Text.Json;

public static class ThunderDriver {
  const System.Reflection.BindingFlags Any = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic;
  static void Put(object o, string n, object v) { var f = o.GetType().GetField(n, Any); if (f != null) f.SetValue(o, v); else o.GetType().GetProperty(n, Any).SetValue(o, v); }
  static object Get(object o, string n) { var f = o.GetType().GetField(n, Any); return f != null ? f.GetValue(o) : o.GetType().GetProperty(n, Any).GetValue(o); }
  public static T Make<T>(params object[] kv) { object o = System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(T)); for (int i = 0; i < kv.Length; i += 2) { var n = (string)kv[i]; var f = o.GetType().GetField(n, Any) ?? o.GetType().GetField("<" + n + ">k__BackingField", Any); if (f != null) f.SetValue(o, kv[i + 1]); else o.GetType().GetProperty(n, Any).SetValue(o, kv[i + 1]); } return (T)o; }
  static object Norm(object v) {
    if (v == null) return null;
    if (v is string || v is bool) return v;
    if (v is double d) return new Dictionary<string, object> { ["number"] = d.ToString("R", CultureInfo.InvariantCulture), ["float"] = true };
    if (v is float f) return new Dictionary<string, object> { ["number"] = f.ToString("R", CultureInfo.InvariantCulture), ["float"] = true };
    if (v is decimal m) return new Dictionary<string, object> { ["number"] = m.ToString(CultureInfo.InvariantCulture), ["float"] = false };
    if (v is int || v is long || v is short || v is byte) return new Dictionary<string, object> { ["number"] = Convert.ToString(v, CultureInfo.InvariantCulture), ["float"] = false };
    if (v is IEnumerable e) { var l = new List<object>(); foreach (var x in e) l.Add(Norm(x)); return l; }
    if (v.GetType().Namespace == null && !v.GetType().IsEnum) {
      var r = new Dictionary<string, object>();
      foreach (var p in v.GetType().GetProperties(System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public)) if (p.GetIndexParameters().Length == 0 && p.Name != "EqualityContract") r[p.Name] = Norm(p.GetValue(v));
      foreach (var fi in v.GetType().GetFields(Any)) if (!fi.Name.Contains("k__BackingField")) r[fi.Name] = Norm(fi.GetValue(v));
      return new Dictionary<string, object> { ["record"] = r };
    }
    return new Dictionary<string, object> { ["other"] = v.ToString() };
  }
  static object Capture(Func<object> f) {
    var real = Console.Out; var sw = new System.IO.StringWriter(); sw.NewLine = "\\n"; Console.SetOut(sw);
    object val = null; string err = null;
    try { val = Norm(f()); } catch (Exception e) { err = e.Message; }
    Console.SetOut(real);
    return new Dictionary<string, object> { ["value"] = val, ["printed"] = sw.ToString(), ["error"] = err };
  }
  public static void Main() {
    CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture; CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
    var all = new List<object>();
${body}
    Console.WriteLine(JsonSerializer.Serialize(all));
  }
}
`;
    writeFileSync(join(dir, 'Original.cs'), /^\s*using\s+System\s*;/m.test(source) ? source : `using System;\nusing System.Collections.Generic;\n${source}`);
    writeFileSync(join(dir, 'Driver.cs'), driver);
    writeFileSync(join(dir, 'RoundTrip.csproj'), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${major}.0</TargetFramework><Nullable>disable</Nullable><ImplicitUsings>disable</ImplicitUsings><StartupObject>ThunderDriver</StartupObject><TreatWarningsAsErrors>false</TreatWarningsAsErrors><NoWarn>CS8632;CS0219;CS0168</NoWarn></PropertyGroup></Project>`);
    const r = spawnSync(process.env.THUNDER_DOTNET || 'dotnet', ['run', '-nologo', '-v', 'q'], { cwd: dir, encoding: 'utf8', timeout: 300000, env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' } });
    if (r.status !== 0) return { error: `dotnet: ${((r.stdout || '') + (r.stderr || '')).trim().split('\n').filter((l) => /error/.test(l)).slice(0, 2).join(' ') || 'failed'}` };
    return { results: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Printed text compared word by word: a number matches within the float tolerance (2.0 printed as 2 does not). */
function samePrintedWords(a, b) {
  if (a === b) return { same: true, tolerance: false };
  const whole = { same: false, tolerance: false };
  const wa = a.split(/( |\n)/), wb = b.split(/( |\n)/);
  if (wa.length !== wb.length) return whole;
  let tolerance = false;
  for (let i = 0; i < wa.length; i++) {
    if (wa[i] === wb[i]) continue;
    const p = Number(wa[i]), q = Number(wb[i]);
    // Float noise only (0.30000000000000004 against 0.3): both words written as decimals. 3.0 against 3 is a
    // printing difference, not noise, and is not forgiven.
    if (/^-?\d+\.\d+(e[-+]?\d+)?$/i.test(wa[i]) && /[.e]/i.test(wb[i]) && Number.isFinite(q) && Math.abs(p - q) <= 1e-9 * Math.max(1, Math.abs(p), Math.abs(q))) { tolerance = true; continue; }
    return whole;
  }
  return { same: true, tolerance };
}

const RUST_DRIVER = (calls) => `
trait ThunderJ { fn tj(&self) -> String; }
macro_rules! tj_int { ($($t:ty),*) => { $(impl ThunderJ for $t { fn tj(&self) -> String { format!("{{\\"number\\":\\"{}\\",\\"float\\":false}}", self) } })* } }
tj_int!(i8, i16, i32, i64, i128, isize, u8, u16, u32, u64, u128, usize);
impl ThunderJ for f64 { fn tj(&self) -> String { format!("{{\\"number\\":\\"{:?}\\",\\"float\\":true}}", self) } }
impl ThunderJ for f32 { fn tj(&self) -> String { format!("{{\\"number\\":\\"{:?}\\",\\"float\\":true}}", self) } }
impl ThunderJ for bool { fn tj(&self) -> String { format!("{}", self) } }
impl ThunderJ for () { fn tj(&self) -> String { "null".to_string() } }
fn thunder_q(s: &str) -> String { let mut o = String::from("\\""); for c in s.chars() { match c { '"' => o.push_str("\\\\\\""), '\\\\' => o.push_str("\\\\\\\\"), '\\n' => o.push_str("\\\\n"), c if (c as u32) < 32 => o.push_str(&format!("\\\\u{:04x}", c as u32)), c => o.push(c) } } o.push('"'); o }
impl ThunderJ for String { fn tj(&self) -> String { thunder_q(self) } }
impl ThunderJ for &str { fn tj(&self) -> String { thunder_q(self) } }
impl<T: ThunderJ> ThunderJ for Option<T> { fn tj(&self) -> String { match self { Some(x) => x.tj(), None => "null".to_string() } } }
impl<T: ThunderJ> ThunderJ for Vec<T> { fn tj(&self) -> String { format!("[{}]", self.iter().map(|x| x.tj()).collect::<Vec<_>>().join(",")) } }
fn thunder_run<F: FnOnce() -> String + std::panic::UnwindSafe>(f: F) {
  std::panic::set_hook(Box::new(|_| {}));
  let r = std::panic::catch_unwind(f);
  use std::io::Write;
  let _ = std::io::stdout().flush();
  match r {
    Ok(v) => print!("\\u{1}{{\\"value\\":{},\\"error\\":null}}", v),
    Err(p) => { let m = if let Some(s) = p.downcast_ref::<&str>() { s.to_string() } else if let Some(s) = p.downcast_ref::<String>() { s.clone() } else { "panic".to_string() }; print!("\\u{1}{{\\"value\\":null,\\"error\\":{}}}", thunder_q(&m)) }
  }
}
fn main() {
  let a: Vec<String> = std::env::args().collect();
  let (c, k): (usize, usize) = (a[1].parse().unwrap(), a[2].parse().unwrap());
  match (c, k) {
${calls.map((call, ci) => call.inputs.map((args, k) => call.object
    ? `    (${ci}, ${k}) => thunder_run(|| { let mut o = ${call.object.cls} { ${Object.entries(args[0]).map(([f, v]) => `${f}: ${literal('rust', v, Object.fromEntries(call.object.fields)[f])}`).join(', ')} }; let v = o.${call.object.method}(${args.slice(1).map((x, i) => literal('rust', x, call.params[i + 1]?.type)).join(', ')}); format!("[{}${',{}'.repeat(call.object.keys.length)}]", v.tj()${call.object.keys.map((f) => `, o.${f}.tj()`).join('')}) }),`
    : `    (${ci}, ${k}) => thunder_run(|| { let v = ${call.name}(${args.map((x, i) => literal('rust', x, call.params[i]?.type)).join(', ')}); v.tj() }),`).join('\n')).join('\n')}
    _ => {}
  }
}
`;

function runRust(source, calls) {
  const rustc = spawnSync('rustc', ['--version'], { encoding: 'utf8' });
  if (rustc.status !== 0) return { error: 'Running Rust needs rustc, and it was not found' };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-rust-'));
  try {
    const src = source.replace(/^(\s*(?:pub\s+)?fn\s+)main\s*\(/m, '$1original_main(');
    writeFileSync(join(dir, 'main.rs'), `#![allow(unused, dead_code, unused_mut, unused_variables)]\n${src}\n${RUST_DRIVER(calls)}`);
    const c = spawnSync('rustc', ['--edition', '2021', '-o', 'roundtrip', 'main.rs'], { cwd: dir, encoding: 'utf8', timeout: 180000 });
    if (c.status !== 0) return { error: `rustc: ${(c.stderr || '').trim().split('\n').slice(0, 4).join(' ')}` };
    const results = calls.map((call, ci) => call.inputs.map((_, k) => {
      const r = spawnSync(join(dir, 'roundtrip'), [String(ci), String(k)], { cwd: dir, encoding: 'utf8', timeout: 30000 });
      const at = (r.stdout ?? '').lastIndexOf('\u0001');
      if (at < 0) return { value: null, printed: r.stdout ?? '', error: `the program ended without an answer (${r.status})` };
      return { ...JSON.parse(r.stdout.slice(at + 1)), printed: r.stdout.slice(0, at) };
    }));
    return { results };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const RUBY_DRIVER = String.raw`
require 'json'
require 'stringio'
plan = JSON.parse(File.read(ARGV[0]))
load File.expand_path('original.rb', __dir__)
def thunder_norm(v)
  case v
  when nil, true, false, String then v
  when Integer then { 'number' => v.to_s, 'float' => false }
  when Float then { 'number' => v.to_s, 'float' => true }
  when Array then v.map { |x| thunder_norm(x) }
  else { 'other' => v.inspect }
  end
end
def thunder_make(v)
  return v['$float'].to_f if v.is_a?(Hash) && v.keys == ['$float']
  return v.map { |x| thunder_make(x) } if v.is_a?(Array)
  v
end
all = plan.map do |call|
  call['inputs'].map do |args|
    out = StringIO.new
    real = $stdout
    $stdout = out
    begin
      v = send(call['name'], *args.map { |a| thunder_make(a) })
      $stdout = real
      { 'value' => thunder_norm(v), 'printed' => out.string, 'error' => nil }
    rescue StandardError => e
      $stdout = real
      { 'value' => nil, 'printed' => out.string, 'error' => e.message }
    end
  end
end
puts JSON.generate(all)
`;

function runRuby(source, calls) {
  const ruby = spawnSync('ruby', ['--version'], { encoding: 'utf8' });
  if (ruby.status !== 0) return { error: 'Running Ruby needs ruby, and it was not found' };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-ruby-'));
  try {
    writeFileSync(join(dir, 'original.rb'), source);
    writeFileSync(join(dir, 'driver.rb'), RUBY_DRIVER);
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(calls.map((c) => ({ name: c.name, inputs: c.inputs }))));
    const r = spawnSync('ruby', ['driver.rb', 'plan.json'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0) return { error: `ruby: ${(r.stderr || '').trim().split('\n')[0]}` };
    return { results: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const SWIFT_DRIVER = (calls) => `
import Foundation
setvbuf(stdout, nil, _IONBF, 0)
func thunderQ(_ s: String) -> String {
  var o = "\\""
  for c in s.unicodeScalars {
    switch c {
    case "\\"": o += "\\\\\\""
    case "\\\\": o += "\\\\\\\\"
    case "\\n": o += "\\\\n"
    default: if c.value < 32 { o += String(format: "\\\\u%04x", c.value) } else { o.unicodeScalars.append(c) }
    }
  }
  return o + "\\""
}
protocol ThunderJ { func tj() -> String }
extension Int: ThunderJ { func tj() -> String { "{\\"number\\":\\"\\(self)\\",\\"float\\":false}" } }
extension Int32: ThunderJ { func tj() -> String { "{\\"number\\":\\"\\(self)\\",\\"float\\":false}" } }
extension Int64: ThunderJ { func tj() -> String { "{\\"number\\":\\"\\(self)\\",\\"float\\":false}" } }
extension Double: ThunderJ { func tj() -> String { "{\\"number\\":\\"\\(self)\\",\\"float\\":true}" } }
extension String: ThunderJ { func tj() -> String { thunderQ(self) } }
extension Bool: ThunderJ { func tj() -> String { self ? "true" : "false" } }
extension Array: ThunderJ where Element: ThunderJ { func tj() -> String { "[" + map { $0.tj() }.joined(separator: ",") + "]" } }
let thunderArgs = CommandLine.arguments
switch (Int(thunderArgs[1])!, Int(thunderArgs[2])!) {
${calls.map((call, ci) => call.inputs.map((args, k) => {
    if (call.object) {
      // A method: a struct made with its memberwise init (fields in the order written), the method called on it, and
      // its fields compared after the call.
      const o = call.object;
      const made = `var o = ${o.cls}(${o.fields.map(([f, t]) => `${f}: ${literal('swift', args[0][f] ?? null, t)}`).join(', ')})`;
      const m = `o.${o.method}(${args.slice(1).map((x, i) => { const p = call.params[i + 1] ?? {}; return `${p.label ? `${p.label}: ` : ''}${literal('swift', x, p.type)}`; }).join(', ')})`;
      const fields = o.keys.map((f) => `\\(o.${f}.tj())`).join(',');
      const v = /^(Void|\(\))$/.test(String(call.returns ?? 'Void')) ? `${m}; let vj = "null"` : `let v = ${m}; let vj = v.tj()`;
      return `case (${ci}, ${k}): ${made}; ${v}; print("\\u{1}{\\"value\\":[\\(vj)${fields ? `,${fields}` : ''}],\\"error\\":null}", terminator: "")`;
    }
    const call0 = `${call.name}(${args.map((x, i) => { const p = call.params[i] ?? {}; return `${p.label ? `${p.label}: ` : ''}${literal('swift', x, p.type)}`; }).join(', ')})`;
    return /^(Void|\(\))$/.test(String(call.returns ?? 'Void')) ? `case (${ci}, ${k}): ${call0}; print("\\u{1}{\\"value\\":null,\\"error\\":null}", terminator: "")` : `case (${ci}, ${k}): let v = ${call0}; print("\\u{1}{\\"value\\":\\(v.tj()),\\"error\\":null}", terminator: "")`;
  }).join('\n')).join('\n')}
default: break
}
`;

function runSwift(source, calls) {
  const sw = spawnSync('swiftc', ['--version'], { encoding: 'utf8' });
  if (sw.status !== 0) return { error: 'Running Swift needs swiftc, and it was not found' };
  const dir = mkdtempSync(join(tmpdir(), 'thunder-rt-swift-'));
  try {
    writeFileSync(join(dir, 'main.swift'), `${source}\n${SWIFT_DRIVER(calls)}`);
    const c = spawnSync('swiftc', ['-Onone', '-o', 'roundtrip', 'main.swift'], { cwd: dir, encoding: 'utf8', timeout: 300000 });
    if (c.status !== 0) return { error: `swiftc: ${(c.stderr || '').trim().split('\n').filter((l) => /error/.test(l)).slice(0, 2).join(' ')}` };
    const results = calls.map((call, ci) => call.inputs.map((_, k) => {
      const r = spawnSync(join(dir, 'roundtrip'), [String(ci), String(k)], { cwd: dir, encoding: 'utf8', timeout: 30000 });
      const out = r.stdout ?? '';
      const at = out.lastIndexOf('\u0001');
      if (at < 0) return { value: null, printed: out, error: ((r.stderr || '').split('\n').find((l) => /Fatal error|error/i.test(l)) || `the program stopped (${r.signal ?? r.status})`).trim() };
      return { ...JSON.parse(out.slice(at + 1)), printed: out.slice(0, at) };
    }));
    return { results };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const RUNNERS = { swift: runSwift, ruby: runRuby, rust: runRust, java: runJava, javascript: (s, c) => runScript('javascript', s, c), typescript: (s, c) => runScript('typescript', s, c), go: runGo, csharp: runCSharp };
export const ROUND_TRIP_LANGUAGES = Object.keys(RUNNERS);

/**
 * Run the original program and its Core on the same inputs.
 * { language, source, core, calls: [{ name, coreName, params: [{ name, type }], returns, inputs: [[arg, …], …] }] }
 * Inputs are JSON values; { "$float": "2.5" } is a binary float where a language tells them apart.
 * Gives back { ran, error?, calls: [{ name, cases: [{ input, same, tolerance, sameMessage, why?, native, core }] }] }.
 */
export function verifyCodeRoundTrip({ language, source, core, calls }) {
  const run = RUNNERS[language];
  if (!run) return { ran: false, error: `Thunder does not run ${language} programs to check them`, calls: [] };
  const native = run(source, calls);
  if (native.error) return { ran: false, error: native.error, calls: [] };
  const thunder = runCore(core, calls);
  if (thunder.error) return { ran: false, error: thunder.error, calls: [] };
  // The second target: the same Core compiled to TypeScript and run by Node.
  const second = runCoreTypeScript(core, calls);
  const compare = (a, b, who) => {
    const v = sameValue(a.value, b.value);
    const p = samePrintedWords(a.printed, b.printed);
    const err = (a.error == null) === (b.error == null);
    const same = v.same && p.same && err;
    // Core stopped at a check Thunder wrote in front of a line ("Line 9 (Java): divides whole numbers …"):
    // not a different answer, a refusal at run time for an input outside what Core says the same way.
    const atCheck = !same && a.error == null && b.error != null && /Line \d+ \([^)]+\): /.test(b.error) && !/was not translated/.test(b.error);
    // Core stopped by its own rules (mixed kinds, a position that is not there) where the original went on with a
    // value of its own making ("a1", undefined): a stop with a message, not a different answer. Counted apart.
    const byCore = !same && !atCheck && a.error == null && b.error != null && !/was not translated/.test(b.error);
    const why = same ? undefined : !err ? `errors differ (${language}: ${a.error ?? 'none'}; ${who}: ${b.error ?? 'none'})` : !v.same ? 'the values given back differ' : 'what was printed differs';
    return { same, stoppedAtCheck: atCheck, stoppedByCore: byCore, tolerance: v.tolerance || p.tolerance, ...(why ? { why } : {}) };
  };
  return {
    ran: true,
    secondTarget: second.error ? { target: 'typescript', error: second.error } : { target: 'typescript' },
    calls: calls.map((c, ci) => ({
      name: c.name,
      cases: c.inputs.map((input, k) => {
        const a = native.results[ci][k], b = thunder.results[ci][k];
        const py = compare(a, b, 'Core as Python');
        const ts = second.results ? { ...compare(a, second.results[ci][k], 'Core as TypeScript'), core: second.results[ci][k] } : null;
        return { input: JSON.stringify(input), ...py, sameMessage: a.error == null || a.error === b.error, native: a, core: b, ...(ts ? { typescript: ts } : {}) };
      }),
    })),
  };
}
