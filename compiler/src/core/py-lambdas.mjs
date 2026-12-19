// Gives each little function made on the spot (lambda x: x * 2) a name of its own on the lines just before the one that
// uses it, so Thunder can print it as a "To" block. Browser-safe.
//
// It means the same in Python: both are made when the line runs, and both read the names around them when they are
// called. The ones that do not (an input filled in when it is made, a name of a list made in one line) are left as they
// are, and the translator says why. So are the ones Core says in its own words: sorted(xs, key=lambda …), map, filter.

import { signature } from './py-kinds.mjs';

/** For each character of the source: how many brackets are open before it, or -1 inside text or a comment. */
function depths(s) {
  const d = new Int32Array(s.length + 1); let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '#') { while (i < s.length && s[i] !== '\n') d[i++] = -1; i--; continue; }
    if (c === '"' || c === "'") {
      const q = s.startsWith(c.repeat(3), i) ? c.repeat(3) : c; let j = i + q.length;
      while (j < s.length && !s.startsWith(q, j) && !(q.length === 1 && s[j] === '\n')) j += s[j] === '\\' ? 2 : 1;
      j = Math.min(s.length, j + q.length);
      for (; i < j; i++) d[i] = -1;
      i--; continue;
    }
    if (')]}'.includes(c)) n = Math.max(0, n - 1);
    d[i] = n;
    if ('([{'.includes(c)) n++;
  }
  d[s.length] = 0;
  return d;
}
const words = (t) => new Set(t.match(/(?<![\w.])[A-Za-z_]\w*/g) ?? []);

/** One lambda given a name, or null when none is left that can have one. at: which line of the source each line is. */
function one(s, at) {
  const d = depths(s), inside = [];
  for (const m of s.matchAll(/\blambda\b/g)) {
    const p = m.index, dp = d[p];
    if (dp < 0 || inside.some(([a, b]) => p > a && p < b)) continue;
    // Its inputs end at the colon; what it gives back ends at the comma, bracket, or line that closes it.
    let c = p; while (c < s.length && !(s[c] === ':' && d[c] === dp)) c++;
    let z = c + 1;
    for (; z < s.length; z++) {
      if (d[z] < 0) { if (s[z] === '#' && dp === 0) break; continue; }
      if (d[z] < dp || (d[z] === dp && (',;:'.includes(s[z]) || (s[z] === '\n' && dp === 0) || (')]}'.includes(s[z]) && dp > d[z]) || (/\s/.test(s[z - 1]) && /^for\b/.test(s.slice(z, z + 4)))))) break;
    }
    inside.push([p, z]);
    let b = p; while (b > 0 && !(s[b - 1] === '\n' && d[b - 1] === 0 && s[b - 2] !== '\\')) b--;
    let end = p; while (end < s.length && !(s[end] === '\n' && d[end] === 0)) end++;
    const before = s.slice(b, p), indent = /^\s*/.exec(before)[0], head = before.trim();
    if (/(?:\bkey\s*=|\b(?:map|filter|defaultdict|cmp_to_key)\()\s*$/.test(before) || /^(?:elif|else|except|finally|case|@|def|class|async)\b/.test(head) || /^@/.test(head)) continue;
    const params = s.slice(p + 6, c).trim(), body = s.slice(c + 1, z).split('\n').map((l) => l.trim()).join(' ').trim();
    if (!/^(?:[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)?$/.test(params) || !body || /:=|\byield\b|\bawait\b|#/.test(body)) continue;
    // A name that [… for x in …] sets around it is set again for each one.
    const own = new Set(params.split(',').map((x) => x.trim())), used = words(body);
    const around = [...s.slice(b, end).matchAll(/\bfor\s+([\w\s,()]+?)\s+in\b/g)].filter((f) => d[b + f.index] > 0).flatMap((f) => f[1].match(/\w+/g) ?? []);
    if (around.some((n) => used.has(n) && !own.has(n))) continue;
    // Directly in a class it would become a method.
    const lines = s.slice(0, b).split('\n'); let up = lines.length - 1;
    while (up >= 0 && (!lines[up].trim() || /^\s*[#)\]}]/.test(lines[up]) || /^\s*/.exec(lines[up])[0].length >= indent.length)) up--;
    if (indent && /^\s*class\b/.test(lines[up] ?? '')) continue;
    const line = s.slice(0, p).split('\n').length - 1, first = lines.length - 1, span = s.slice(p, z).split('\n').length - 1;
    const named = /^\s*([A-Za-z_]\w*)\s*(?::[^=]*)?=\s*$/.exec(before);
    // (xs.append(x) gives nothing back: it is a step.)
    const step = /^[A-Za-z_][\w.]*(?:\[[^[\]]*\])?\.(?:append|appendleft|extend|add|discard|remove|insert|update|clear|sort|reverse)\(/.test(body) && depths(body).every((x, i) => i <= body.indexOf('(') || x !== 0 || i >= body.length - 1);
    const def = (n) => `${indent}def ${n}(${params}):\n${indent}    ${step ? '' : 'return '}${body}`;
    const map = (cut) => [...at.slice(0, first), at[line], at[line], ...(cut ? [] : at.slice(first, line + 1)), ...at.slice(line + 1 + span)];
    if (named && /^\s*(?:#.*)?$/.test(s.slice(z, end)) && first === line && (s.match(new RegExp(`(?<![\\w.])${named[1]}\\s*(?::[^=\\n]*)?=(?!=)`, 'g')) ?? []).length === 1) {
      return { source: `${s.slice(0, b)}${def(named[1])}${s.slice(end)}`, lines: map(true) };
    }
    const all = words(s), base = `${wordFor(s, d, p, dp) ?? ''}_rule`.replace(/^_+/, ''); let name = base;
    for (let k = 2; all.has(name); k++) name = `${base}${k}`;
    return { source: `${s.slice(0, b)}${def(name)}\n${s.slice(b, p)}${name}${s.slice(z)}`, lines: map(false) };
  }
  return null;
}

/** What the function that receives it calls it: MinHeap([], lambda a, b: …) gives "less". */
function wordFor(s, d, p, dp) {
  // ((lambda x: …), y): the brackets around it alone are not a call's.
  while (s[p - 1] === '(' && !/[\w)\]]\s*$/.test(s.slice(0, p - 1))) { p--; dp--; }
  const plain = (n) => n.replace(/^(?:\*+|_+|is_|has_)+/, '');
  const by = /([A-Za-z_]\w*)\s*=\s*$/.exec(s.slice(0, p)) ?? /["']([A-Za-z_]\w*)["']\s*:\s*$/.exec(s.slice(0, p)); if (by) return plain(by[1]);
  let i = p - 1, n = 0; while (i >= 0 && !(d[i] === dp - 1 && '([{'.includes(s[i]))) { if (s[i] === ',' && d[i] === dp) n++; i--; }
  const f = s[i] === '(' && /([A-Za-z_]\w*)\s*$/.exec(s.slice(0, i))?.[1]; if (!f) return null;
  const src = s.split('\n'); let at = src.findIndex((l) => new RegExp(`^\\s*def ${f}\\s*\\(`).test(l)), skip = 0;
  if (at < 0) { const c = src.findIndex((l) => new RegExp(`^\\s*class ${f}\\b`).test(l)); if (c < 0) return null; at = src.findIndex((l, k) => k > c && /^\s+def __init__\s*\(/.test(l)); skip = 1; }
  return at < 0 ? null : plain(signature(src, at + 1).inputs[n + skip]?.name ?? '') || null;
}

/** largest(xs, len), where largest is a function of this file: Python's own len is given as lambda x: len(x). */
function builtins(s) {
  if (!/[(,=]\s*(?:len|abs|str|int|ord|chr|sum|sorted|[A-Za-z_]\w*\.(?:append|add))\s*[,)]/.test(s)) return s;
  const d = depths(s), own = new Set([...s.matchAll(/^\s*(?:def|class)\s+(\w+)/gm)].map((m) => m[1])); let out = '', last = 0;
  for (const m of s.matchAll(/(?<=[(,=]\s*)(?:len|abs|str|int|ord|chr|sum|sorted|([A-Za-z_]\w*)\.(?:append|add))(?=\s*[,)])/g)) {
    if (d[m.index] < 1 || own.has(m[0]) || (m[1] && (s.match(new RegExp(`(?<![\\w.])${m[1]}\\s*(?::[^=\\n]*)?=(?!=)`, 'g')) ?? []).length > 1)) continue;
    let i = m.index - 1; while (i >= 0 && !(d[i] === d[m.index] - 1 && '([{'.includes(s[i]))) i--;
    const f = s[i] === '(' && /(?<!def\s)(?<![\w.])([A-Za-z_]\w*)\s*$/.exec(s.slice(0, i))?.[1];
    if (!f || !own.has(f) || /\b(?:def|class)\s+\w+\s*$/.test(s.slice(0, i)) || /\bkey\s*=\s*$/.test(s.slice(0, m.index))) continue;
    out += `${s.slice(last, m.index)}lambda x: ${m[0]}(x)`; last = m.index + m[0].length;
  }
  return out + s.slice(last);
}

/** The source with its lambdas named, and which line of it each line was: { source, lines }, or null when nothing changed. */
export function nameLambdas(text, before = () => null) {
  const b = before(text), source = builtins(b?.source ?? text);
  if (!/\blambda\b/.test(source)) return b;
  let r = { source, lines: b?.lines ?? source.split('\n').map((_, i) => i + 1) }, changed = !!b;
  for (let n = 0; n < 200; n++) { const next = one(r.source, r.lines); if (!next) break; r = next; changed = true; }
  return changed ? r : null;
}
