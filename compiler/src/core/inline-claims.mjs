// Claims written inside the rule: what a function needs of its inputs, and what it promises about its answer.
//
//   To refund with amount as money and days as whole number:
//     Needs amount is at least $0                                       what callers must make true
//     Promise "nothing is approved above $100":                         what the function makes true
//       when the answer is "approve", amount is at most $100
//     Promise "the answer is approve or review": the answer is in ["approve", "review"]
//     Give "approve" when amount is at most $100 and days is at most 30
//     Give "review"
//
// They change nothing the program does (like Rattle's requires and ensures): running it, and the code Thunder writes from
// it, are the same with them and without them. They are read here into the same shape as a claims file
// (thunder-claims-v1), so `thunder prove`, `thunder review`, and the Rattle writer check them exactly as they check one:
//   Needs    -> "given"                          (Rattle: requires)
//   Promise  -> a claim { id, says, when, then } (Rattle: a named ensures)
// A Promise is numbered in order: the first one of `refund` is REFUND-1. A review matches them by their quoted name.
//
// Before 2.8 a line that starts with Needs or Promise was refused in a program (TC401), so this gives meaning only to
// text that had none. A line is read this way only when no function of the program starts with that word and it is not
// a library's name: `promise with 3`, where the program has "To promise with x:", is still a call. Browser-safe.

import { diag } from './diagnostics.mjs';

export const CLAIM_WORDS = new Set(['needs', 'promise']);
export const CLAIMS_SCHEMA = 'thunder-claims-v1';
const isWord = (t, w) => t && t.t === 'word' && (w === undefined || t.lower === w);
const isSym = (t, s) => t && t.t === 'sym' && t.text === s;

/** Is this line a Needs or Promise line? (Never one a program could already mean something by.) */
export function isClaimLine(n, names) {
  const t = n.tokens?.[0];
  if (!isWord(t) || !CLAIM_WORDS.has(t.lower)) return false;
  if (names?.verbs?.has(t.lower)) return false; // a function of yours starts with this word: a call
  const kind = names?.known?.get(t.lower);
  if (kind === 'module' || kind === 'func') return false;
  const next = n.tokens[1];
  return !(isSym(next, '.') || isSym(next, '(') || isSym(next, '['));
}

/** A line's code without its comment (a # outside text). */
export function withoutComment(text) {
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && q) { i++; continue; }
    if (c === '"') q = !q;
    else if (c === '#' && !q && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).replace(/\s+$/, '');
  }
  return text.replace(/\s+$/, '');
}

/** Where the first comma outside text and brackets is, or -1. */
export function topComma(text) {
  let q = false, depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue; }
    if (c === '"') q = true;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) return i;
  }
  return -1;
}

/** "when A, B" -> { when: A, then: B }; "B" -> { when: null, then: B }; or { problem }. */
export function splitWhen(cond) {
  const text = cond.trim();
  if (!/^when\b/i.test(text)) return { when: null, then: text };
  const rest = text.replace(/^when\s*/i, ''), at = topComma(rest);
  if (at < 0) return { problem: 'After "when", say the case, a comma, and what must be true then: when the answer is "approve", amount is at most $100' };
  const when = rest.slice(0, at).trim(), then = rest.slice(at + 1).trim();
  if (!when || !then) return { problem: 'Say both parts: when <the case>, <what must be true then>.' };
  return { when, then };
}

const fail = (line, message, hint) => diag('TC121', line, message, hint);

/**
 * Read the Needs and Promise lines at the top of a function (they come before its first step). Gives
 * { claims: { needs: [{ text, line }], promises: [{ says, when, then, line }] } | null, rest: the nodes after them }.
 * A line that does not fit gets a TC121 diagnostic and is left out.
 */
export function readClaimLines(nodes, names, diagnostics, { nested = false } = {}) {
  const needs = [], promises = [];
  let k = 0;
  for (; k < nodes.length && isClaimLine(nodes[k], names); k++) {
    const n = nodes[k], word = n.tokens[0].lower, raw = withoutComment(n.raw);
    if (nested) { diagnostics.push(fail(n.line, `"${n.tokens[0].text}" lines go in a function written at the left edge, not in one inside another.`, 'Move the function to the left edge, or say this in the function that uses it.')); continue; }
    if (word === 'needs') {
      if (n.children.length) { diagnostics.push(fail(n.line, 'A "Needs" line is one condition on one line: Needs amount is at least $0', 'Write one Needs line for each thing the function needs.')); continue; }
      const text = raw.replace(/^\S+\s*/, '').trim();
      if (!text) { diagnostics.push(fail(n.line, 'Say what the function needs after "Needs": Needs amount is at least $0')); continue; }
      needs.push({ text, line: n.line });
      continue;
    }
    const m = /^\S+\s+"((?:[^"\\]|\\.)*)"\s*:\s*(.*)$/s.exec(raw);
    if (!m) { diagnostics.push(fail(n.line, 'A promise has a name in quotes, a colon, and what is promised: Promise "nothing is approved above $100": when the answer is "approve", amount is at most $100')); continue; }
    const says = m[1].replace(/\\(.)/g, '$1').trim();
    if (!says) { diagnostics.push(fail(n.line, 'Give the promise a name people can read, in the quotes: Promise "only eligible requests are approved": …')); continue; }
    if (/[{}]/.test(says)) { diagnostics.push(fail(n.line, 'A promise\'s name is plain words: it has no {holes}.')); continue; }
    let cond = m[2].trim();
    if (cond && n.children.length) { diagnostics.push(fail(n.line, 'Write what is promised after the colon or on the lines under it, not both.')); continue; }
    if (!cond) {
      const deeper = n.children.find((c) => c.children.length);
      if (deeper) { diagnostics.push(fail(deeper.line, 'What is promised is a condition, not a block of steps.')); continue; }
      cond = n.children.map((c) => withoutComment(c.raw).trim()).join(' ');
    }
    if (!cond) { diagnostics.push(fail(n.line, 'Say what is promised after the colon: Promise "…": the answer is at least 0')); continue; }
    const parts = splitWhen(cond);
    if (parts.problem) { diagnostics.push(fail(n.line, parts.problem)); continue; }
    if (promises.some((p) => p.says.toLowerCase() === says.toLowerCase())) { diagnostics.push(fail(n.line, `Two promises of this function are called "${says}". Give each its own name: reports and reviews tell them apart by it.`)); continue; }
    promises.push({ says, when: parts.when, then: parts.then, line: n.line });
  }
  return { claims: needs.length || promises.length ? { needs, promises } : null, rest: nodes.slice(k) };
}

/** A Needs or Promise line that is not at the top of a function. */
export function misplacedClaim(n) {
  return fail(n.line, `"${n.tokens[0].text}" goes at the top of a function ("To …"), after its Receive lines and before its first step.`, 'It says what the function needs of its inputs (Needs) or promises about its answer (Promise). Move it up into the function it is about.');
}

/** The id of a function's nth promise (from 1): REFUND-1, PAY-RENT-2. */
export const promiseId = (f, n) => `${String(f.text ?? f.name).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}-${n}`;

/** The functions of a parsed program that have Needs or Promise lines (functions at the left edge only). */
export const claimedFunctions = (program) => (program?.body ?? []).filter((b) => b.k === 'func' && b.claims && !b.endpoint);

/**
 * Each function's Needs and Promises as a claims set, the shape readClaims gives for a claims file, with where each
 * line is: [{ schema, rule: { file, name, version: null }, inputs: {}, given, claims, inline: { file, line, given: [lines] } }].
 * `file` is the rule's file as the claims would name it.
 */
export function inlineClaimSets(program, file) {
  return claimedFunctions(program).map((f) => ({
    schema: CLAIMS_SCHEMA,
    rule: { file, name: f.text ?? f.name, version: null },
    inputs: {},
    given: f.claims.needs.map((x) => x.text),
    claims: f.claims.promises.map((p, i) => ({ id: promiseId(f, i + 1), says: p.says, when: p.when, then: p.then, enforce: 'report', line: p.line })),
    inline: { file, line: f.line, given: f.claims.needs.map((x) => x.line) },
  }));
}

/** Could this text have Needs or Promise lines? (Cheap: for deciding whether to read a file at all.) */
export const mayHaveClaims = (source) => /^[ \t]*(?:Needs|Promise|needs|promise)\b/m.test(String(source ?? ''));

// ── Reading the conditions ───────────────────────────────────────────────────────────────────────────────────────

/** A kind as a Receive line writes it, or null when there is no simple way to (then the input is read with no kind). */
export function kindWords(t) {
  switch (t?.k) {
    case 'whole': return 'whole number';
    case 'number': return 'number';
    case 'money': return 'money';
    case 'text': return 'text';
    case 'bool': return 'yes/no';
    case 'date': return 'date';
    case 'record': return t.text ?? t.name;
    case 'optional': { const o = kindWords(t.of); return o ? `optional ${o}` : null; }
    case 'list': { const o = kindWords(t.of); return o ? `list of ${o}` : null; }
    default: return null;
  }
}

/** The small program that reads one condition: a function that receives the inputs (and the answer) and gives it. */
export function conditionSource(f, text, { answer = false, name = 'claim check' } = {}) {
  const head = [...f.params.map((p) => { const k = kindWords(p.type); return k ? `${p.text} as ${k}` : p.text; }), ...(answer ? [kindWords(f.ret) ? `answer as ${kindWords(f.ret)}` : 'answer'] : [])];
  return `To ${name}:\n${head.length ? `  Receive ${head.join(', ')}\n` : ''}  Give ${text}\n`;
}

/** Is `answer` named in this condition (outside text)? */
export const namesAnswer = (text) => /(^|[^\w'])answer\b/i.test(String(text).replace(/"(?:[^"\\]|\\.)*"/g, '""'));

/** The first name of the program a condition uses (a function, a kept value), or null. */
export function usesProgram(e) {
  let hit = null; const seen = new Set();
  const go = (x) => {
    if (hit || !x || typeof x !== 'object' || seen.has(x)) return; seen.add(x);
    if (Array.isArray(x)) { x.forEach(go); return; }
    // (Its own names: the inputs, a data type's field, each item of a list ("it"), and the name in "x for each x in …".)
    if (x.k === 'name' && x.ref && !['param', 'subject', 'elem', 'var'].includes(x.ref.kind)) { hit = x.text ?? x.name; return; }
    if (x.k === 'call') { hit = x.text ?? x.name; return; }
    for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record'].includes(k)) go(v);
  };
  go(e);
  return hit;
}

/**
 * Read one condition with Thunder's own checker, as a function of the inputs (and the answer) that sees the program's
 * data types and nothing else of it. Gives { ok: true, result, func } or { ok: false, why }.
 * `compile` is compileCore (passed in, so this module does not load the compiler twice).
 */
export function readCondition(compile, owner, f, text, { answer = false } = {}) {
  const r = compile(conditionSource(f, text, { answer }), { file: 'claim.thunder', imported: [owner], claims: false });
  const err = r.diagnostics.find((d) => d.severity !== 'warning');
  const g = r.program?.body.filter((b) => b.k === 'func' && b.name === 'claim check') ?? [];
  if (!r.ok || g.length !== 1 || g[0].body.length !== 1 || g[0].body[0].k !== 'give') return { ok: false, why: err ? err.message.replace(/\.+$/, '') : 'it is not one condition' };
  const used = usesProgram(g[0].body[0].e);
  if (used) return { ok: false, why: `it uses "${used}" from the program. A claim says its own values, so that changing the program cannot change the claim` };
  const kind = g[0].body[0].e.type?.k;
  if (kind && kind !== 'bool' && kind !== 'unknown') return { ok: false, why: 'it is not a yes or no condition' };
  return { ok: true, result: r, func: g[0] };
}

/**
 * Check every Needs and Promise of a compiled program: each condition must read, and say only the function's own inputs
 * (and, in a Promise, the answer). Gives TC121 diagnostics, one for each that does not.
 */
export function checkInlineClaims(program, info, compile) {
  const out = [], owner = { program, info };
  for (const f of claimedFunctions(program)) {
    if (f.claims.promises.length && f.params.some((p) => p.name === 'answer')) { out.push(fail(f.line, `"${f.text}" has an input called "answer", and a Promise uses "the answer" for what the function gives.`, 'Give the input another name.')); continue; }
    for (const n of f.claims.needs) {
      if (namesAnswer(n.text)) { out.push(fail(n.line, 'A "Needs" line is about the inputs, before the function runs, so it can\'t name the answer.', 'Say what the function promises about its answer in a Promise line: Promise "…": the answer is at least 0')); continue; }
      const c = readCondition(compile, owner, f, n.text);
      if (!c.ok) out.push(fail(n.line, `Thunder could not read what "${f.text}" needs, "${n.text}": ${c.why}.`));
    }
    for (const p of f.claims.promises) for (const [part, text] of [['when', p.when], ['then', p.then]]) {
      if (text == null) continue;
      const c = readCondition(compile, owner, f, text, { answer: true });
      if (!c.ok) { out.push(fail(p.line, `Thunder could not read the promise "${p.says}"${part === 'when' && p.when ? ', in its "when" part' : ''}, "${text}": ${c.why}.`)); break; }
    }
  }
  return out;
}
