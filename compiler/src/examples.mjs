// examplesOf(source): every example in a Thunder file, as data, so tools (OpenThunder's Check, the Design Recipe
// screens, agents) read examples through one call instead of parsing Thunder text.
//
//   Thunder Core:  Test "members get 20% off":
//                    Expect calculate discount with 150 and yes to be 30
//                    Expect withdraw with 10 and 30 to fail with "Insufficient funds"
//   Mission:       test SpendAdmission
//                    case below the budget
//                      given remainingCents 100, reservedCents 99
//                      expect Admit
//                    scenario a refund                       (a lifecycle)
//                      events submit, approve
//                      expect Approved
//
// The examples are read from the file's text as written: an example is found even when another part of the file
// does not compile yet, because a person changing a file is exactly when a tool needs to see its examples.
// Shape: thunder-examples-v1 (see EXAMPLE below). The syntax read here is stable; a change to it is announced first.

import { parseCore } from './core/index.mjs';
import { fileKind } from './core/kind.mjs';
import { parseIntent } from './parse.mjs';

export const EXAMPLES_SCHEMA = 'thunder-examples-v1';

/**
 * One example:
 *   { kind: 'expect' | 'case' | 'scenario',
 *     block: the Test title, or the decision/lifecycle a mission test is for,
 *     name: the case or scenario name (missions), or null,
 *     line: the example's line (1-based),
 *     subject: { kind: 'function' | 'decision' | 'lifecycle' | 'expression', name },
 *     inputs: [{ name: string | null, text }]   (Core: in order, unnamed; missions: given name and value; scenario:
 *                                                 one input per event, named "event"),
 *     expected: { mode: 'equals' | 'compares' | 'fails' | 'result' | 'state' | 'valid' | 'invalid' | 'none',
 *                 comparison: 'is' | 'is at least' | …, text },
 *     raw: the example's own text (Core: its line; missions: its block, joined) }
 */
export const EXAMPLE = null;

const COMPARISON = { __proto__: null, '==': 'is', '!=': 'is not', '>=': 'is at least', '<=': 'is at most', '>': 'is more than', '<': 'is less than' };

/**
 * An Expect line in its parts, as written: { what, verb: 'be' | 'fail' | 'contain', tail } ("Expect <what> to be
 * <tail>"), without its comment. Words inside text or brackets are never taken for "to be". Null when there is none.
 */
function cutExpect(raw) {
  const line = String(raw).trim().replace(/^expect\s+/i, '');
  let depth = 0, quote = null, end = line.length, cut = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === '\\') i++; else if (c === quote || (quote === '”' && c === '"')) quote = null; continue; }
    if (c === '"' || c === '“') { quote = c === '“' ? '”' : c; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) { end = i; break; }
    else if (depth === 0 && !cut && /\s/.test(c)) {
      const m = /^\s+to\s+(be|fail|contain)(?![\p{L}\p{N}_])/iu.exec(line.slice(i));
      if (m) cut = { at: i, after: i + m[0].length, verb: m[1].toLowerCase() };
    }
  }
  return cut ? { what: line.slice(0, cut.at).trim(), verb: cut.verb, tail: line.slice(cut.after, end).trim() } : null;
}

/** What a "to be …" or "to contain …" line expects. `op` is the parser's comparison, when it read one. */
function expectedOf({ verb, tail }, check = null) {
  if (verb === 'fail') return { mode: 'fails', comparison: null, text: /^with\s+(.*)$/is.exec(tail)?.[1]?.trim() ?? null };
  if (verb === 'contain') return { mode: 'compares', comparison: 'contains', text: tail || null };
  const word = (re, comparison) => { const m = re.exec(tail); return m ? { mode: 'compares', comparison, text: m[1].trim() } : null; };
  const said = word(/^between\s+(.*)$/is, 'is between') ?? word(/^at\s+least\s+(.*)$/is, 'is at least') ?? word(/^at\s+most\s+(.*)$/is, 'is at most')
    ?? word(/^(?:more\s+than|greater\s+than|above)\s+(.*)$/is, 'is more than') ?? word(/^(?:less\s+than|fewer\s+than|below)\s+(.*)$/is, 'is less than')
    ?? word(/^not\s+(.*)$/is, 'is not') ?? word(/^in\s+(.*)$/is, 'is in');
  if (said && (!check || check.k !== 'cmp' || check.op !== '==')) return said;
  if (check?.k === 'cmp' && check.op !== '==') return { mode: 'compares', comparison: COMPARISON[check.op] ?? check.op, text: tail || null };
  return { mode: 'equals', comparison: 'is', text: tail || null };
}

/** Split `a, b and c` into its top-level parts (not inside quotes, brackets, or parentheses). */
function splitArgs(text) {
  const parts = [];
  let depth = 0, quote = null, cur = '';
  const flush = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { cur += c; if (c === quote && text[i - 1] !== '\\') quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (depth === 0 && c === ',') { flush(); continue; }
    if (depth === 0 && text.startsWith(' and ', i)) { flush(); i += 4; continue; }
    cur += c;
  }
  flush();
  return parts;
}

/** The inputs of `Expect <function> with <inputs> to …`, as the person wrote them, or null when they cannot be cut. */
function inputsOf(cut, e) {
  const n = e.args?.length ?? 0;
  if (n === 0) return [];
  if (!cut) return null;
  const w = cut.what.toLowerCase().indexOf(' with ');
  if (w < 0) return null;
  const parts = splitArgs(cut.what.slice(w + 6));
  return parts.length === n ? parts.map((text) => ({ name: null, text })) : null;
}

function coreExamples(source, file) {
  const r = parseCore(source, { file });
  const out = [];
  for (const t of (r.body ?? []).filter((s) => s.k === 'test')) {
    for (const s of t.body ?? []) {
      if (s.k !== 'expect') continue;
      const raw = String(s.raw ?? '').trim();
      const e = s.e ?? {};
      const isCall = e.k === 'call';
      const cut = cutExpect(raw);
      // (A line with no "to be" checks that what it says is true.)
      const expected = cut ? expectedOf(cut, s.check) : { mode: 'equals', comparison: 'is', text: null };
      const inputs = isCall ? inputsOf(cut, e) : [];
      out.push({
        kind: 'expect', block: t.title ?? null, name: null, line: s.line,
        subject: isCall ? { kind: 'function', name: e.text ?? e.name } : { kind: 'expression', name: null },
        inputs: inputs ?? [],
        ...(inputs == null ? { inputsUnread: true } : {}),
        expected, raw,
      });
    }
  }
  // Expect lines the parser could not place (a test file that calls functions defined in another file, or a line
  // that does not parse yet) are read from their text, and say so (fromText).
  const seen = new Set(out.map((e) => e.line));
  const lines = String(source).split('\n');
  let block = null;
  lines.forEach((line, i) => {
    const t = /^test\s+"([^"]*)"\s*:\s*$/i.exec(line);
    if (t) { block = t[1]; return; }
    if (line.trim() && !/^\s/.test(line)) { block = null; return; }
    const cut = block != null && !seen.has(i + 1) && /^\s+expect\s/i.test(line) ? cutExpect(line) : null;
    if (!cut) return;
    const { what } = cut;
    const w = what.toLowerCase().indexOf(' with ');
    const name = w >= 0 ? what.slice(0, w).trim() : null;
    const expected = expectedOf(cut);
    out.push({
      kind: 'expect', block, name: null, line: i + 1,
      subject: name ? { kind: 'function', name } : { kind: 'expression', name: null },
      inputs: name ? splitArgs(what.slice(w + 6)).map((text) => ({ name: null, text })) : [],
      expected, raw: line.trim(), fromText: true,
    });
  });
  out.sort((a, b) => a.line - b.line);
  return { examples: out, problems: (r.diagnostics ?? []).filter((d) => d.severity !== 'warning').length };
}

function missionExamples(source) {
  const ast = parseIntent(source);
  const lifecycles = new Set((ast.lifecycles ?? []).map((l) => l.name));
  const lines = source.split('\n');
  const blockText = (line) => {
    // The case's own lines: its header and the lines indented under it.
    const start = line - 1;
    const ind = (lines[start] ?? '').match(/^\s*/)[0].length;
    const out = [lines[start]?.trim() ?? ''];
    for (let i = start + 1; i < lines.length && (lines[i].trim() === '' || lines[i].match(/^\s*/)[0].length > ind); i++) if (lines[i].trim()) out.push(lines[i].trim());
    return out.join('\n');
  };
  const out = [];
  for (const t of ast.tests ?? []) {
    const isLifecycle = lifecycles.has(t.name);
    for (const c of t.cases ?? []) {
      const scenario = Array.isArray(c.events);
      const expected = c.expectValid === true ? { mode: 'valid', comparison: null, text: null }
        : c.expectValid === false ? { mode: 'invalid', comparison: null, text: null }
        : c.expect != null ? { mode: scenario ? 'state' : 'result', comparison: 'is', text: c.expect }
        : { mode: 'none', comparison: null, text: null };
      out.push({
        kind: scenario ? 'scenario' : 'case', block: t.name, name: c.name, line: c.line,
        subject: { kind: scenario || isLifecycle ? 'lifecycle' : 'decision', name: t.name },
        inputs: scenario ? c.events.map((ev) => ({ name: 'event', text: ev })) : Object.entries(c.given ?? {}).map(([name, text]) => ({ name, text })),
        expected, raw: blockText(c.line),
      });
    }
  }
  return { examples: out, problems: 0 };
}

/**
 * Every example in `source`: { schema, kind: 'program' | 'mission', examples, problems }. `kind` is decided the way
 * the compiler decides it (a file's first line), unless given ({ kind: 'program' } for a file in a Core project).
 * `problems` counts errors elsewhere in a program; the examples are read anyway.
 */
export function examplesOf(source, { file = 'main.thunder', kind = null } = {}) {
  const k = kind ?? fileKind(String(source)).kind;
  const r = k === 'program' ? coreExamples(String(source), file) : missionExamples(String(source));
  return { schema: EXAMPLES_SCHEMA, kind: k, ...r };
}
