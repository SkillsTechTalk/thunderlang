// thunder read <file>: the whole file in plain words, for a person who does not read code.
// First what the file lets people do (one line each), then every action as a small yes/no diagram. Everything comes
// from thunderModel and readLevel, the same model OpenThunder draws, so the terminal never says something the
// picture doesn't. No AI: the same code always reads the same way. A step Thunder could not put into words is shown
// as the code it is, marked "?", never guessed at.
import { contractText, RATTLE_NOTE } from './rattle.mjs';
import { readLevel } from './model.mjs';
import { flowLines, outcomeLines } from './read-level.mjs';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const arg = (s) => (/^[\w@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

const nameWords = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();

/**
 * Fixed values the file names in capitals (`static final double MAX_DAILY_DOSE_MG = 4000.0;`, `const LIMIT = 3`,
 * `#define MAX 10`, `MAX_TRIES = 5`): a person needs the number, not the name. Only names set once in the file to a
 * plain number or quoted text; anything worked out is left alone.
 */
export function fixedValues(source) {
  const seen = new Map();
  const re = /(?:^|[\s;(,{])(?:#define\s+([A-Z][A-Z0-9_]{2,})\s+(-?\d[\d_]*(?:\.\d+)?)[a-zA-Z]{0,2}\s*$|([A-Z][A-Z0-9_]{2,})\s*(?::\s*[\w.<>[\]| ]+)?\s*:?=\s*(-?\d[\d_]*(?:\.\d+)?|"[^"\n]{0,60}"|'[^'\n]{0,60}')[a-zA-Z]{0,2}\s*[;,]?\s*(?:\/\/.*|#.*)?$)/gm;
  for (const m of String(source).matchAll(re)) {
    const name = m[1] ?? m[3], raw = m[2] ?? m[4];
    seen.set(name, seen.has(name) ? null : raw.replace(/_/g, '').replace(/^(-?\d+)\.0+$/, '$1').replace(/^'(.*)'$/, '"$1"'));
  }
  return new Map([...seen].filter(([, v]) => v != null));
}

/** A diagram line with each fixed value shown beside its name, and + - * / in a question said as words. */
function plainLine(line, values) {
  if (/^\s*\? /.test(line)) return line; // code stays exactly as written
  const parts = line.split(/("[^"]*")/);
  return parts.map((p, i) => {
    if (i % 2) return p;
    let t = p;
    for (const [name, v] of values) t = t.replace(new RegExp(`\\b${name}\\b`, 'g'), `${nameWords(name)} (${v})`);
    if (/^\s*(?:◆|If |Otherwise, if )| {3,}when /.test(line)) t = t.replace(/ \* /g, ' times ').replace(/ \+ /g, ' plus ').replace(/ - /g, ' minus ').replace(/ \/ /g, ' divided by ');
    return t;
  }).join('');
}

/** What a person calls it: the route as written, else the function's name in words. */
const title = (m) => m.route ?? m.label;

/** The members worth showing a person: actions, rules and steps (not class set-up, callbacks or code Thunder skipped). */
export function readableMembers(model) {
  // (A function with one step Thunder could not read is still a function: it is drawn, that step shown as code.)
  const drawable = (m) => { try { return (readLevel(model, 'flow', m.id)?.flow?.nodes ?? []).some((n) => n.kind !== 'start' && !(n.kind === 'end' && n.text === 'Done')); } catch { return false; } };
  return model.members.filter((m) => !m.callback && (['action', 'rule', 'steps', 'setup'].includes(m.kind) || (m.kind === 'not-read' && /#\d+$/.test(m.id ?? '') && drawable(m))));
}

/**
 * The file as plain-words text. `file` is the path the person typed (used in the "Next" commands).
 * Returns { text, counts } where counts says how much of the file was put into words.
 */
export function renderFileReading(model, { file, name, readAs = null, source = '', stepByStep = false }) {
  const members = readableMembers(model);
  const routes = members.filter((m) => m.route);
  const others = members.filter((m) => !m.route);
  // (Short on purpose: the reading must never be longer than the code it explains.)
  const L = [`${name} · What it does (read from the code by Thunder, no AI)`, ...(readAs ? [`Read as ${readAs}.`] : []), ''];
  if (!members.length) {
    L.push('Thunder found nothing in this file that runs: no functions, rules or requests.');
    return { text: L.join('\n'), counts: { members: 0, steps: 0, inWords: 0 } };
  }
  const width = Math.min(48, Math.max(...members.map((m) => title(m).length)));
  const line = (m) => `  ${title(m).padEnd(width)}  ${m.doc ?? ''}`.trimEnd();
  if (routes.length) { L.push(`It answers ${plural(routes.length, 'request')} from the web:`); for (const m of routes) L.push(line(m)); }
  // (Names alone repeat the headings below: listed only when one has its author's comment.)
  if (others.length && (routes.length || others.some((m) => m.doc))) {
    if (routes.length) L.push('');
    L.push(routes.length ? `It also has ${plural(others.length, 'helper')}:` : `It can do ${plural(others.length, 'thing')}:`);
    for (const m of others) L.push(line(m));
  }
  const values = fixedValues(source);
  if (values.size) { L.push('', 'Fixed values it uses:'); for (const [n, v] of values) L.push(`  ${nameWords(n)} = ${v}`); }
  const unread = model.members.filter((m) => m.kind === 'not-read' && !members.includes(m));
  if (unread.length) L.push('', `Not read yet: ${unread.map((m) => `${m.label} (line ${m.lines?.[0] ?? '?'})`).join(', ')}. See them with --list.`);
  // Each action as what it decides: every answer or error with what leads to it, in the order the code checks
  // (the first that applies is the one that happens), then what it does along the way. With --steps, or for one
  // action with --level flow, every step as a yes/no diagram.
  const legendAt = L.length;
  if (!stepByStep) L.push('', 'In the order the code checks: the first "If" that holds wins.');
  else L.push('', 'How to read the diagrams:  ▶ start   ◆ a question (yes / no)   • a step   ✗ stops with an error   ■ the answer   ? shown as code: Thunder could not put it into words');

  let steps = 0, inWords = 0;
  for (const m of [...routes, ...others]) {
    let r;
    try { r = readLevel(model, 'flow', m.id); } catch { r = null; }
    L.push('', `── ${title(m)}${m.doc ? ` · ${m.doc}` : ''}  (line ${m.lines?.[0] ?? '?'})`);
    for (const c of m.contract ?? []) L.push(`  ${contractText(c)}`);
    if (!r?.flow) { L.push('  Thunder cannot draw this one yet. See it as code:', `  thunder read ${arg(file)} --level original --focus ${arg(m.id)}`); continue; }
    if (stepByStep) {
      const drawn = flowLines(r.flow);
      // Counted from what is drawn, so the sentence at the end is about the lines the person sees.
      for (const l of drawn) { const mark = /^\s*([•◆✗■↻?])\s/.exec(l)?.[1]; if (mark) { steps++; if (mark !== '?') inWords++; } }
      L.push(...drawn.map((l) => plainLine(l, values)));
      continue;
    }
    const o = outcomeLines(r.flow);
    steps += o.steps; inWords += o.inWords;
    L.push(...(o.lines.length ? o.lines : ['  Nothing it answers or does that Thunder can name: see its steps with --steps.']).map((l) => plainLine(l, values)));
  }
  if (!stepByStep) {
    // (Said only when it is needed: two "If" lines in one action, where the order decides; "Otherwise" says it already.)
    const sections = L.slice(legendAt + 2).join('\n').split(/\n── /);
    const order = sections.some((t) => (t.match(/^  If /gm) || []).length >= 2);
    const code = L.slice(legendAt).some((l) => /^\s*(?:\? |If \? |.*: \? )/.test(l));
    const says = [order ? 'In the order the code checks: the first "If" that holds wins.' : '', code ? 'A line with ? is code Thunder could not put into words.' : ''].filter(Boolean).join(' ');
    if (says) L[legendAt + 1] = says; else L.splice(legendAt, 2);
  }
  L.push('', !steps ? '' : inWords === steps ? `All ${plural(steps, 'step')} put into words.` : `${inWords} of ${plural(steps, 'step')} put into words; the rest ${stepByStep ? '(marked ?) are shown as code' : 'are shown as code'}.`);
  if (members.some((m) => m.contract)) L.push(RATTLE_NOTE);
  L.push(stepByStep ? `One action: --level flow --focus "<name>" · data: --json` : `Every step as a diagram: --steps · data: --json`);
  return { text: L.join('\n').replace(/\n{3,}/g, '\n\n'), counts: { members: members.length, steps, inWords } };
}

/** A test file, by its path: tests check the code; they are not what it does. */
const isTestFile = (p) => /(?:^|\/)(?:__tests__|tests?|spec|__mocks__)\/|\.(?:test|spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$|_test\.(?:go|py|rb|exs?)$|Tests?\.(?:cs|java|kt|swift)$/i.test(p);

/**
 * thunder read <folder>: a table of contents in plain words. The requests it answers (each with its author's comment),
 * the answers it can give, and what each file can do. Tests are counted, not listed. `index` is readRepo's index.
 */
export function renderFolderReading(index, { dir, statusWords = {} }) {
  const code = index.files.filter((f) => !isTestFile(f.path));
  const tests = index.files.length - code.length;
  // (A function passed to another one, "x › callback at line 53", is part of that one, not something the file does.)
  const items = index.items.filter((it) => !isTestFile(it.file) && it.kind !== 'test' && !it.callback && !/ › /.test(String(it.label ?? it.name)));
  const routes = items.filter((it) => it.route);
  const L = [`${dir} · What it does`, `Read from ${plural(code.length, 'file')} by Thunder, the same way every time (no AI).${tests ? ` ${plural(tests, 'test file')} left out (they check the code).` : ''} Check anything important against the code.`, ''];
  if (!items.length) { L.push('Thunder found nothing here that runs: no functions, rules or requests.'); return L.join('\n'); }
  if (routes.length) {
    // Counted from each request's own steps, whichever way the code sets the status (`reply.status(401); return …`,
    // `return reply.status(400).send(…)`, `res.sendStatus(404)`, `throw new HttpError(403, …)`).
    const count = new Map();
    for (const r of routes) {
      const seen = new Set();
      const walk = (xs) => { for (const st of xs || []) { for (const m of String(st.code ?? '').matchAll(/\b(?:status|sendStatus|code|HttpError|HTTPException|abort)\s*\(\s*(?:status_code\s*=\s*)?([45]\d\d)\b/g)) seen.add(m[1]); walk(st.children); walk(st.otherwise); for (const h of st.handlers || []) walk(h.steps); walk(st.always?.steps); } };
      walk(r.steps);
      for (const c of seen) count.set(c, (count.get(c) ?? 0) + 1);
    }
    const answers = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([c, n]) => `${c}${statusWords[c] ? ` ${statusWords[c]}` : ''} (${n})`);
    L.push(`It answers ${plural(routes.length, 'request')} from the web.${answers.length ? ` Errors it can answer with (and how many requests can): ${answers.join(', ')}.` : ''}`);
  }
  const byFile = new Map();
  for (const it of items) { if (!byFile.has(it.file)) byFile.set(it.file, []); byFile.get(it.file).push(it); }
  for (const [file, its] of byFile) {
    const rs = its.filter((it) => it.route);
    const others = its.filter((it) => !it.route);
    const parts = [rs.length ? plural(rs.length, 'request') : '', others.length ? plural(others.length, rs.length ? 'helper' : 'thing') : ''].filter(Boolean);
    L.push('', `${file}  (${parts.join(', ')})`);
    if (rs.length) {
      const w = Math.min(48, Math.max(...rs.map((r) => `${r.route.method} ${r.route.path}`.length)));
      for (const r of rs) L.push(`  ${`${r.route.method} ${r.route.path}`.padEnd(w)}  ${r.doc ?? ''}`.trimEnd());
    }
    if (others.length) {
      const names = others.map((o) => o.label ?? o.name);
      L.push(`  ${rs.length ? 'Also: ' : ''}${names.slice(0, 8).join(', ')}${names.length > 8 ? `, and ${names.length - 8} more` : ''}`);
    }
  }
  const first = [...byFile.keys()].find((f) => byFile.get(f).some((it) => it.route)) ?? [...byFile.keys()][0];
  L.push('', `Read one file in plain words, with a yes/no diagram for each action: thunder read ${arg(`${String(dir).replace(/\/+$/, '')}/${first}`)}`);
  L.push('Everything as a searchable list: --list (or --search, --answer, --kind)   ·   data for OpenThunder and other tools: --json');
  return L.join('\n');
}
