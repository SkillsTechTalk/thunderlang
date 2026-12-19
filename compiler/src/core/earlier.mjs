// Code that builds on code shown before it (a lesson's next sample, a file that uses another one): which of the earlier
// definitions it needs, those and the code translated together, and only the code's own part given back.
// Browser-safe (no Node APIs).
import { topParts } from './c-parse.mjs';
import { unmarked, movedMarks } from './comments.mjs';

const CONSTANT = /^[A-Z][A-Z0-9_]*$/;
/**
 * The top-level definitions of a source: [{ names, text, line, uses }]. Functions, classes, types, imports (Python),
 * constants, and the values it keeps, unless its own steps go on to use them (what they hold then is not what is written).
 */
export function definitions(source, language) {
  const parts = partsOf(source, language), steps = new Set(parts.filter((p) => !p.names.length).flatMap((p) => [...p.uses]));
  return parts.filter((p) => p.names.length && (!p.value || p.names.some((n) => CONSTANT.test(n)) || !p.names.some((n) => steps.has(n))));
}
const partsOf = (source, language) => { const src = String(source).replace(/\r\n?/g, '\n'); return language === 'python' ? pythonParts(src) : topParts(src, language); };
const KEYWORDS = new Set(('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield None True False '
  + 'self cls').split(' '));
function pythonParts(src) {
  // Texts and comments hold no names. (Their length and line breaks stay, so every position still fits.)
  const bare = src.replace(/("""|''')[\s\S]*?\1|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*/g, (m) => m.replace(/[^\n]/g, (c, i) => (i === 0 && m[0] !== '#' ? '0' : ' ')));
  const lines = src.split('\n'), plain = bare.split('\n'), out = []; let depth = 0, at = null;
  const close = (to) => { if (at !== null) { let end = to; while (end > at && !lines[end - 1].trim()) end--; add(at, end); } };
  const add = (from, to) => {
    const text = lines.slice(from, to).join('\n'), code = plain.slice(from, to).join('\n'), head = code.replace(/^(?:@[^\n]*\n)+/, '');
    let names = [], value = false;
    const def = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(head), im = /^(?:from\s+[\w.]+\s+)?import\s+([\s\S]+)$/.exec(head), set = /^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?::[^=\n]+)?=(?!=)/.exec(head);
    if (def) names = [def[1]]; else if (im) names = im[1].replace(/[()]/g, '').split(',').map((w) => w.trim().split(/\s+as\s+/)).map((w) => (w[1] ?? w[0]).split('.')[0]).filter(Boolean);
    else if (set) { names = set[1].split(/\s*,\s*/); value = !/^\s*lambda\b/.test(head.slice(set[0].length)); }
    // Its own names: inputs, what it gives a value, what its loops go through.
    const own = new Set(names), bind = (t) => { for (const n of t.replace(/:[^,]*|=[^,]*/g, '').match(/[A-Za-z_]\w*/g) ?? []) own.add(n); };
    if (def) { for (const m of code.matchAll(/\bdef\s+(\w+)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) { own.add(m[1]); bind(m[2].replace(/\[[^\]]*\]/g, '')); } for (const m of code.matchAll(/^\s+([A-Za-z_][\w ,()]*?)\s*(?::[^=\n]+)?=(?!=)/gm)) bind(m[1]); }
    for (const m of code.matchAll(/\bfor\s+([\w\s,()]+?)\s+in\b|\blambda\s+([^:]*):|\bas\s+(\w+)|\b(\w+)\s*:=/g)) bind(m[1] ?? m[2] ?? m[3] ?? m[4]);
    const uses = new Set(); if (!im) {
      // (f"{NAME}": a name inside the braces of a text is used too. A keyword input, f(size=3), is not a use.)
      const inText = [...text.matchAll(/\bf(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/g)].flatMap((m) => [...m[0].matchAll(/\{([^{}]*)/g)].map((x) => x[1])).join(' ');
      for (const m of `${code} ${inText}`.matchAll(/(?<![\w.])[A-Za-z_]\w*(?!\s*=(?!=)(?=[^\n]*\)))/g)) if (!KEYWORDS.has(m[0]) && !own.has(m[0])) uses.add(m[0]);
    }
    out.push({ names, text, line: from + 1, uses, ...(value ? { value } : {}) });
  };
  plain.forEach((t, i) => {
    if (depth === 0 && /^[^\s)\]}]/.test(t) && !(at !== null && /^@/.test(plain[i - 1] ?? ''))) { close(i); at = i; }
    for (const c of t) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c) && depth) depth--; }
  });
  close(lines.length);
  return out;
}
/** The names a source uses that it does not define itself, and the ones it defines. */
function wanted(source, language) {
  const parts = partsOf(source, language), have = new Set(parts.flatMap((p) => p.names)), uses = new Set(parts.flatMap((p) => [...p.uses]));
  return { have, uses: [...uses].filter((n) => !have.has(n)) };
}
/** The earlier definitions `source` needs, and what those need, in the order they were written: [{ name, from, line, text }]. */
export function neededFrom(source, language, earlier) {
  const pool = earlier.map((s) => definitions(s, language)), taken = new Map();
  const { have, uses } = wanted(source, language);
  // A name means what was defined last before the place it is used in.
  const need = (name, before) => {
    if (have.has(name)) return;
    for (let i = before; i >= 0; i--) {
      const found = pool[i].filter((p) => p.names.includes(name)); if (!found.length) continue;
      for (const p of found) for (const n of p.names) have.add(n);
      for (const p of found) { taken.set(p, i); for (const n of p.uses) need(n, i); }
      return;
    }
  };
  for (const n of uses) need(n, pool.length - 1);
  return [...taken].sort(([p, i], [q, j]) => i - j || p.line - q.line).map(([p, i]) => ({ names: p.names, from: i, line: p.line, text: p.text }));
}
/**
 * One translation of the needed definitions followed by the source, as two: { core, functions, module } of the source
 * alone (its own line numbers), and `needs` with the Core of the definitions it builds on. Both together are the program.
 */
export function ownPart(r, above, needs) {
  const before = [], mine = [], lineOf = new Map(r.functions.filter((f) => f.coreName).map((f) => [f.coreName, f.line]));
  const classes = new Map(); above.split('\n').forEach((t, i) => { const m = /\b(?:class|record|struct|interface|type)\s+(?:struct\s+)?([A-Za-z_]\w*)/.exec(t); if (m && !classes.has(m[1])) classes.set(m[1], i + 1); });
  const shift = above.split('\n').length;
  const where = (block) => {
    for (const l of block) { const n = unmarked(l)[1]; if (n) return n; }
    for (const l of block) { const n = /\(line (\d+)\)|"Line (\d+)\b/.exec(l); if (n) return Number(n[1] ?? n[2]); }
    const has = /^An? ([\w ]+?) has:/.exec(block[0]); if (has) return classes.get(has[1].replace(/ /g, '')) ?? classes.get(has[1]) ?? shift + 1;
    const to = /^To (.+?)(?: with .*|:.*)?$/.exec(unmarked(block[0])[0]); if (to) for (const [n, l] of lineOf) if (to[0].startsWith(`To ${n}`) && /^(?:$|:| with )/.test(to[0].slice(n.length + 3))) return l;
    return shift + 1;
  };
  // A block is a line at the left edge and what is inside it.
  const blocks = []; for (const l of r.core.split('\n')) { if (!blocks.length || (/^\S/.test(l) && blocks.at(-1).some((x) => x.trim()))) blocks.push([l]); else blocks.at(-1).push(l); }
  for (const b of blocks) (where(b) <= shift ? before : mine).push(...b);
  const own = (n) => (n == null ? n : n - shift);
  const said = (l) => l.replace(/\(line (\d+)\)/g, (m, n) => (Number(n) > shift ? `(line ${n - shift})` : m)).replace(/"Line (\d+)\b/g, (m, n) => (Number(n) > shift ? `"Line ${n - shift}` : m));
  const trim = (ls) => `${ls.join('\n').replace(/^\n+/, '').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
  const isMine = (x) => x.line == null || x.line > shift, moved = (x) => ({ ...x, line: own(x.line) });
  const fns = r.functions.filter(isMine).map((f) => ({ ...moved(f), notTranslated: f.notTranslated.map(moved), assumptions: f.assumptions.map(moved) }));
  const rest = r.functions.filter((f) => !isMine(f)), missed = [...rest.flatMap((f) => f.notTranslated), ...r.module.notTranslated.filter((m) => !isMine(m))];
  return { ...r, core: movedMarks(trim(mine).split('\n').map(said).join('\n'), own), functions: fns,
    module: { ...r.module, notTranslated: r.module.notTranslated.filter(isMine).map(moved), ...(r.module.assumptions ? { assumptions: r.module.assumptions.filter(isMine).map(moved) } : {}) },
    needs: { names: needs.flatMap((n) => n.names), core: trim(before), functions: rest, notTranslated: missed } };
}
