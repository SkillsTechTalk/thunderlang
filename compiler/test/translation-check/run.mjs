// Run many small programs in their own language, and the same programs translated to Thunder, and compare what they print.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeToCore } from '../../src/core/from-code.mjs';
import { compileCore, runInProcess } from '../../src/program.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'thunder-translation-')); process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
const go = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 300000, ...opts });
/** Each original: { out, failed (it stopped with an error), invalid (not a program of the language) }. */
export const originals = {
  python(sources) {
    writeFileSync(join(tmp, 'all.json'), JSON.stringify(sources));
    writeFileSync(join(tmp, 'all.py'), `import io, json, sys, contextlib, warnings, signal
class Slow(BaseException): pass
def slow(*_): raise Slow()
signal.signal(signal.SIGALRM, slow)
warnings.simplefilter("ignore")
done = []
for source in json.load(open(sys.argv[1])):
    out, r = io.StringIO(), {}
    signal.alarm(3)
    try:
        code = compile(source, "p", "exec")
        with contextlib.redirect_stdout(out):
            exec(code, {"__name__": "__main__"})
    except (Slow, MemoryError, SyntaxError, TypeError, NameError, AttributeError) as e: r["invalid"] = repr(e)
    except Exception as e: r["failed"] = repr(e)
    signal.alarm(0)
    done.append({**r, "out": out.getvalue()})
print(json.dumps(done))
`);
    const r = go('python3', ['-I', join(tmp, 'all.py'), join(tmp, 'all.json')]); if (r.status !== 0) throw new Error(r.stderr || String(r.error)); return JSON.parse(r.stdout);
  },
  typescript(sources) {
    writeFileSync(join(tmp, 'all.json'), JSON.stringify(sources));
    writeFileSync(join(tmp, 'all.mjs'), `import { stripTypeScriptTypes } from 'node:module'; import { readFileSync } from 'node:fs'; import vm from 'node:vm';
const say = (v) => typeof v === 'string' ? v : String(v);
process.stdout.write(JSON.stringify(JSON.parse(readFileSync(process.argv[2], 'utf8')).map((s) => { const out = []; let f; try { f = new vm.Script('"use strict";{' + stripTypeScriptTypes(s) + '}'); } catch (e) { return { invalid: String(e), out: '' }; } try { f.runInNewContext({ console: { log: (...a) => out.push(a.map(say).join(' ') + '\\n') } }, { timeout: 2000 }); } catch (e) { return { [e.name === 'TypeError' || e.name === 'ReferenceError' || /timed out/.test(String(e)) ? 'invalid' : 'failed']: String(e), out: out.join('') }; } return { out: out.join('') }; })));
`);
    const r = go(process.execPath, ['--no-warnings', join(tmp, 'all.mjs'), join(tmp, 'all.json')]); if (r.status !== 0) throw new Error(r.stderr || String(r.error)); return JSON.parse(r.stdout);
  },
};
let batch = 0;
/** Compile every program together; one that does not compile is set aside and the rest compiled again. */
function compiled(sources, { write, build, ran }) {
  const dir = join(tmp, `batch${batch++}`), bad = new Map(); mkdirSync(dir, { recursive: true });
  for (let round = 0; round < 12; round++) {
    const good = sources.map((_, i) => i).filter((i) => !bad.has(i)); if (!good.length) break;
    write(dir, good); const { ok, output } = build(dir, good); if (ok) break;
    const before = bad.size; for (const m of output.matchAll(/[\\/]P(\d+)[\\/]Work\.\w+(?::\d+: |\(\d+,\d+\): )error:? ?([^\n]*)/g)) if (!bad.has(Number(m[1]))) bad.set(Number(m[1]), m[2]);
    if (bad.size === before) throw new Error(output.slice(0, 2000));
  }
  const good = sources.map((_, i) => i).filter((i) => !bad.has(i)), out = new Map(); if (good.length) for (const r of ran(dir, good)) out.set(r.i, r);
  rmSync(dir, { recursive: true, force: true });
  return sources.map((_, i) => (bad.has(i) ? { invalid: bad.get(i), out: '' } : out.get(i) ?? { invalid: 'did not run', out: '' }));
}
const JAVA = process.env.THUNDER_JAVA_HOME ? join(process.env.THUNDER_JAVA_HOME, 'bin') : process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : '';
originals.java = (sources) => compiled(sources, {
  write(dir, good) {
    for (const i of good) { mkdirSync(join(dir, `P${i}`), { recursive: true }); writeFileSync(join(dir, `P${i}`, 'Work.java'), `package P${i}; ${sources[i]}`); }
    writeFileSync(join(dir, 'Driver.java'), `import java.io.*; import java.util.*;
public class Driver { public static void main(String[] a) throws Exception { PrintStream real = System.out; StringBuilder all = new StringBuilder("[");
  for (String n : new String(new FileInputStream(a[0]).readAllBytes()).trim().split(" ")) { ByteArrayOutputStream o = new ByteArrayOutputStream(); System.setOut(new PrintStream(o, true, "UTF-8")); String[] bad = {null, null};
    Thread t = new Thread(() -> { try { Class.forName("P" + n + ".Work").getMethod("main", String[].class).invoke(null, (Object) new String[0]); } catch (java.lang.reflect.InvocationTargetException e) { bad[0] = String.valueOf(e.getCause()); } catch (Throwable e) { bad[1] = String.valueOf(e); } }); t.setDaemon(true); t.start(); t.join(5000); if (t.isAlive()) bad[1] = "too slow";
    all.append(all.length() > 1 ? "," : "").append("{\\"i\\":").append(n).append(bad[0] != null ? ",\\"failed\\":" + q(bad[0]) : "").append(bad[1] != null ? ",\\"invalid\\":" + q(bad[1]) : "").append(",\\"out\\":").append(q(o.toString("UTF-8"))).append("}"); }
  real.println(all.append("]")); real.flush(); Runtime.getRuntime().halt(0); }
  static String q(String s) { StringBuilder b = new StringBuilder("\\""); for (char c : s.toCharArray()) if (c < 32 || c == '"' || c == '\\\\' || c > 126) b.append(String.format("\\\\u%04x", (int) c)); else b.append(c); return b.append('"').toString(); } }
`);
  },
  build(dir, good) { writeFileSync(join(dir, 'files'), [join(dir, 'Driver.java'), ...good.map((i) => join(dir, `P${i}`, 'Work.java'))].join('\n')); const r = go(join(JAVA, 'javac'), ['-nowarn', '-proc:none', '-Xmaxerrs', '100000', '-d', join(dir, 'out'), `@${join(dir, 'files')}`]); return { ok: r.status === 0, output: r.stderr }; },
  ran(dir, good) { writeFileSync(join(dir, 'names'), good.join(' ')); const r = go(join(JAVA, 'java'), ['-cp', join(dir, 'out'), 'Driver', join(dir, 'names')]); if (r.status !== 0) throw new Error(r.stderr || String(r.error)); return JSON.parse(r.stdout); },
});
originals.csharp = (sources) => compiled(sources, {
  write(dir, good) {
    writeFileSync(join(dir, 'all.csproj'), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${go('dotnet', ['--version']).stdout.split('.')[0]}.0</TargetFramework><Nullable>disable</Nullable><TreatWarningsAsErrors>false</TreatWarningsAsErrors><WarningLevel>0</WarningLevel><NoWarn>$(NoWarn);CS0162;CS0168;CS0219;CS1717;CS8632</NoWarn><StartupObject>Driver</StartupObject><InvariantGlobalization>true</InvariantGlobalization><EnableDefaultCompileItems>false</EnableDefaultCompileItems></PropertyGroup><ItemGroup><Compile Include="Driver.cs" />${good.map((i) => `<Compile Include="P${i}/Work.cs" />`).join('')}</ItemGroup></Project>`);
    for (const i of good) { mkdirSync(join(dir, `P${i}`), { recursive: true }); writeFileSync(join(dir, `P${i}`, 'Work.cs'), sources[i].replace('public static class Work\n', `namespace P${i}; public static class Work\n`)); }
    writeFileSync(join(dir, 'Driver.cs'), `using System; using System.IO; using System.Collections.Generic; using System.Text.Json; using System.Threading;
public static class Driver { public static void Main(string[] a) { var real = Console.Out; var all = new List<Dictionary<string, object>>();
  foreach (var n in File.ReadAllText(a[0]).Trim().Split(' ')) { var o = new StringWriter(); Console.SetOut(o); var r = new Dictionary<string, object> { ["i"] = int.Parse(n) };
    var t = new Thread(() => { try { Type.GetType("P" + n + ".Work").GetMethod("Main").Invoke(null, null); } catch (System.Reflection.TargetInvocationException e) { r["failed"] = e.InnerException.GetType().Name + ": " + e.InnerException.Message; } catch (Exception e) { r["invalid"] = e.ToString(); } }); t.IsBackground = true; t.Start(); if (!t.Join(5000)) r["invalid"] = "too slow"; r["out"] = o.ToString(); all.Add(r); }
  real.WriteLine(JsonSerializer.Serialize(all)); real.Flush(); Environment.Exit(0); } }
`);
  },
  build(dir) { const r = go('dotnet', ['build', join(dir, 'all.csproj'), '-v', 'q', '--nologo', '-o', join(dir, 'out')]); return { ok: r.status === 0, output: r.stdout + r.stderr }; },
  ran(dir, good) { writeFileSync(join(dir, 'names'), good.join(' ')); const r = go('dotnet', [join(dir, 'out', 'all.dll'), join(dir, 'names')]); if (r.status !== 0) throw new Error(r.stderr || String(r.error)); return JSON.parse(r.stdout); },
});
/** The program translated to Thunder and run: { refused: [why] } or { out, failed, core, assumes }. */
export function thunder(source, language) {
  let r; try { r = codeToCore(source, language); } catch (e) { return { crash: e.stack }; }
  const missing = [...r.functions.flatMap((f) => f.notTranslated), ...r.module.notTranslated]; const assumes = [...r.functions.flatMap((f) => f.assumptions), ...(r.module.assumptions ?? [])].map((a) => a.says);
  if (missing.length) return { refused: missing.map((m) => m.why), core: r.core };
  const c = compileCore(r.core, { file: 'main.thunder' }); if (!c.ok) return { crash: `the Thunder does not check: ${JSON.stringify(c.diagnostics?.slice(0, 2))}`, core: r.core };
  let q; try { q = runInProcess({ entry: c, cwd: '.' }); } catch (e) { return { crash: e.stack, core: r.core }; }
  return { out: q.stdout, failed: q.stderr ? q.stderr.trim() : undefined, core: r.core, assumes };
}
/**
 * The original's output with what only its language writes taken off: inside a list or a map Python puts text in quotes
 * (['a', "O'Neil"]) where Thunder writes [a, O'Neil]. Quotes anywhere else were printed by the program and stay.
 */
function unquoted(s) {
  let out = '', depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('[({'.includes(c)) depth++; else if ('])}'.includes(c)) depth = Math.max(0, depth - 1); else if (c === '\n') depth = 0;
    if (depth && (c === "'" || c === '"') && /[[({,:\s]/.test(s[i - 1] ?? '')) {
      let j = i + 1, text = '';
      while (j < s.length && s[j] !== c && s[j] !== '\n') { if (s[j] === '\\' && j + 1 < s.length) j++; text += s[j++]; }
      if (s[j] === c && /[\])},:]/.test(s[j + 1] ?? '')) { out += text; i = j; continue; }
    }
    out += c;
  }
  return out;
}
const words = (s) => s.split(/([\s,[\]<>|]+)/).filter((w) => w !== '');
const WHOLE = /^-?\d+$/, NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i, DECIMAL = /[.e]/i;
/**
 * Is what the original printed (a) what Thunder printed (b)? { same, approximate }. Text is compared letter for
 * letter and whole numbers digit for digit. Three things are the same value written another way: True/true is yes
 * and False/false is no (the original's word on the left only); a number written as 2.0 and 2; and text Python
 * quotes inside a list. Only two decimals may differ, in their last digits (binary floats against Thunder's exact
 * decimals), and `approximate` says when that was needed.
 */
export function compared(a, b) {
  a = a.trimEnd(); b = b.trimEnd(); if (a === b) return { same: true, approximate: false };
  const p = words(unquoted(a)), q = words(b); let approximate = false;
  const one = (w, v) => {
    if (w === v) return true;
    if ((/^(?:True|true)$/.test(w) && v === 'yes') || (/^(?:False|false)$/.test(w) && v === 'no')) return true;
    if (!NUMBER.test(w) || !NUMBER.test(v) || (WHOLE.test(w) && WHOLE.test(v))) return false;
    if (Number(w) === Number(v)) return Number.isSafeInteger(Number(w)) || (DECIMAL.test(w) && DECIMAL.test(v));
    if (!DECIMAL.test(w) || !DECIMAL.test(v) || Math.abs(w - v) > 1e-9 * Math.max(1, Math.abs(w))) return false;
    approximate = true; return true;
  };
  const same = p.length === q.length && p.every((w, i) => one(w, q[i]));
  return { same, approximate: same && approximate };
}
export const same = (a, b) => compared(a, b).same;
/** null when they agree; otherwise what differs. (`note.approximate`: they agree only within a decimal's last digits.) */
export function differs(o, t, note = {}) {
  if (o.invalid || t.refused) return null; if (t.crash) return 'crash';
  if (!!o.failed !== !!t.failed) return o.failed ? 'only the original stops' : 'only Thunder stops';
  const c = compared(o.out, t.out); if (c.approximate) note.approximate = true;
  return c.same ? null : 'prints something else';
}
