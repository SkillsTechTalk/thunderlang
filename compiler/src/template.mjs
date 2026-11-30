// templateOf(source, type): the Design Recipe's template step (roadmap D.4). A data definition decides the shape of
// every function that takes it, so Thunder writes that shape for you: one case per alternative, each field taken
// out by name, a call to the function itself for each part that is the same data type again (the natural
// recursion), and a hole where the answer goes. You fill in the holes; Thunder never fills them in.
//
//   A Tree is one of:                          To handle tree:
//     Leaf                                       Receive tree as Tree
//     Branch with left as Tree and      ->       Depending on tree:
//       value as number and right as Tree          Leaf:
//                                                    Give ?
//                                                  Branch:
//                                                    Set left to tree's left
//                                                    Set value to tree's value
//                                                    Set right to tree's right
//                                                    Set left result to handle tree with left
//                                                    Set right result to handle tree with right
//                                                    Give ?
//
// Four forms, after How to Design Programs (Felleisen, Findler, Flatt, Krishnamurthi):
//   atomic        number, whole number, text, money, yes/no, date: the input and a hole
//   compound      "A Customer has:": one Set line per field
//   alternatives  "A Payment is one of:": Depending on, one case per alternative, its fields under it
//   recursive     a field of the same data type (or a list of it): a call to the function itself for it
//
// Deterministic: the same definition and options always give the same text, character for character. The template
// is checked before it is returned: added to the file, it must be a draft whose only problems are its holes.
// Shape: thunder-template-v1.

import { parseCore, compileCore } from './core/index.mjs';
import { typeWords } from './core/check.mjs';
import { fileKind } from './core/kind.mjs';

export const TEMPLATE_SCHEMA = 'thunder-template-v1';

/** The kinds of value that are not made of parts, and the input name each template uses for one. */
const ATOMIC = { __proto__: null,
  number: { input: 'number', type: { k: 'number' }, text: 'number' },
  'whole number': { input: 'count', type: { k: 'whole' }, text: 'whole number' },
  text: { input: 'text', type: { k: 'text' }, text: 'text' },
  money: { input: 'amount', type: { k: 'money' }, text: 'money' },
  'yes/no': { input: 'answer', type: { k: 'bool' }, text: 'yes/no' },
  date: { input: 'date', type: { k: 'date' }, text: 'date' },
};

const key = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/^(?:a|an|the)\s+/, '');
/** A kind in words, with each data type named as it is written ("list of Tree", not "list of tree"). */
function kindText(t, textOf) {
  const name = (x) => (x?.k === 'record' ? { ...x, text: textOf.get(x.name) ?? x.text } : x?.of ? { ...x, of: name(x.of) } : x);
  return typeWords(name(t)).replace(/^an? /, '');
}

/** How a field leads back to the same data type: 'self', 'list of self', or null. */
function recursion(type, self) {
  const t = type?.k === 'optional' ? type.of : type;
  if (t?.k === 'record' && t.name === self) return 'self';
  if (t?.k === 'list' && t.of?.k === 'record' && t.of.name === self) return 'list of self';
  return null;
}

/** Other data types a field uses (not the same one): their own templates may help. */
function related(type, self, out) {
  const t = type?.k === 'optional' ? type.of : type;
  if (t?.k === 'record' && t.name !== self) out.add(t.text ?? t.name);
  if ((t?.k === 'list' || t?.k === 'optional') && t.of) related(t.of, self, out);
}

/** One item of a list field, by name: "children" -> "child", "branches" -> "branch", else "<name> item". */
function singular(list, taken) {
  const last = list.split(' ').pop();
  const one = last === 'children' ? 'child' : /(?:ches|shes|xes|sses)$/.test(last) ? last.slice(0, -2) : /[^s]s$/.test(last) ? last.slice(0, -1) : null;
  const name = one ? list.replace(/\S+$/, one) : `${list} item`;
  return taken.includes(name) ? `${list} item` : name;
}

/** The lines of one case: a Set line per field, a call to the function itself per recursive part, the answer hole. */
function caseLines(fields, { input, fn, hole, prefix, indent }) {
  const lines = [];
  const recursive = [];
  const out = fields.map((f) => {
    const local = prefix ? `${input} ${f.name}` : f.name;
    lines.push(`${indent}Set ${local} to ${input}'s ${f.name}`);
    const r = recursion(f.type, fn.self);
    if (r) recursive.push({ local, r, optional: f.type?.k === 'optional' });
    return { name: f.name, kind: kindText(f.type, fn.textOf), local, recursion: r };
  });
  for (const { local, r, optional } of recursive) {
    // A part that can be nothing ends the recursion there: the call is made only when there is something.
    if (optional) lines.push(`${indent}When ${local} is not nothing:`);
    const pad = optional ? `${indent}  ` : indent;
    if (r === 'self') lines.push(`${pad}Set ${local} result to ${fn.name} with ${local}`);
    else {
      const item = singular(local, out.map((x) => x.local));
      lines.push(`${pad}For each ${item} in ${local}:`, `${pad}  Set ${item} result to ${fn.name} with ${item}`);
    }
  }
  lines.push(`${indent}Give ${hole}`);
  return { lines, fields: out };
}

function build(def, opts, prefix) {
  const { fnName, hole, textOf } = opts;
  const fn = { name: fnName, self: def.name, textOf };
  const head = [`To ${fnName}:`, `  Receive ${def.input} as ${def.text}`];
  const cases = [];
  if (def.form === 'atomic') {
    cases.push({ alternative: null, fields: [] });
    return { text: [...head, `  Give ${hole}`].join('\n') + '\n', cases };
  }
  if (def.form === 'compound') {
    const c = caseLines(def.fields, { input: def.input, fn, hole, prefix, indent: '  ' });
    cases.push({ alternative: null, fields: c.fields });
    return { text: [...head, ...c.lines].join('\n') + '\n', cases };
  }
  const body = [`  Depending on ${def.input}:`];
  for (const a of def.alts) {
    const c = caseLines(a.fields, { input: def.input, fn, hole, prefix, indent: '      ' });
    body.push(`    ${a.text}:`, ...c.lines);
    cases.push({ alternative: a.text, fields: c.fields });
  }
  return { text: [...head, ...body].join('\n') + '\n', cases };
}

/** Add the template to the file and check it: a draft whose only problems are holes, at lines inside the template. */
function check(source, text, file) {
  const base = source.trim() ? `${source.replace(/\s+$/, '')}\n\n` : '';
  const offset = base ? base.split('\n').length - 1 : 0;
  const r = compileCore(base + text, { file });
  const mine = (r.diagnostics ?? []).filter((d) => d.line > offset && d.severity !== 'warning');
  const holes = mine.filter((d) => d.code === 'TC120').length;
  const problems = mine.filter((d) => d.code !== 'TC120').map((d) => ({ line: d.line - offset, code: d.code, message: d.message }));
  return { draft: problems.length === 0, holes, problems };
}

/**
 * The template for a function that takes `type`, a data type defined in `source` ("Payment", "a Tree") or an atomic
 * kind ("money"). Options: `name` (the function's name; default "handle <type>"), `gives` (the answer's kind, so each
 * hole is ?<gives>), `file`. Returns { schema, ok, type, function, cases, related, text, check } or, when the type is
 * not found, { schema, ok: false, problem, known }.
 */
export function templateOf(source, type, { name = null, gives = null, file = 'main.thunder' } = {}) {
  const src = String(source ?? '');
  const want = key(type);
  const fail = (problem, known = []) => ({ schema: TEMPLATE_SCHEMA, ok: false, problem, known });
  if (!want) return fail('Say which data type to write a template for, for example: Payment.');
  if (src.trim() && fileKind(src).kind === 'mission') return fail('Templates are for Thunder Core programs; this file is a mission.');

  const records = (parseCore(src, { file }).body ?? []).filter((s) => s.k === 'record');
  const known = [...records.map((r) => r.text), ...Object.values(ATOMIC).map((a) => a.text)];
  let def;
  if (ATOMIC[want]) {
    const a = ATOMIC[want];
    def = { form: 'atomic', name: want, text: a.text, input: a.input, recursive: false };
  } else {
    const rec = records.find((r) => r.name === want) ?? records.find((r) => r.name === want.replace(/s$/, ''));
    if (!rec) {
      const names = records.map((r) => r.text);
      return fail(names.length
        ? `There is no data type "${type}" in this file. Its data types are ${names.join(', ')}; the atomic kinds are ${Object.keys(ATOMIC).join(', ')}.`
        : `There is no data type "${type}" in this file. Define one first ("A ${type} has:" or "A ${type} is one of:"), or use an atomic kind: ${Object.keys(ATOMIC).join(', ')}.`, known);
    }
    const fields = (rec.fields ?? []).filter((f) => !f.hidden);
    def = rec.alts
      ? { form: 'alternatives', name: rec.name, text: rec.text, input: rec.name, alts: rec.alts }
      : { form: 'compound', name: rec.name, text: rec.text, input: rec.name, fields };
    def.recursive = (rec.alts ? rec.alts.flatMap((a) => a.fields) : fields).some((f) => recursion(f.type, rec.name));
  }

  const fnName = key(name) || `handle ${def.input}`;
  const givesKey = gives == null ? null : String(gives).trim();
  const textOf = new Map(records.map((r) => [r.name, r.text]));
  const opts = { fnName, hole: givesKey ? `?${givesKey}` : '?', textOf };
  // Each field becomes a value named like the field. When a name is already taken (the input, the function, or a
  // name in the file), every field is named after the input instead: "tree left".
  const allFields = def.form === 'alternatives' ? def.alts.flatMap((a) => a.fields) : def.fields ?? [];
  let prefix = allFields.some((f) => f.name === def.input || f.name === fnName);
  let out = build(def, opts, prefix);
  let checked = check(src, out.text, file);
  if (!checked.draft && !prefix && allFields.length) {
    const again = build(def, opts, true);
    const c = check(src, again.text, file);
    if (c.draft) { prefix = true; out = again; checked = c; }
  }

  const rel = new Set();
  for (const f of allFields) related(f.type, def.name, rel);
  return {
    schema: TEMPLATE_SCHEMA, ok: true,
    type: { name: def.name, text: def.text, form: def.form, recursive: def.recursive },
    function: { name: fnName, input: def.input, gives: givesKey },
    cases: out.cases, related: [...rel].map((n) => textOf.get(n) ?? n).sort(), text: out.text, check: checked,
  };
}
