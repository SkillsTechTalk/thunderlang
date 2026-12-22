// The comments of a program, carried over to its Core: each stays beside the line it was written beside, or above the
// line it was written above. While Core is printed, each line ends with which line of the source it came from ("  #@12",
// a Core comment, so the text compiles all along); the last step puts the author's comments there instead.
// Browser-safe.

const MARK = / {2}#@(\d+)$/;
export const marked = (text, line) => (line && !/^\s*#/.test(text) ? `${text}  #@${line}` : text);
/** A marked line as [its text, the source line it came from]. */
export const unmarked = (l) => { const m = MARK.exec(l); return m ? [l.slice(0, m.index), Number(m[1])] : [l, null]; };
export const withoutMarks = (core) => core.replace(/ {2}#@\d+$/gm, '');
/** The marks with each line told as `at` tells it. */
export const movedMarks = (core, at) => core.replace(/ {2}#@(\d+)$/gm, (_, n) => `  #@${at(Number(n))}`);

// Notes to a tool, not to a reader.
const TOOL = /^(?:!|type:\s*ignore|noqa\b|pylint:|mypy:|pragma\b|-\*-|fmt:|isort:|eslint|@ts-|prettier-ignore|tslint:|region\b|endregion\b|<\/?summary>|\/)/;

/** Each comment of the source: { line, text, own, col, pad } (own: alone on its line; col: where it starts; pad: the spaces
 *  after the first one past # or //, kept so commented-out code keeps its shape). */
export function readComments(source, language) {
  const hash = ['python', 'ruby', 'elixir', 'r', 'shell'].includes(language), src = String(source), out = []; let line = 1, bare = true;
  const note = (raw, own, col) => raw.split('\n').forEach((t, i) => { const text = t.trim().replace(/^\*+\s?/, '').trim(); const pad = col === undefined ? 0 : Math.max(0, /^ */.exec(t)[0].length - 1); if (text && !TOOL.test(text)) out.push({ line: line + i, text: text.replace(/[\u0000-\u001f]/g, ' '), own, col, pad }); });
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\n') { line++; bare = true; continue; }
    if (/\s/.test(c)) continue;
    const skip = (to) => { const s = src.slice(i, to); line += s.split('\n').length - 1; i = to - 1; bare = false; };
    if (hash ? c === '#' : src.startsWith('//', i)) { let to = src.indexOf('\n', i); if (to < 0) to = src.length; note(src.slice(i, to).replace(hash ? /^#+/ : /^\/\/(?=[^/]|$)/, '').replace(/^\/\/\/+/, hash ? '$&' : '/'), bare, i - src.lastIndexOf('\n', i - 1) - 1); i = to - 1; continue; }
    if (!hash && src.startsWith('/*', i)) { let to = src.indexOf('*/', i); to = to < 0 ? src.length : to + 2; const own = bare, s = src.slice(i, to); note(s.replace(/^\/\*+/, '').replace(/\*+\/$/, ''), own); line += s.split('\n').length - 1; i = to - 1; continue; }
    if (hash && /^(?:"""|''')/.test(src.slice(i, i + 3))) { const to = src.indexOf(src.slice(i, i + 3), i + 3); skip(to < 0 ? src.length : to + 3); continue; }
    if (!hash && language === 'java' && src.startsWith('"""', i)) { const to = src.indexOf('"""', i + 3); skip(to < 0 ? src.length : to + 3); continue; }
    if (c === '"' || c === "'" || (c === '`' && !hash)) {
      if (c === "'" && language === 'rust' && !/^'(?:\\.[^']*|[^'\\])'/.test(src.slice(i, i + 12))) { bare = false; continue; }
      let j = i + 1; while (j < src.length && src[j] !== c && (c === '`' || src[j] !== '\n')) j += src[j] === '\\' && src[i - 1] !== '@' ? 2 : 1;
      skip(Math.min(src.length, src[j] === '\n' ? j : j + 1)); continue;
    }
    bare = false;
  }
  return out;
}

/** The Core with the source's comments in it, and no marks. */
export function withComments(core, source, language) {
  const all = readComments(source, language); if (!all.length) return withoutMarks(core);
  const rows = core.split('\n').map((l) => { const [text, from] = unmarked(l); return { text, from, above: [], below: [], beside: null }; });
  const at = [...new Set(rows.map((r) => r.from).filter(Boolean))].sort((a, b) => a - b), end = [];
  const lines = String(source).split('\n'), indent = (n) => /^[ \t]*/.exec(lines[n - 1] ?? '')[0].length;
  for (const c of all) {
    if (!c.own) { const r = rows.find((x) => x.from === c.line); if (r) r.beside = r.beside ? `${r.beside}; ${c.text}` : c.text; continue; }
    const text = ' '.repeat(c.pad ?? 0) + c.text, next = at.find((n) => n > c.line);
    // Deeper than the line after it (or, last of all, indented at all): it belongs to the block it is in, so it stays after the line before it.
    const prev = c.col !== undefined && (next === undefined ? c.col > 0 : c.col > indent(next)) ? at.findLast((n) => n < c.line) : undefined;
    const p = prev !== undefined && rows.findLast((x) => x.from === prev);
    if (p) { const d = /^\s*/.exec(p.text)[0].length + (/:\s*$/.test(p.text) ? 2 : 0); p.below.push(`${' '.repeat(d)}# ${text}`); continue; }
    const r = next && rows.find((x) => x.from === next); if (r) r.above.push(text); else end.push(text);
  }
  // Comments beside lines that follow each other, equally deep, start in one column.
  for (let i = 0; i < rows.length;) {
    const deep = (r) => /^\s*/.exec(r.text)[0].length;
    let j = i; while (j < rows.length && rows[j].beside && deep(rows[j]) === deep(rows[i])) j++;
    if (j === i) { i++; continue; }
    const group = rows.slice(i, j), wide = Math.max(...group.map((r) => r.text.length).filter((n) => n <= 72), 0);
    for (const r of group) r.text = `${r.text.padEnd(wide)}  # ${r.beside}`;
    i = j;
  }
  const out = rows.flatMap((r) => [...r.above.map((t) => `${/^\s*/.exec(r.text)[0]}# ${t}`), r.text, ...r.below]);
  if (end.length) { while (out.length && !out.at(-1).trim()) out.pop(); out.push('', ...end.map((t) => `# ${t}`), ''); }
  return out.join('\n');
}
