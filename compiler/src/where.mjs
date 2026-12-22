// thunder where crash.txt: a crash in your own app, in Python's, Node's, C#'s, Java's, Go's, or Rust's words, said as Thunder lines.
//
//   shop.py, line 19, in average  ──▶  generated/python/shop.py, line 19:  return divide(…)  # thunder:7  ──▶  Shop.thunder, line 7
//
// A trace is only words about files. Before a Thunder line is named, the generated file is found here, the function the trace names has
// to be around that line, the code the trace quotes has to be the code there, and the build has to be of the Thunder file as it is now.
// What does not fit is said, with what to do, and no line is guessed. Nothing is run. (docs/core.md, "A crash in your own app")
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { builtIn, codeFiles, thunderLineOf } from './core/follow.mjs';

const USE = 'Use: thunder where <crash.txt> [--built <folder>] [--json]     or: my-app 2>&1 | thunder where -';
const EXT = { py: 'python', ts: 'typescript', mts: 'typescript', js: 'typescript', mjs: 'typescript', cs: 'csharp', java: 'java', go: 'go', rs: 'rust' };
const RUNTIME = /(?:^|\/)(?:thunder_runtime\.(?:py|mjs|go|rs)|ThunderRuntime\.(?:cs|java)|T\.java)$/;
/** Files of the language itself or of packages: never the reader's own code. */
// (/rustc/<commit>/library/… is Rust's own standard library, as rustup's Rust names it in a backtrace.)
const NOT_YOURS = /^(?:node:|<|\/rustc\/[0-9a-f]+\/)|\/(?:node_modules|site-packages|dist-packages|rustlib|libexec\/src|go\/src|\.cargo|python3[\d.]*)\//;

/** One line of a trace as { path, line, name }, or null. */
export function frameOf(text) {
  let m;
  if ((m = /^\s*File "([^"]+)", line (\d+)(?:, in (.+?))?\s*$/.exec(text))) return { path: m[1], line: +m[2], name: m[3] };
  if ((m = /^\s*at (.+?) in (.+):line (\d+)\s*$/.exec(text))) return { path: m[2], line: +m[3], name: /([\w$<>]+)\(/.exec(m[1])?.[1] };
  if ((m = /^\s*at (?:[\w.@-]*\/)?((?:[\w$]+\.)*)([\w$]+)\.([\w$<>]+)\(([\w$]+\.java):(\d+)\)\s*$/.exec(text))) return { path: `${m[1].replaceAll('.', '/')}${m[4]}`, line: +m[5], name: m[3] };
  if ((m = /^\s*at (?:(?:async )?(.+?) \()?((?:file:\/\/|node:|[/.]|[A-Za-z]:[\\/]).*?):(\d+):\d+\)?\s*$/.exec(text))) return { path: m[2].startsWith('file://') ? decodeURIComponent(m[2].slice(7).replace(/^\/([A-Za-z]:)/, '$1')) : m[2], line: +m[3], name: m[1]?.split(/[ .]/).pop() };
  if ((m = /^\s+(\S.*\.go):(\d+)(?: \+0x[0-9a-f]+)?\s*$/.exec(text))) return { path: m[1], line: +m[2] };
  return null;
}
const SAID = /(\S[^:\n]*?\.thunder), line (\d+)(?: \(reached from ([^)]*)\))?: (.*?)\s+\[(TC\d+)\]/;

/** The crashes in a text: [{ message, frames: [{ path, line, name, quoted }] innermost first, said }]. */
export function crashes(text) {
  const all = text.replaceAll('\r\n', '\n').split('\n'), out = []; let now = null, since = 0;
  const open = (i, python) => { now = { python, frames: [], said: null, message: python ? null : all.slice(0, i).reverse().find((l) => l.trim() && !/^\s*(?:\^|goroutine|stack backtrace|\d+: )/.test(l) && !/^[\w./]+\(.*\)$/.test(l))?.trim() ?? null }; out.push(now); since = 0; };
  for (let i = 0; i < all.length; i++) {
    const l = all[i], said = SAID.exec(l), f = frameOf(l);
    if (/^\s*Traceback \(most recent call last\):/.test(l)) { open(i, true); continue; }
    if (said) { if (!now || now.said || now.frames.length) open(i, false); now.said = { file: said[1].replace(/^.*(?:exception\. |: )/i, ''), line: +said[2], callers: said[3] ?? '', message: said[4], code: said[5] }; since = 0; continue; }
    if (f) {
      if (!now || (!now.python && since > 8)) open(i, false);
      // Go names the function on the line before; Python quotes the code on the line after.
      if (f.path.endsWith('.go')) { const b = /^([^\s(]+(?:\([^)]*\)\.\w+)?[^\s(]*)\(/.exec(all[i - 1] ?? '')?.[1]; f.name = b?.split('.').find((x, k, a) => k > 0 && !/^func\d*$/.test(x) && k >= a.length - (/\.func\d+$/.test(b) ? 2 : 1)); f.deferred = /\.func\d+$/.test(b ?? ''); }
      if (f.path.endsWith('.rs')) f.name = /^\s*\d+: (.*)$/.exec(all[i - 1] ?? '')?.[1].replace(/::\{\{closure\}\}/g, '').split('::').pop();
      if (now.python && !frameOf(all[i + 1] ?? '')) f.quoted = all[i + 1]?.trim();
      now.frames.push(f); since = 0; continue;
    }
    if (now?.python && now.frames.length && !now.message && /^\S/.test(l) && l.trim()) { now.message = l.trim(); now = null; continue; }
    since++;
  }
  for (const c of out) if (c.python) c.frames.reverse();
  return out.filter((c) => c.said || c.frames.length);
}

/** Every build under a folder, a few folders deep: [{ dir, target, record, files }]. */
function builds(top) {
  const out = [], seen = new Set();
  const look = (d, deep) => {
    for (const b of builtIn(d)) if (!seen.has(b.dir)) { seen.add(b.dir); out.push({ ...b, files: codeFiles(b.dir) }); }
    if (deep) for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !/^(?:node_modules|target|bin|obj|\..*)$/.test(e.name)) look(join(d, e.name), deep - 1);
  };
  if (existsSync(top)) look(top, 4);
  return out;
}
const read = (f) => readFileSync(f, 'utf8').replaceAll('\r\n', '\n').split('\n');
const real = (f) => { try { return realpathSync(f); } catch { return null; } };
/** How many of the last parts of two paths are the same. */
const shared = (a, b) => { const x = a.replaceAll('\\', '/').split('/').reverse(), y = b.replaceAll('\\', '/').split('/').reverse(); let n = 0; while (n < x.length && x[n] === y[n]) n++; return n; };
const HEADER = /^(?:export function|def|func|pub fn|public static object|public static Object) (@?[\w$]+)\(/;

/** The Thunder file a build was made from, and whether it is still the same: { path, now } */
function sourceOf(build, name) {
  const s = build.record.sources?.find((x) => x.file === name); if (!s) return null;
  for (let d = resolve(build.dir); ; d = dirname(d)) {
    const at = join(d, s.file);
    if (existsSync(at)) return { path: at, same: createHash('sha256').update(readFileSync(at, 'utf8')).digest('hex') === s.sha256 };
    if (dirname(d) === d) return null;
  }
}

/** A trace's frame as a Thunder line: { thunder: { file, line, text } } or { why } (in a generated file, but not certain), or null (not generated code). */
function place(frame, found) {
  if (RUNTIME.test(frame.path.replaceAll('\\', '/'))) return { runtime: true };
  const here = real(frame.path); let best = [], most = 0;
  for (const b of found) for (const f of b.files) {
    const full = join(b.dir, f); if (EXT[f.split('.').pop()] !== EXT[frame.path.split('.').pop()]) continue;
    const n = here && here === real(full) ? Infinity : shared(frame.path, full.startsWith(process.cwd()) ? relative(process.cwd(), full) : full);
    if (n > most) { most = n; best = [{ b, f, full }]; } else if (n && n === most) best.push({ b, f, full });
  }
  let file, build;
  if (here && most !== Infinity) { const own = read(here); if (!/Generated by the Thunder compiler from /.test(own.slice(0, 3).join('\n'))) return null; file = own; build = best.length === 1 && read(best[0].full).join('\n') === own.join('\n') ? best[0].b : null; }
  else if (!best.length) return null;
  else {
    if (best.length > 1) return { why: `${frame.path} could be ${best.slice(0, 3).map((x) => relative('.', x.full)).join(' or ')}. Say which build is running with --built <folder>.` };
    file = read(best[0].full); build = best[0].b;
  }
  const from = /Generated by the Thunder compiler from (.+?)\.$/.exec(file.slice(0, 3).find((l) => /Generated by/.test(l)) ?? '')?.[1], text = file[frame.line - 1], name = basename(frame.path);
  if (!from) return null;
  if (text === undefined) return { why: `${name} has ${file.length} lines here, and the crash names line ${frame.line}. It came from another build.` };
  if (frame.quoted && frame.quoted !== text.trim()) return { why: `Line ${frame.line} of ${name} here is not the line the crash quotes. It came from another build.` };
  if (frame.name && !/^(?:<|main|init)/i.test(frame.name)) {
    // Every function around the line, the nearest first (a function can be inside another). Languages name an unnamed piece after the one it is in.
    const deep = (l) => l.search(/\S/), is = /lambda\$([\w$]+?)\$\d|<(\w+)>/.exec(frame.name)?.slice(1).find(Boolean) ?? frame.name.replace(/^@/, ''), all = [];
    for (let i = frame.line - 1, d = i >= 0 ? deep(file[i]) : 0; i >= 0; i--) { const h = HEADER.exec(file[i].trim()); if (h && (i === frame.line - 1 || deep(file[i]) < d)) { all.push(h[1].replace(/^@/, '')); d = deep(file[i]); } }
    const around = all[0];
    if (!all.includes(is)) return { why: `Line ${frame.line} of ${name} here is ${around ? `in ${around}` : 'in no function'}, and the crash says ${frame.name}. It came from another build.` };
  }
  const line = thunderLineOf(text); if (!line) return { inside: true };
  return { thunder: thunderLine(from, line, build), generated: { file: relative('.', build ? join(build.dir, build.files.find((f) => basename(f) === name) ?? name) : here), line: frame.line } };
}
function thunderLine(file, line, build) {
  const s = build && sourceOf(build, file);
  if (!s) return { file, line, text: null, sure: false, why: `The build of ${file} is not here, so the line was not checked against it.` };
  if (!s.same) return { file, line, text: null, sure: false, why: `${file} has changed since this code was built, so line ${line} means line ${line} of the earlier version. Build again to match them: thunder build ${relative('.', s.path)} --target ${build.target}` };
  const text = read(s.path)[line - 1]; return text === undefined ? { file, line, text: null, sure: false, why: `${file} has no line ${line}.` } : { file, line, text: text.trim(), sure: true };
}

/** What a text with crashes says, in Thunder lines. `built`: the folder the running build is in, or a folder above it. */
export function whereIs(text, { built = '.' } = {}) {
  const found = builds(built);
  return crashes(text).map((c) => {
    const lines = [], notes = new Set(); let yours = null, python = c.python;
    for (const f of c.frames) {
      if (f.deferred || f.name === '__setattr__') continue; // (Go naming the clean-up of a function it names again below; a record's rule, which the message names)
      const p = place(f, found);
      if (p?.why) notes.add(p.why);
      else if (p?.thunder) { const last = lines.at(-1); yours = null; 
        // One Thunder line can be two pieces of code, one calling the other (a list made item by item): it is said once. The same piece again is a function calling itself.
        if (last && last.line === p.thunder.line && last.file === p.thunder.file) { if (last.generated.line === p.generated.line) last.times = (last.times ?? 1) + 1; }
        else lines.push({ ...p.thunder, generated: p.generated });
      }
      else if (!p && !yours && (lines.length || c.said) && !NOT_YOURS.test(f.path.replaceAll('\\', '/'))) yours = { file: existsSync(f.path) ? relative('.', real(f.path)) : f.path, line: f.line };
    }
    let path = lines;
    if (c.said) {
      // The small runtime already named the lines (every language when Thunder runs it; C#, Java, and Rust in any app).
      const known = found.flatMap((x) => x.record.sources?.map((s) => s.file) ?? []).filter((f) => c.said.file.endsWith(f)).sort((x, y) => y.length - x.length)[0];
      c.said.file = known ?? (/\s/.test(c.said.file) && /\d{2}/.test(c.said.file) ? c.said.file.split(/\s+/).pop() : c.said.file); // (a log puts a time and a level before it)
      const b = found.filter((x) => x.record.sources?.some((s) => s.file === c.said.file)), runs = c.said.callers.split(', then ').filter(Boolean).map((x) => /^line (\d+)(?:, (\d+) times over)?$/.exec(x)).filter(Boolean);
      const build = b.find((x) => sourceOf(x, c.said.file)?.same) ?? b[0];
      const one = new Set(build?.record.sources?.map((s) => s.file)).size <= 1;
      if (runs.length && !one && !lines.length) notes.add(`The program has several files, and the message does not say which file line ${runs[0][1]} is in.`);
      path = !one && lines.length && lines[0].line === c.said.line && lines[0].file === c.said.file ? lines : [{ ...thunderLine(c.said.file, c.said.line, build) }, ...runs.map((m) => ({ ...(one ? thunderLine(c.said.file, +m[1], build) : { file: null, line: +m[1], text: null, sure: false }), ...(m[2] ? { times: +m[2] } : {}) }))];
    }
    for (const l of path) if (l.why) notes.add(l.why);
    const message = c.said?.message ?? c.message?.replace(/^(?:Unhandled exception\. |panic: |Exception in thread "[^"]*" )/, '').replace(/ \[recovered.*\]$/, '').replace(/^[\w.$]+(?: \[Error\])?: /, '') ?? null;
    return { message, path: path.map(({ why, ...l }) => l), yours, notes: [...notes], sure: path.length > 0 && path.every((l) => l.sure || l.file === null) && !notes.size };
  });
}

export function whereCommand(args, { out = console.log, err = console.error, stdin = () => readFileSync(0, 'utf8') } = {}) {
  const json = args.includes('--json'), b = args.indexOf('--built'), built = b >= 0 ? args[b + 1] : '.', rest = args.filter((a, i) => a !== '--json' && (b < 0 || (i !== b && i !== b + 1)));
  const bad = rest.find((a) => a.startsWith('--')); if (bad || rest.length !== 1 || !built || args.includes('--help')) { (args.includes('--help') ? out : err)(bad && bad !== '--help' ? `thunder where: I don't know the option "${bad}". ${USE}` : USE); return args.includes('--help') ? 0 : 1; }
  if (!existsSync(built)) { err(`thunder where: there is no folder ${built}.`); return 1; }
  if (rest[0] !== '-' && !existsSync(rest[0])) { err(`thunder where: there is no file ${rest[0]}. Save what your app printed to a file, or send it here: my-app 2>&1 | thunder where -`); return 1; }
  const found = whereIs(rest[0] === '-' ? stdin() : readFileSync(rest[0], 'utf8'), { built }), ok = found.length > 0 && found.every((c) => c.sure);
  if (json) { out(JSON.stringify({ schema: 'thunder-where-v1', sure: ok, crashes: found }, null, 2)); return ok ? 0 : 1; }
  if (!found.length) { err('thunder where: there is no crash in that text that I can read. I read what Python, Node, C#, Java, Go, and Rust print.'); return 1; }
  found.forEach((c, n) => {
    if (n) out('');
    out(c.message ?? 'It stopped.');
    const wide = Math.max(0, ...c.path.map((l) => `${l.file ?? ''}, line ${l.line}`.length));
    c.path.forEach((l, i) => out(`  ${i ? 'called from' : 'at         '} ${`${l.file ? `${l.file}, ` : ''}line ${l.line}`.padEnd(wide)}${l.times > 1 ? `  ${l.times} times over` : ''}${l.text ? `  ${l.text}` : ''}`.trimEnd()));
    if (!c.path.length) out('  No line of this crash is in code Thunder wrote.');
    if (c.yours) out(`  called from ${c.yours.file}, line ${c.yours.line} (your code)`);
    for (const w of c.notes) out(`  Not certain: ${w}`);
  });
  return ok ? 0 : 1;
}
