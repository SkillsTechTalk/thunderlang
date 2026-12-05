// thunder read --level: the five reading levels in the terminal (big-picture, flow, details, text, original).
// Every level comes from readLevel() in model.mjs, the same compiler model OpenThunder's "Read in Thunder" shows, so
// the terminal never says something the picture doesn't. This file only lays it out as text. A step Thunder could
// not explain is marked, never smoothed over.
import { LEVELS } from './visual.mjs';
import { readLevel } from './model.mjs';
import { HTTP_STATUS } from './steps.mjs';

/** A path or name as one shell word: quoted only when it holds something a shell would read. */
const arg = (s) => (/^[\w@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);
const focusArg = (s) => (/["$`\\!]/.test(String(s)) ? arg(s) : `"${s}"`);
const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const at = (file, lines) => (file ? `${file}${lines?.[0] ? `:${lines[0]}` : ''}` : '');
const lineNote = (n) => (n?.line ? `  (line ${n.line})` : '');
const list = (xs) => xs.filter(Boolean).join(', ');

/** Find an action, rule, or Thing by its label (forgiving: case, spaces, and _ do not matter) or by its id. */
/** The level closest to a mistyped one, or null. */
export function nearestLevel(word) {
  const d = (a, b) => { const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; };
  const best = LEVELS.map((l) => [l.id, d(String(word).toLowerCase(), l.id)]).sort((x, y) => x[1] - y[1])[0];
  return best && best[1] <= 2 ? best[0] : null;
}

export function findFocus(model, name) {
  if (!name) return { id: null };
  const want = squash(name);
  // A screen and the function or class behind it share a name: the screen is what a person means.
  const screens = model.screens ?? [];
  const pool = [...screens, ...model.members.filter((m) => m.kind !== 'setup' && !m.screen), ...model.things.filter((t) => !t.screen)];
  const exact = pool.filter((x) => x.id === name || squash(x.label) === want || squash(x.name) === want);
  if (exact.length === 1) return { id: exact[0].id };
  if (exact.length > 1) return { error: `"${name}" names ${exact.length} things: ${exact.map((x) => `${x.label} (${at(x.file, x.lines)})`).join(', ')}. Use one of their ids with --focus: ${exact.map((x) => x.id).join(', ')}.` };
  const near = pool.filter((x) => squash(x.label).includes(want)).slice(0, 5);
  return { error: `Nothing here is called "${name}".${near.length ? ` Did you mean: ${near.map((x) => `"${x.label}"`).join(', ')}?` : ''}` };
}

/** The HTTP status a step only sets (`reply.status(401)`), or null. */
const statusOf = (n) => {
  const e = n.expr;
  if (e?.kind === 'call' && e.callee?.kind === 'member' && /^(status|code)$/.test(e.callee.property) && /^(reply|res|response|resp)$/.test(e.callee.object?.name ?? '') && e.args?.[0]?.kind === 'literal' && typeof e.args[0].value === 'number') return e.args[0].value;
  const m = String(n.text).match(/^(?:reply|res|response|resp)\.(?:status|code)\((\d{3})\);?$/);
  return m ? Number(m[1]) : null;
};
/** The words a returned object says to the person (`{ error: 'Unauthorized' }` -> Unauthorized), or null. */
const messageOf = (n) => {
  const v = n.expr?.kind === 'return' ? n.expr.value : null;
  if (v?.kind !== 'object') return null;
  const e = v.entries?.find((x) => /^(error|message|detail|reason)$/.test(x.key?.value ?? x.key?.name ?? '') && x.value?.kind === 'literal' && typeof x.value.value === 'string');
  return e ? e.value.value : null;
};
const statusWords = (code) => `${code}${HTTP_STATUS[code] ? ` ${HTTP_STATUS[code]}` : ''}`;
/** A status and what is sent with it, as one line: a stop for an error status, the answer otherwise. */
const answered = (code, end) => {
  const msg = messageOf(end);
  if (code >= 400) return `✗ Stops: ${statusWords(code)}${msg && msg !== HTTP_STATUS[code] ? `: "${msg}"` : ''}`;
  const what = String(end.text).replace(/^(Gives back|Returns|Sends back) /, '');
  return `■ Answers ${statusWords(code)}${what && what !== end.text ? ` with ${what}` : ''}`;
};

// "Works out caller from get caller" says the call twice. When the call's name starts with a doing word, the step
// says that word: "Gets caller", "Finds active invite by token, as invite". Words only from the step's own text.
const DOING = { __proto__: null, get: 'Gets', find: 'Finds', load: 'Loads', fetch: 'Fetches', list: 'Lists', read: 'Reads', create: 'Creates', count: 'Counts', build: 'Builds', make: 'Makes', look: 'Looks', search: 'Searches', verify: 'Checks', check: 'Checks', calculate: 'Works out', compute: 'Works out', parse: 'Reads' };
function plainStep(text) {
  const m = /^Works out (.+?) from ((\w+) (.+))$/.exec(text);
  if (!m || !DOING[m[3].toLowerCase()]) return text;
  const [, target, , verb, rest] = m;
  return rest === target ? `${DOING[verb.toLowerCase()]} ${rest}` : `${DOING[verb.toLowerCase()]} ${rest}, as ${target}`;
}
const plainName = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
/** A number of milliseconds as days, hours or minutes when it is a whole number of them. */
const spanWords = (ms) => {
  for (const [unit, size] of [['day', 86400000], ['hour', 3600000], ['minute', 60000]]) if (ms >= size && ms % size === 0) return `${ms / size} ${unit}${ms / size === 1 ? '' : 's'}`;
  return null;
};
/** The value of a product of plain numbers (`7 * 24 * 60 * 60 * 1000`), or null. */
const product = (e) => (e?.kind === 'literal' && typeof e.value === 'number' ? e.value : e?.kind === 'binary' && e.op === '*' ? ((a, b) => (a == null || b == null ? null : a * b))(product(e.left), product(e.right)) : null);
const isNow = (e) => e?.kind === 'call' && !e.args?.length && e.callee?.kind === 'member' && e.callee.object?.name === 'Date' && e.callee.property === 'now';
/**
 * A step said from its code tree where the reader's sentence names the code instead of the meaning:
 * `X.safeParse(request.body)` checks what was sent against X; `new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)` is
 * "7 days from now". Null when the step is not one of these exactly.
 */
function plainFromTree(n) {
  const e = n.expr;
  if (e?.kind !== 'assign' || e.target?.kind !== 'name') return null;
  const target = plainName(e.target.name);
  let v = e.value;
  if (v?.kind === 'unary' && v.op === 'await') v = v.value;
  // InviteBody.safeParse(request.body ?? {}): checks what was sent against the InviteBody rules.
  if (v?.kind === 'call' && v.callee?.kind === 'member' && /^(?:safeParse|parse|validate)$/.test(v.callee.property) && v.callee.object?.kind === 'name' && /^[A-Z]/.test(v.callee.object.name)) {
    const a = v.args?.[0]?.kind === 'binary' && v.args[0].op === '??' ? v.args[0].left : v.args?.[0];
    if (a?.kind === 'member' && /^(?:req|request|ctx\.request)$/.test(a.object?.name ?? '') && a.property === 'body') return `Checks what was sent against the ${plainName(v.callee.object.name)} rules, as ${target}`;
  }
  // new Date(Date.now() + N) (and .toISOString() on it): a time that far from now.
  const d = v?.kind === 'call' && v.callee?.kind === 'member' && /^(?:toISOString|toJSON|getTime|valueOf)$/.test(v.callee.property) ? v.callee.object : v;
  if (d?.kind === 'call' && d.new && d.callee?.name === 'Date' && d.args?.length === 1) {
    const sum = d.args[0];
    if (sum?.kind === 'binary' && sum.op === '+' && isNow(sum.left)) { const span = spanWords(product(sum.right)); if (span) return `Sets ${target} to ${span} from now`; }
  }
  return null;
}
/** "Takes id from create invite" says the call as a noun: "Creates invite, keeps id". */
const plainTakes = (text) => {
  const m = /^Takes (.+) from ((\w+) (.+))$/.exec(text);
  return m && DOING[m[3].toLowerCase()] && !/^the /.test(m[2]) ? `${DOING[m[3].toLowerCase()]} ${m[4]}, keeps ${m[1]}` : text;
};

/** What the code gives back, said for a person: null is nothing. */
const plainAnswer = (text) => String(text).replace(/^(Gives back|Returns) (?:null|None|nil|undefined)$/, '$1 nothing').replace(/, otherwise (?:null|None|nil|undefined)$/, ', otherwise nothing');

const MARK = { __proto__: null, start: '▶', decision: '◆', stop: '✗', end: '■', loop: '↻', step: '•' };

/** A flow as an indented tree: questions with their yes and no branches, repeats, error handlers, and "always". */
export function flowLines(flow) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const L = [];
  const drawn = new Set(); // ends said together with the status before them
  const checked = new Map(); // a name holding the result of checking what was sent -> the rules it was checked against
  // "the invite body's success is not set" right after that check: "what was sent does not pass the invite body rules".
  const passes = (said) => String(said).replace(/^the ([\w ]+)'s success is (not )?set$/, (all, name, not) => (checked.has(name) ? `what was sent does ${not ? 'not ' : ''}pass the ${checked.get(name)} rules` : all));
  const text = (n) => {
    const unexplained = n.explained === false || n.does === 'code';
    // A step Thunder could not put into words is shown as written, with its own mark (the legend says what it means).
    return unexplained ? `? ${n.text}` : `${MARK[n.kind] ?? '•'} ${n.kind === 'stop' ? String(n.text).replace(/^Stop: /, 'Stops: ') : (n.kind === 'step' && plainFromTree(n)) || plainAnswer(plainTakes(plainStep(n.text)))}`;
  };
  const start = flow.nodes.find((n) => n.kind === 'start');
  if (start) L.push(`  ${text(start)}`);
  const walk = (blocks, pad) => {
    for (let i = 0; i < (blocks || []).length; i++) {
      const b = blocks[i];
      const n = byId.get(b.id);
      if (!n) continue;
      // "Sets the response status to 401" then "Gives back error" is one thing to a reader: the request is answered
      // with that status and that message. Said as one line, with the message the code sends.
      const answer = statusOf(n) && byId.get(blocks[i + 1]?.id);
      if (answer && (answer.kind === 'end' || answer.kind === 'stop') && !blocks[i + 1].yes && !blocks[i + 1].no) {
        L.push(`${pad}${answered(statusOf(n), answer)}${lineNote(n)}`);
        drawn.add(answer.id);
        i++;
        continue;
      }
      // A question with only one side that does anything reads as "If …:" with that side under it.
      // (Without the condition in words for each side, the question is asked and "If so:" / "If not:" follows it.)
      const oneSide = n.kind === 'decision' && n.explained !== false && !b.cases && (b.yes || b.no) && (!b.yes?.length) !== (!b.no?.length);
      if (oneSide) {
        const side = b.yes?.length ? 'yes' : 'no';
        const q = String(n.text).replace(/\?$/, '');
        // (A question already written as a statement, "the user's email is not …", reads as "If the user's email is not …:".)
        const statement = side === 'yes' && !/^(?:is|are|was|were|does|do|did|has|have|had|can|could|should|will|would|may|must)\b/i.test(q);
        L.push(`${pad}◆ ${n.holds?.[side] ? `If ${passes(n.holds[side])}:` : statement ? `If ${q.charAt(0).toLowerCase()}${q.slice(1)}:` : `${q.charAt(0).toUpperCase()}${q.slice(1)}? If ${side === 'yes' ? 'so' : 'not'}:`}${lineNote(n)}`);
        walk(b[side], `${pad}    `);
        continue;
      }
      const t = text(n);
      const ck = /^• Checks what was sent against the ([\w ]+) rules, as ([\w ]+)$/.exec(t);
      if (ck) checked.set(ck[2], ck[1]);
      L.push(`${pad}${t}${lineNote(n)}`);
      const branch = (label, xs) => {
        if (!xs) return;
        if (!xs.length) { L.push(`${pad}    ${label} → carry on`); return; }
        L.push(`${pad}    ${label} →`);
        walk(xs, `${pad}        `);
      };
      for (const c of b.cases || []) branch(/^When it is /.test(c.label) ? c.label.replace(/^W/, 'w') : c.label, c.blocks);
      if (b.yes || b.no) { branch('yes', b.yes); branch('no', b.no); }
      if (b.each) walk(b.each, `${pad}    `);
      if (b.body) walk(b.body, `${pad}    `);
      for (const h of b.handlers || []) { const hn = byId.get(h.id); L.push(`${pad}    ${hn ? hn.text.replace(/\?$/, '') : 'if something goes wrong'} →${h.blocks?.length ? '' : ' the error is ignored'}`); walk(h.blocks, `${pad}        `); }
      if (b.always) { L.push(`${pad}    always, at the end →`); walk(b.always.blocks, `${pad}        `); }
    }
  };
  walk(flow.blocks, '  ');
  // The end, when the tree does not already show it.
  const shown = new Set(L.join('\n').match(/■ [^\n]*/g) ?? []);
  for (const n of flow.nodes.filter((x) => x.kind === 'end' && !drawn.has(x.id) && !(flow.blocks || []).some((b) => b.id === x.id))) if (!shown.has(`■ ${n.text}`) && !L.some((l) => l.includes(`■ ${n.text}`) || (!n.explained && l.includes(`? ${n.text}`)))) L.push(`  ${text(n)}`);
  return L;
}

const whenText = (when) => (when?.length ? ` when ${when.map((w) => w.says ?? (/^if /i.test(w.question) && /^yes$/i.test(w.answer) ? w.question.replace(/^if /i, '').replace(/\?$/, '') : `${w.question.replace(/\?$/, '')}: ${w.answer}`)).join(' and ')}` : '');

/** One level as terminal text. `sources` maps a file path to its text (for the original level). */
/** A screen's outline: what it shows, as nested lines (otherwise branches included). */
function outline(items, pad, L) {
  for (const it of items) {
    L.push(`${pad}${it.notRead ? '?' : '•'} ${it.says}${it.line ? `  (line ${it.line})` : ''}`);
    if (it.kids) outline(it.kids, `${pad}    `, L);
    if (it.otherwise) { L.push(`${pad}  ${it.otherwise.says}`); outline(it.otherwise.kids, `${pad}    `, L); }
  }
  return L;
}

function renderScreen(r, next) {
  const L = [`${r.name} · ${r.title}  (${r.framework === 'react' ? 'React' : 'Angular'} screen${r.selector ? ` <${r.selector}>` : ''}, ${r.file}:${r.lines[0]})`, r.question, ''];
  const inputs = (r.inputs ?? []).map((i) => `${i.label}${i.kind ? ` (${i.kind})` : ''}`).join(', ');
  const state = (r.state ?? []).map((x) => `${x.label}${x.start ? ` (${/^(from|worked out)/.test(x.start) ? x.start : `starts as ${x.start}`})` : ''}`).join(', ');
  if (r.level === 'big-picture') {
    L.push(`It receives:  ${inputs || 'nothing'}`, `It remembers: ${state || 'nothing'}`);
    if (r.outputs?.length) L.push(`It sends:     ${r.outputs.map((o) => o.label).join(', ')}`);
    if (r.services?.length) L.push(`It uses:      ${r.services.join(', ')}`);
    if (r.uses?.length) L.push(`It shows:     ${r.uses.map((u) => u.label).join(', ')}`);
    if (r.usedBy?.length) L.push(`Shown by:     ${r.usedBy.map((u) => u.label).join(', ')}`);
    L.push(`Events: ${r.events}${r.notRead ? `   Not read: ${r.notRead}` : ''}`, '', `Next: ${next('flow')}`);
    return L.join('\n');
  }
  if (r.level === 'flow') {
    for (const e of r.early ?? []) { L.push(`  When ${e.when}, it shows only:`); outline(e.shows.length ? e.shows : [{ says: 'nothing' }], '    ', L); }
    if (r.shows.length) { L.push('  It shows:'); outline(r.shows, '    ', L); } else L.push('  It shows nothing Thunder could read.');
    L.push('', `Next: ${next('details')}`);
    return L.join('\n');
  }
  if (r.level === 'details') {
    L.push(`It receives:  ${inputs || 'nothing'}`, `It remembers: ${state || 'nothing'}`);
    if (r.events.length) { L.push('When someone acts:'); for (const e of r.events) L.push(`  • ${e.when}: ${e.runs}${e.line ? `  (line ${e.line})` : ''}`); }
    if (r.effects.length) { L.push('By itself:'); for (const e of r.effects) L.push(`  • ${e.when}: ${e.runs}${e.line ? `  (line ${e.line})` : ''}`); }
    if (r.outputs.length) L.push(`It sends: ${r.outputs.map((o) => o.label).join(', ')}`);
    if (r.notRead.length) { L.push("Can't tell from the code:"); for (const n of r.notRead) L.push(`  ? ${n.line ? `line ${n.line}: ` : ''}\`${n.code}\`: ${n.why}`); }
    L.push('', r.source);
    return L.join('\n');
  }
  if (r.level === 'text') return [...L, r.text.trimEnd()].join('\n');
  return null;
}

/** `model` (optional): the model the level came from, so a next command names one thing when two share a name. */
export function renderLevel(r, { sources = {}, file = 'file', model = null } = {}) {
  // The name a person can type; the id when that name is not this one thing's alone.
  const nameFor = (x) => { const label = String(x.label).replace(/\?$/, ''); return model && x.id && findFocus(model, label).id !== x.id ? x.id : label; };
  if (r.scope === 'screen' && r.level !== 'original') return renderScreen(r, (lv) => `thunder read ${arg(file)} --level ${lv} --focus ${focusArg(nameFor({ id: r.id, label: r.title }))}`);
  const L = [`${r.name} · ${r.title}${r.file && r.scope !== 'app' ? `  (${at(r.file, r.lines)})` : ''}`, r.question, ''];
  const next = (lv, focus) => `thunder read ${arg(file)} --level ${lv}${focus ? ` --focus ${focusArg(nameFor(focus))}` : ''}`;

  if (r.needsFocus) {
    L.push(r.says, '');
    for (const c of r.choose.slice(0, 20)) L.push(`  ${next(r.level, c)}`);
    if (r.choose.length > 20) L.push(`  …and ${r.choose.length - 20} more`);
    return L.join('\n');
  }

  if (r.level === 'big-picture' && r.scope !== 'member') {
    if (r.purpose) L.push(r.purpose, '');
    for (const t of r.things) {
      L.push(`${t.label}${t.doc ? `: ${t.doc}` : ''}`);
      if (t.knows.length) L.push(`  Knows:   ${list(t.knows.map((k) => `${k.label}${k.start ? ` (${k.start})` : ''}`))}`);
      if (t.can.length) L.push(`  Can do:  ${list(t.can.map((c) => `${c.label}${c.symbol === 'rule' ? ' (rule)' : ''}`))}`);
    }
    for (const x of r.resources) L.push(`${x.label} (${x.resourceType})${x.address ? `: ${x.address}` : ''}`);
    const loose = [...r.actions.filter((a) => !r.things.some((t) => t.can.some((c) => c.id === a.id))), ...r.rules.filter((a) => !r.things.some((t) => t.can.some((c) => c.id === a.id))), ...r.loose];
    if (loose.length) L.push(`Actions and rules: ${list(loose.map((c) => `${c.label}${c.symbol === 'rule' ? ' (rule)' : ''}`))}`);
    if (r.data.length) { L.push('Data'); for (const d of r.data) L.push(`  ${d.label}: ${d.choices ? d.choices.join(' | ') : list(d.knows) || '(nothing it knows)'}`); }
    if (r.permissions?.length) L.push(`Permissions: ${r.permissions.length}`);
    if (r.screens?.length) { L.push('Screens'); for (const x of r.screens) L.push(`  ${x.label} (${x.role === 'page' ? 'page, ' : x.role === 'part' ? 'part, ' : ''}${x.framework === 'react' ? 'React' : 'Angular'}${x.selector ? ` <${x.selector}>` : ''})${x.uses.length ? `: shows ${x.uses.join(', ')}` : ''}`); }
    if (r.unknowns?.length) L.push(`Not read: ${r.unknowns.length} part${r.unknowns.length === 1 ? '' : 's'} Thunder could not explain (see --level details)`);
    const first = r.screens?.[0] ? { id: r.screens[0].id, label: r.screens[0].label } : r.things[0]?.can[0] ?? loose[0];
    if (first) L.push('', `Next: ${next('flow', first)}`);
    return L.join('\n').trimEnd();
  }

  if (r.level === 'big-picture') {
    if (r.doc) L.push(r.doc, '');
    if (r.owner) L.push(`Part of:      ${r.owner.label}`);
    if (r.route) L.push(`Reached at:   ${r.route.method ?? ''} ${r.route.path ?? ''}`.trimEnd());
    L.push(`You give it:  ${list((r.youGive || []).map((g) => g.label ?? g)) || 'nothing'}`);
    if (r.youGetBack) L.push(`You get back: ${typeof r.youGetBack === 'string' ? r.youGetBack : r.youGetBack.label ?? JSON.stringify(r.youGetBack)}`);
    if (r.uses?.length) L.push(`Uses:         ${list(r.uses.map((u) => u.label))}`);
    if (r.usedBy?.length) L.push(`Used by:      ${list(r.usedBy.map((u) => u.label))}`);
    L.push('', `Next: ${next('flow', { id: r.id, label: r.title })}`);
    return L.join('\n');
  }

  if (r.level === 'flow') {
    const drawn = flowLines(r.flow);
    L.push(...drawn);
    if (drawn.some((l) => /^\s*\? /.test(l))) L.push('', '? = shown as code: Thunder could not put this step into words.');
    L.push('', `Next: ${next('details', { id: r.id, label: r.title })}`);
    return L.join('\n');
  }

  if (r.level === 'details') {
    L.push(`You give it:  ${list((r.inputs || []).map((i) => `${i.label}${i.kind ? ` (${i.kind})` : ''}`)) || 'nothing'}`);
    // A rule's answers say it best ("Small fee when the days late is at most 7"); otherwise what it gives back.
    if (r.answers?.length) { L.push('Answers:'); for (const x of r.answers) L.push(`  ■ ${x.answer ?? x.value ?? x.text}${x.when && x.when !== 'otherwise' ? ` when ${x.when}` : x.when === 'otherwise' ? ' otherwise' : ''}`); }
    else if (r.givesBack?.length) { L.push('Gives back:'); for (const g of r.givesBack) L.push(`  ■ ${g.text ?? g.value ?? g.label}${whenText(g.when)}${lineNote(g)}`); }
    if (r.stops?.length) { L.push('Stops:'); for (const s of r.stops) L.push(`  ✗ ${s.error}${s.message ? ` "${s.message}"` : ''}${whenText(s.when)}${lineNote(s)}`); }
    if (r.changes?.length) { L.push('Changes:'); for (const c of r.changes) L.push(`  • ${c.text}${whenText(c.when)}${lineNote(c)}`); }
    if (r.reliesOn?.length) L.push(`Relies on:    ${list(r.reliesOn.map((x) => x.label ?? x.text ?? x))}`);
    const open = [...(r.openQuestions || []).map((q) => q.text ?? q.says ?? q), ...(r.notLinked || []).map((x) => `${x.call ?? x.import ?? 'a call'}: ${x.why}`)];
    if (r.notExplained) open.unshift(`${r.notExplained} step${r.notExplained === 1 ? '' : 's'} not read (shown as code; see --level original)`);
    if (open.length) { L.push("Can't tell from the code:"); for (const q of open) L.push(`  ? ${q}`); }
    L.push('', r.source);
    return L.join('\n');
  }

  if (r.level === 'text') return [...L, r.text.trimEnd()].join('\n');

  // original: the exact lines Thunder read.
  const src = sources[r.file];
  if (!src) return [...L, `(The text of ${r.file ?? 'this file'} is not available.)`].join('\n');
  const all = src.split('\n');
  const [a, b] = r.lines ?? [1, all.length];
  const width = String(b).length;
  for (let i = a; i <= Math.min(b, all.length); i++) L.push(`${String(i).padStart(width)} │ ${all[i - 1]}`);
  return L.join('\n');
}

export { LEVELS, readLevel };

/**
 * A flow as its outcomes, for a person who wants what the code decides rather than every step: each answer or error,
 * one line each in the order the code reaches them, with the conditions that lead there; then what it does along the
 * way. Only lines the flow says (the same words flowLines draws); a condition or answer Thunder could not put into
 * words is shown as code, marked "?". Returns { lines, outcomes, steps, inWords }.
 */
export function outcomeLines(flow) {
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const out = []; // { conds: [text], says }
  // (The first outcome of a question's "no" side, right after an outcome of its "yes" side, at the top: "Otherwise".)
  const sides = new Map(), sideOf = new Map();
  const along = [];
  // (Every step that makes or changes a value, with what leads to it: a small function that builds its answer is said
  // as those steps, "Sets cost to …", "If express is set: multiplies cost by 2", then "Gives back cost".)
  const made = [];
  let steps = 0, inWords = 0;
  const seenEnds = new Set();
  const unexplained = (n) => n.explained === false || n.does === 'code';
  const lower = (s) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
  const condOf = (n, side) => {
    if (unexplained(n)) return `? ${String(n.text).length > 80 ? `${String(n.text).slice(0, 79)}…` : n.text}${side === 'no' ? ' (no)' : ''}`;
    if (n.holds?.[side]) return passes(n.holds[side]);
    const q = lower(String(n.text).replace(/\?$/, ''));
    // (A question asked as a question, "Is email member?", is quoted with its answer.)
    if (/^(?:is|are|was|were|does|do|did|has|have|had|can|could|should|will|would|may|must)\b/.test(q) || !/\b(?:is|are|was|were|has|have|does|do|can|gives|exists?|matches|contains|starts|ends)\b/.test(q)) return `"${q}?" is ${side}`;
    // (`fs.existsSync(p)`: "p exists".)
    const ex = /^fs\.exists ?sync\((.+)\)$/i.exec(q);
    if (ex) return side === 'yes' ? `${ex[1]} exists` : `${ex[1]} does not exist`;
    if (side === 'yes') return q;
    if (/ gives back a result$/.test(q)) return q.replace(/ gives back a result$/, ' gives back no result');
    return `it is not true that ${q}`;
  };
  // (Every way through these steps ends in an answer or an error that is listed: not "Done", not a loop's way out.)
  const alwaysAnswers = (blocks) => {
    const last = (blocks || [])[blocks?.length - 1];
    const n = last && byId.get(last.id);
    if (!n) return false;
    if (n.kind === 'stop' || (n.kind === 'end' && n.text !== 'Done')) return true;
    if (n.kind === 'decision' && last.yes && last.no) return alwaysAnswers(last.yes) && alwaysAnswers(last.no);
    return false;
  };
  const checked = new Map();
  const passes = (said) => String(said).replace(/^the ([\w ]+)'s success is (not )?set$/, (all, name, not) => (checked.has(name) ? `what was sent does ${not ? 'not ' : ''}pass the ${checked.get(name)} rules` : all));
  const clipCode = (t) => (String(t).length > 100 ? `${String(t).slice(0, 99)}…` : String(t));
  const answer = (n) => (unexplained(n) ? `? ${clipCode(n.text)}` : `${MARK[n.kind] ?? '■'} ${n.kind === 'stop' ? String(n.text).replace(/^Stop: /, 'Stops: ') : plainAnswer(n.text)}`);
  const count = (n) => { steps++; if (!unexplained(n)) inWords++; };
  let inner = false;
  const walk = (blocks, conds) => {
    for (let i = 0; i < (blocks || []).length; i++) {
      const b = blocks[i];
      const n = byId.get(b.id);
      if (!n) continue;
      const next = byId.get(blocks[i + 1]?.id);
      if (statusOf(n) && next && (next.kind === 'end' || next.kind === 'stop') && !blocks[i + 1].yes && !blocks[i + 1].no) {
        count(n); out.push({ conds, says: answered(statusOf(n), next) }); seenEnds.add(next.id); i++; continue;
      }
      count(n);
      if (n.kind === 'end' || n.kind === 'stop') { seenEnds.add(n.id); if (!(n.kind === 'end' && n.text === 'Done')) out.push({ conds, says: answer(n) }); continue; }
      if (n.kind === 'decision' && (b.yes || b.no)) {
        const y0 = out.length; walk(b.yes, [...conds, condOf(n, 'yes')]); const n0 = out.length; if (n0 > y0) sides.set(n0, n.id);
        // (When every way through the "yes" side ends in an answer already listed, "it is not true that …" on the
        // "no" side says nothing the order does not: the first "If" that holds is what happens. Marked, then said "Otherwise".)
        const no = condOf(n, 'no');
        const said = n0 > y0 && alwaysAnswers(b.yes) ? Object.assign(new String(no), { known: true }) : no;
        walk(b.no, [...conds, said]);
        // (`if (x) return a; …rest`: the rest runs only when x does not hold, as an "else" would: said "Otherwise".)
        if (!(b.no || []).length && said !== no && i < blocks.length - 1) { sideOf.set(n.id, conds.length); walk(blocks.slice(i + 1), [...conds, said]); return; } if (out.length === n0 && sides.get(n0) === n.id) sides.delete(n0); sideOf.set(n.id, conds.length); continue; }
      if (b.cases) { for (const c of b.cases) walk(c.blocks, [...conds, unexplained(n) ? `? ${n.text}: ${c.label}` : `${lower(String(n.text).replace(/\?$/, ''))}: ${lower(c.label)}`]); continue; }
      if (b.handlers || b.always) {
        walk(b.body, conds);
        for (const h of b.handlers || []) { const hn = byId.get(h.id); walk(h.blocks, [...conds, hn ? lower(hn.text.replace(/\?$/, '')).replace(/^if /, '') : 'something goes wrong']); }
        if (b.always) walk(b.always.blocks, conds);
        continue;
      }
      // (A callback or a helper defined inside, `list.map((f) => …)`, `function notify(m) {…}`: what it gives back
      // answers that helper, not the person; the step itself is said along the way.)
      if (b.body && b.nested) {
        const mark = (xs) => { for (const x of xs || []) { seenEnds.add(x.id); for (const k of ['yes', 'no', 'body', 'each']) mark(x[k]); for (const c of x.cases || []) mark(c.blocks); for (const h of x.handlers || []) mark(h.blocks); mark(x.always?.blocks); } };
        mark(b.body);
        // (Except an error it sends to the person, `.catch(() => reply.status(500).send(…))`: that is an answer.)
        if (!inner) { const at = out.length, a = along.length; inner = true; walk(b.body, [...conds, unexplained(n) ? `? ${n.text}` : lower(n.text)]); inner = false; along.length = a; out.splice(at, out.length - at, ...out.slice(at).filter((o) => /^✗ |^\? .*\b(?:status|code|sendStatus)\s*\(\s*[45]\d\d/.test(o.says))); }
        count(n); if (!unexplained(n) && !/^(?:Defines|Works out|Sets)\b/.test(n.text)) along.push(n.text); continue; }
      if (b.each || b.body) { walk(b.each ?? b.body, [...conds, unexplained(n) ? `? ${n.text}` : lower(n.text)]); continue; }
      if (n.kind === 'start') continue;
      const t = unexplained(n) ? `? ${n.text}` : String(n.kind === 'step' && plainFromTree(n) || plainAnswer(plainTakes(plainStep(n.text))));
      // What it does along the way: steps that act (find, create, save, send, …), not ones that only name a value.
      const ck = /^Checks what was sent against the ([\w ]+) rules, as ([\w ]+)$/.exec(t);
      if (ck) checked.set(ck[2], ck[1]);
      // (A step Thunder could not read that answers or fails, `reply.code(400).send(…)`, `throw …`, is an outcome: shown as code.)
      if (unexplained(n) && /\b(?:status|sendStatus|send|json|throw|raise|abort|HttpError|HTTPException|redirect|return)\b/.test(String(n.text))) { out.push({ conds, says: `? ${clipCode(n.text)}` }); continue; }
      // (Logging is for the programmer, not something the code does for a person.)
      if (/^Calls (?:error|warn|warning|info|debug|log|trace)\b|^Logs\b|^Writes .*\b(?:log|console)\b/.test(t)) continue;
      if (!unexplained(n) && !/^(?:Sets|Works out|Takes|Declares|Starts with|Defines|Makes a note|Stores the result of)\b/.test(t)) { along.push(t.replace(/ \(its steps are in that action\)$/, '')); made.push({ t, conds }); }
      else if (!unexplained(n) && /^(?:Sets|Works out)\b/.test(t)) made.push({ t, conds });
      else if (unexplained(n)) made.push({ t: null, conds });
    }
  };
  walk(flow.blocks, []);
  for (const n of flow.nodes) if (n.kind === 'end' && !seenEnds.has(n.id) && n.text !== 'Done' && !(flow.blocks || []).some((b) => b.id === n.id)) { count(n); out.push({ conds: [], says: answer(n) }); }
  const lines = [];
  // (A word written in capitals, "A", "OK", "USD", keeps them: it is what the code gives back.)
  const keepCase = (t) => (/^[A-Z][A-Z0-9_]*$|^["'`]/.test(t.replace(/^[■✗] /, '')) ? t : lower(t));
  // "If <conditions>: <answer>", "Otherwise: <answer>" after the first; the answer as its own words, minus the mark.
  const said = (o) => keepCase(o.says.replace(/^[■✗] /, '').replace(/^Stops: /, 'Stops with ')
    // (A general error's type says nothing a person needs: its message does. "Stops with "insufficient funds"".)
    .replace(/^Stops with (?:Error|Exception|ValueError|RuntimeError|TypeError|RangeError|ArgumentException|ArgumentError|IllegalArgumentException|IllegalStateException|InvalidOperationException|StandardError): (?=")/, 'Stops with '));
  // (After "If …:" the answer alone: "If score is at least 90: "A"", not "…: gives back "A"".)
  const answerOnly = (t) => t.replace(/^(?:gives back|returns) (?!whether\b)/i, '');
  // (A yes/no name written as a question, `is_member`: "is member is set" reads "member"; "has discount is set" reads "has discount".)
  const plainCond = (c) => String(c).replace(/^the length of (.+) is 0$/, '$1 is empty').replace(/^the length of (.+) is (?:not 0|more than 0)$/, '$1 is not empty').replace(/^is ([a-z][\w ]*?) is set$/, '$1').replace(/^is ([a-z][\w ]*?) is not set$/, 'not $1').replace(/^(has [a-z][\w ]*?) is set$/, '$1').replace(/\b([\w.']+(?: [\w']+)?) % (\d+) is (not )?0\b/g, (all, x, k, not) => `${x} is ${not ? 'not ' : ''}a multiple of ${k}`).replace(/\bthe ([a-z])'s\b/g, "$1's");
  // (A choice given back, `isMember ? price * 0.8 : price`, "Gives back A if C, otherwise B": two answers, as an if/else.)
  const tern = out.length === 1 && !out[0].conds.length && /^■ Gives back (.+?) if (.+), otherwise (.+)$/.exec(out[0].says);
  if (tern && !/ if | otherwise /.test(`${tern[1]} ${tern[3]}`)) out.splice(0, 1, { conds: [tern[2]], says: `■ ${tern[1]}` }, { conds: [], says: `■ ${tern[3]}` });
  // (A search by hand, `for u in users: if u.id == id: return u` then `return None`, is one line: "Gives back the
  // first item in users whose id is user id, otherwise nothing".)
  if (out.length === 2 && out[0].conds.length === 2 && out[1].conds.length <= 1) {
    const loop = /^for each (\w+) in (.+)$/.exec(String(out[0].conds[0]));
    const test = loop && new RegExp(`^(?:the )?${loop[1]}'s (.+)$`).exec(String(out[0].conds[1]));
    if (loop && test && said(out[0]).replace(/^gives back /, '') === loop[1] && /^(?:gives back )?nothing$/.test(said(out[1]))) out.splice(0, 2, { conds: [], says: `Gives back the first item in ${loop[2]} whose ${test[1]}, otherwise nothing` });
  }
  // (A yes/no answer, "If age is at least 18: yes, Otherwise: no", is one line: "Gives back whether age is at least 18".)
  if (out.length === 2 && out[0].conds.length === 1 && !String(out[0].conds[0]).startsWith('?') && (!out[1].conds.length || (out[1].conds.length === 1 && (out[1].conds[0].known || String(out[1].conds[0]) === `it is not true that ${out[0].conds[0]}`)))) {
    const a = said(out[0]), b = said(out[1]);
    if ((a === 'yes' && b === 'no') || (a === 'true' && b === 'false')) out.splice(0, 2, { conds: [], says: `Gives back whether ${out[0].conds[0]}` });
    else if ((a === 'no' && b === 'yes') || (a === 'false' && b === 'true')) out.splice(0, 2, { conds: [], says: `Gives back whether it is not true that ${out[0].conds[0]}` });
  }
  let lastPlain = false;
  const table = [];
  out.forEach((o, i) => {
    const no = sides.get(i);
    const otherwise = !o.conds.length || (no != null && i > 0 && sideOf.get(no) === 0 && o.conds.length === 1 && out[i - 1].conds.length >= 1);
    const rest = o.conds.filter((c) => !c.known).map(plainCond);
    // (The lines are read in order and the first that holds is what happens, so an "If" right after another answer
    // with a condition is said "Otherwise, if", the way a person would say it.)
    const afterIf = i > 0 && out[i - 1].conds.length > 0 && !lastPlain;
    const lead = otherwise ? (i ? 'Otherwise: ' : '') : i && rest.length < o.conds.length ? (rest.length ? `Otherwise, if ${rest.join(', and ')}: ` : 'Otherwise: ') : `${afterIf ? 'Otherwise, if' : 'If'} ${o.conds.map(plainCond).join(', and ')}: `;
    lastPlain = otherwise;
    // (One answer and nothing that leads to it: the answer alone under the name, "the sum of price over items".)
    const alone = out.length === 1 && !lead && !o.conds.length && /^(?:gives back|returns) /i.test(said(o));
    const line = `${lead}${lead || alone ? said(o).replace(/^(?:gives back|returns) /i, '') : said(o)}`;
    lines.push(`  ${alone && !/^(?:stops|answers|no|yes|nothing|the|whether|each|a|an)\b/.test(line) ? line : `${line.charAt(0).toUpperCase()}${line.slice(1)}`}`);
    table.push({ answer: answerOnly(said(o)), when: otherwise ? null : (i && rest.length < o.conds.length ? rest : o.conds.map(plainCond)).join(', and '), lead });
  });
  // (Answers first, lined up, when they are short: the answer is what a person looks for, the reason beside it.
  //   A   when score is at least 90
  //   B   when score is at least 80
  //   F   otherwise
  // In order, as the code checks: only the last line may have no condition, and every answer fits a column.)
  const plainAt = table.findIndex((t) => !t.when);
  if (table.length >= 2 && (plainAt < 0 || plainAt === table.length - 1) && table.every((t) => t.answer.length <= 40 && !/^\?/.test(t.answer) && (!t.when || !/^\?/.test(t.when)))) {
    const w = Math.max(...table.map((t) => t.answer.length));
    lines.length = 0;
    // (Thunder's own words start with a capital, "Stops with", "Yes"; a name the code gives back keeps its own case.)
    const cap = (x) => (/^(?:stops|answers|no|yes|nothing|the|whether|each|a|an)\b/.test(x) ? `${x.charAt(0).toUpperCase()}${x.slice(1)}` : x);
    for (const t of table) lines.push(`  ${cap(t.answer).padEnd(w)}   ${t.when ? `when ${t.when}` : 'otherwise'}`);
  }
  // (One answer, a name the steps built: said as those steps in order, each with its "If", instead of "Gives back cost".)
  const built = out.length === 1 && !out[0].conds.length && /^■ Gives back ([\w ]+)$/.exec(out[0].says)?.[1];
  if (built && made.length && made.length <= 6 && made.every((m) => m.t) && made.some((m) => new RegExp(`^(?:Sets ${built} to|Works out ${built}:)`).test(m.t))) {
    lines.length = 0;
    for (const m of made) { const c = m.conds.map(plainCond); const t = m.t.replace(/^Works out ([\w ]+): /, 'Sets $1 to ').replace(/^Sets ([\w ]+) to \1 times 2$/, 'Doubles $1').replace(/^Multiplies ([\w ]+) by 2$/, 'Doubles $1').replace(/^Sets ([\w ]+) to \1 times (\S+)$/, 'Multiplies $1 by $2').replace(/^Sets ([\w ]+) to \1 plus (\S+)$/, 'Adds $2 to $1'); lines.push(`  ${t}${c.length ? ` when ${c.join(', and ')}` : ''}`); }
    lines.push(`  Gives back ${built}`);
    return { lines, outcomes: out.length, steps, inWords };
  }
  if (along.length) lines.push(`  Along the way: ${along.slice(0, 6).join(' · ')}${along.length > 6 ? ` · and ${along.length - 6} more` : ''}`);
  return { lines, outcomes: out.length, steps, inWords };
}
