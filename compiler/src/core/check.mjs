// Thunder Core checker: resolves every name, works out the kind (type) of every value where it can be known,
// and reports what is wrong in plain words with a stable code. It annotates the syntax tree in place:
//   expression.type = { k: 'whole' | 'number' | 'money' | 'text' | 'bool' | 'date' | 'nothing' | 'unknown' |
//                          'list' (of) | 'map' (key, of) | 'record' (name) | 'optional' (of) | 'module' }
//   name.ref        = { kind: 'var' | 'const' | 'param' | 'module' | 'elemField' | 'elemKey', py, ... }
// Unknown types are allowed (values from Python modules, inputs without a declared kind); the runtime then
// checks them (for example, Money refuses to be added to a plain number).

import { diag, closest } from './diagnostics.mjs';
import { PyDate } from './engine-values.mjs';
import { lowerProgram } from './lower.mjs';
import { RESERVED, LIST_ACTIONS, STATEMENT_WORDS, ANY_HINT } from './parser.mjs';

// The kinds of value, as they are written after "as": a record with one of these names could never be received.
const KIND_NAMES = new Set(['number', 'numbers', 'whole number', 'integer', 'text', 'texts', 'money', 'date', 'list', 'map', 'optional']);

const T = (k, extra = {}) => ({ k, ...extra });
const UNKNOWN = T('unknown');
const numeric = (t) => t.k === 'whole' || t.k === 'number';
const known = (t) => t && t.k !== 'unknown';
/** A secret, or a list or an "or nothing" that holds one: anything that would carry it somewhere it could show. */
const hasSecret = (t) => !!t && (t.k === 'secret' || ((t.k === 'list' || t.k === 'optional') && hasSecret(t.of)));
// The expressions a secret may sit inside (str, bin, and conv refuse it with their own words).
const SECRET_PARENTS = new Set(['paren', 'list', 'cmp', 'httpCall', 'isNothing', 'call', 'name', 'str', 'bin', 'conv']);
const SEND_IT = 'A secret is only sent with a call (the answer from GET "…" using key) or compared with "is".';
/** An Outcome, a User, an Order. */
const aOrAn = (word, start = false) => { const an = /^(?:[aeio]|u(?!ni|s[aeiu]|ti|[^a-z]|$))/i.test(word); return start ? (an ? 'An' : 'A') : an ? 'an' : 'a'; };
export const typeWords = (t) => {
  if (!t) return 'a value';
  switch (t.k) {
    case 'whole': return 'a whole number';
    case 'number': return 'a number';
    case 'money': return 'money';
    case 'text': return 'text';
    case 'bool': return 'yes/no';
    case 'date': return 'a date';
    case 'nothing': return 'nothing';
    case 'list': return known(t.of) ? `a list of ${typeWords(t.of).replace(/^an? /, '')}` : 'a list';
    case 'map': return 'a map';
    case 'record': return `${aOrAn(t.text ?? t.name)} ${t.text ?? t.name}`;
    case 'optional': return `${typeWords(t.of)} or nothing`;
    case 'module': return 'a library';
    case 'set': return 'a set';
    case 'queue': return known(t.of) ? `a queue of ${typeWords(t.of).replace(/^an? /, '')}` : 'a queue';
    case 'secret': return 'a secret';
    case 'function': return 'a function';
    case 'file': return `a file open to ${t.mode}`;
    default: return 'a value';
  }
};

// Python words a Thunder name must not become.
// Python's own words, and every name the generated program's runtime defines (test/py-taken.test.mjs keeps them in step):
// a function of yours called num must not replace the runtime's num.
export const PY_TAKEN = new Set(`False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case
print len sorted range list dict str int float bool object super isinstance getattr setattr type id input open sum min max any all map filter iter next round abs format repr hash vars dir set tuple
Decimal date dataclass field main THUNDER_SOURCE THUNDER_TESTS failure
Money Stop RuleBroken ExpectationFailed ThunderError show divide modulo to_number to_whole to_money to_text to_yes_no to_date total_of average_of smallest_of largest_of first_of last_of queue_of add_front item_at set_item entry get_field set_field add_to remove_from round_to read_file never expect_value expect_true expect_failure explain run run_tests pairs_of keyed items_between first_items last_items items_reversed items_numbered items_paired whole_numbers take_first take_last take_smallest heap_add heap_order take_heap take_heap_after take_heap_before count_below count_at_most count_each take_largest take_at insert_at position_of count_in set_of map_from unpacked sorted_by sort_keyed to_power whole_part bits_and bits_or bits_xor shifted_left shifted_right same_one is_digit is_letter moved_date days_from code_of character_of binary_text gcd_of copy_of full_copy_of exp index_in
KindMismatch ConversionFailed MissingValue DividedByZero NOT_GIVEN num int_div remainder floor_div round_down round_up yes_no function make_function ready_call starts_with ends_with joined split_at parts_of replacing sorted_values absolute json_text json_data words_of set_entry OpenFile open_file next_line write_line close_file open_library closed_after ListKey same_as is_in map_of ThunderSet thunder_place describe_error new_store calling CallFailed SecretMissing Secret secret answer_status answer_cookie stop_with data_json http_call`.split(/\s+/));

export function pyName(key, style = 'snake') {
  const words = key.split(' ').map((w) => w.replace(/[^\p{L}\p{N}_]/gu, '_'));
  let n = style === 'upper' ? words.join('_').toUpperCase() : style === 'pascal' ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') : words.join('_').toLowerCase();
  if (/^[0-9]/.test(n)) n = `_${n}`;
  while (PY_TAKEN.has(n)) n += '_';
  return n;
}

/** The closest name, also when two letters are swapped ("cuont" for "count"). */
function nearName(word, options) {
  const sorted = (w) => [...w].sort().join('');
  return closest(word, options) ?? options.find((o) => o.length === word.length && sorted(o) === sorted(word)) ?? null;
}

class Scope {
  constructor(parent, kind) { this.parent = parent; this.kind = kind; this.vars = new Map(); }
  get(key) { return this.vars.get(key) ?? this.parent?.get(key); }
}

// Methods people write from Python or JavaScript that Thunder says in words: the same meaning, on the kinds of value
// they work on (a value whose kind is not known yet may be one). {o} is the value before the dot, {a} the one given.
const HABITS = (() => {
  const text = ['text'], seq = ['list', 'text'], out = { __proto__: null };
  const add = (names, n, kinds, form, step = false) => { for (const m of names.split(' ')) out[m] = { n, kinds, form, step }; };
  add('upper toUpperCase', 0, text, 'the uppercase of {o}');
  add('lower toLowerCase', 0, text, 'the lowercase of {o}');
  add('strip trim', 0, text, 'the trimmed of {o}');
  add('startswith startsWith', 1, text, '{o} starts with {a}');
  add('endswith endsWith', 1, text, '{o} ends with {a}');
  add('count', 1, seq, 'the count of {a} in {o}');
  add('includes', 1, seq, '{o} contains {a}');
  add('append push', 1, ['list'], 'Add {a} to {o}', true);
  return out;
})();
function methodHabit(e, ot) {
  const h = HABITS[e.attr], n = e.args?.length ?? -1;
  if (!h || n !== h.n || (known(ot) && !h.kinds.includes(ot.k))) return null;
  const name = (x) => (x.k === 'name' ? x.text : x.k === 'num' ? x.text : null);
  const o = name(e.obj) ?? 'the value', a = h.n ? name(e.args[0]) ?? 'the value given' : '';
  return { form: h.form, step: h.step, method: e.attr, words: h.form.replace('{o}', o).replace('{a}', a) };
}

export function checkCore(program, { imported = [] } = {}) {
  const c = new Checker(program);
  c.imported = imported;
  c.run();
  // Inner functions, values made with "for each", and Set with several names become plain functions and steps, so
  // every target runs the same program. (Only a program without problems is ever run.)
  if (!program.diagnostics.length && !c.d.length) lowerProgram(program, c.info);
  return { program, diagnostics: [...program.diagnostics, ...c.d].sort((a, b) => a.line - b.line), info: c.info, looseEnds: c.looseEnds.sort((a, b) => a.line - b.line) };
}

class Checker {
  constructor(program) {
    this.p = program;
    this.d = [];
    this.global = new Scope(null, 'global');
    this.records = new Map(); // key -> record stmt
    this.funcs = new Map();
    this.rules = []; // top-level and record Never rules
    this.mainNames = new Map(); // key -> first line it is set in the main program
    this.elem = []; // stack of { type } for where / from / sorted
    this.info = { uses: [], records: [], funcs: [], consts: [], stores: [], endpoints: [], usesHttp: false, modules: [], tests: [], rules: [], screens: [], usesDecimal: false };
    this.screens = new Map(); // key -> screen stmt
    this.path = []; // the branches (of When, If, and Depending on) being checked: a value set in one is only there
    this.files = new Map(); // open files: what they are called here -> { mode, own, line, gone: null or { line, how } }
    this.depth = 0; // loops around this line
    this.looseEnds = []; this.handled = 0; // (handled: inside a step followed by "If this fails:")
    this.stops = new Map(); this.calls = []; // which functions can stop with a message, and who calls whom
    this.sure = NONE_SURE; // what is known not to be nothing here: after "If d is not nothing:", or "Give $0 when d is nothing"
    this.narrow = []; // { name, alt } while checking a case of "Depending on" or "If x is <alternative>" (alt null: forgotten)
    this.covered = new WeakSet(); // each "Depending on", which always runs one of its blocks
  }
  /** What can stop the program here with nothing said about it: told only by thunder check --strict. */
  loose(code, line, msg, hint) { if (!this.handled && !this.looseEnds.some((d) => d.code === code && d.line === line && d.message === msg)) this.looseEnds.push({ ...diag(code, line, msg, hint), severity: 'warning' }); }
  /** related: other lines that explain it ({ line, message }). fix: lines a person can review and add; never an answer Thunder made up. */
  err(code, line, msg, hint, related, fix) { this.d.push({ ...diag(code, line, msg, hint), ...(related?.length ? { related } : {}), ...(fix ? { fix } : {}) }); }

  run() {
    const top = this.p.body;
    // 0. Declarations from other files of the project (tests see everything in src/).
    this.info.imported = new Set();
    this.info.usesHttp = (this.imported ?? []).some((inf) => inf.usesHttp);
    for (const inf of this.imported ?? []) {
      for (const r of inf.records) { this.records.set(r.name, r); this.info.imported.add(r); }
      for (const f of inf.funcs) { this.global.vars.set(f.name, { kind: 'func', line: f.line, name: f.name, text: f.text, py: f.py, stmt: f, ret: f.ret ?? UNKNOWN }); this.funcs.set(f.name, f); this.info.imported.add(f); }
      for (const k of inf.consts) { this.global.vars.set(k.name, { kind: 'const', line: k.line, name: k.name, text: k.text, py: k.py, type: k.e.type ?? UNKNOWN }); this.info.imported.add(k); }
      for (const m of inf.modules) { if (top.some((u) => u.k === 'use' && u.name === m.name)) continue; this.global.vars.set(m.name, { kind: 'module', line: m.line, name: m.name, text: m.text, py: m.py, ecosystem: m.ecosystem, type: T('module') }); this.info.imported.add(m); }
    }
    // 1. Global declarations, hoisted: records, functions, modules, kept values.
    for (const s of top) {
      if (s.k === 'record' && KIND_NAMES.has(s.name)) this.err('TC203', s.line, `"${s.text}" is already the name of a kind of value, so a record or data type can't be called that.`, `Give it another name that doesn't start with "${s.text}".`);
      if (s.k === 'record') this.declare(s, 'record', s.line, { py: pyName(s.name, 'pascal'), stmt: s });
      else if (s.k === 'func') this.declare(s, 'func', s.line, { py: pyName(s.name), stmt: s, ret: UNKNOWN });
      else if (s.k === 'use') this.declare(s, 'module', s.line, { py: pyName(s.name), module: s.module, ecosystem: s.ecosystem, type: T('module') });
      else if (s.k === 'screen') {
        const prev = this.screens.get(s.name);
        if (prev) this.err('TC203', s.line, `There is already a screen called "${s.text}" (line ${prev.line}).`, 'Give one of them a different name.');
        else { this.screens.set(s.name, s); s.py = pyName(s.name, 'pascal'); for (const p of s.params) p.py = pyName(p.name); }
      }
    }
    for (const s of top) if (s.k === 'record') this.checkRecordShape(s);
    // Endpoints this file can call in a test: its own, and those of the files it sees (a project's tests see src/).
    this.info.endpointsAll = [...top.filter((s) => s.k === 'func' && s.endpoint), ...(this.imported ?? []).flatMap((inf) => inf.endpoints ?? [])];
    collectMainNames(top, this.mainNames);
    // 2. Kept values, in order (they may use each other and functions).
    for (const s of top) {
      if (s.k !== 'keep') continue;
      const t = this.ex(s.e, this.global, { keep: true });
      this.declare(s, 'const', s.line, { py: pyName(s.name, 'upper'), type: t });
      this.info.consts.push(s);
    }
    // 2b. Stored lists (Store habits as a list of Habit): names every function can see, whose items change and are
    // saved between runs. A record's fields must be plain values so the file says exactly what they are.
    for (const s of top) {
      if (s.k !== 'store') continue;
      const t = s.type;
      const rec = t?.k === 'list' && t.of?.k === 'record' ? this.records.get(t.of.name) : null;
      if (!rec) { this.err('TC306', s.line, `A store holds a list of records, for example: Store habits as a list of Habit.`, 'Describe the record with "A Habit has:", then store a list of it.'); continue; }
      const plain = (ft) => ft && (['whole', 'number', 'money', 'text', 'bool', 'date'].includes(ft.k) || (ft.k === 'optional' && plain(ft.of)));
      const bad = rec.fields.find((f) => !plain(f.type));
      if (bad) { this.err('TC306', s.line, `"${rec.text ?? rec.name}" can't be stored yet: its field "${bad.text ?? bad.name}" is not a plain value.`, 'A stored record\'s fields are whole numbers, numbers, money, text, yes/no, dates, or one of those or nothing.'); continue; }
      s.record = rec;
      this.declare(s, 'store', s.line, { py: pyName(s.name, 'upper'), type: { k: 'list', of: { k: 'record', name: rec.name, text: rec.text } } });
      this.info.stores.push(s);
    }
    // 3. Never rules written at the top level or inside records.
    for (const s of top) if (s.k === 'never') this.addRule(s, null);
    for (const r of this.records.values()) for (const rule of r.rules) this.addRule(rule, r);
    // 4. Functions, then tests, then the main program.
    for (const s of top) if (s.k === 'func') this.checkFunc(s);
    for (const s of top) if (s.k === 'test') { s.py = `test_${pyName(s.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'unnamed')}`.replace(/_+$/, ''); this.uniqueTestName(s); const sc = new Scope(this.global, 'test'); this.handled++; /* (a test that stops fails, and says so) */ this.block(s.body, sc, { inTest: true }); this.handled--; this.info.tests.push(s); }
    // A screen's name in generated code (React) is never a record's, a function's, or a kept value's.
    const taken = new Set([...this.global.vars.values(), ...this.records.values()].map((x) => x.py).concat('React', 'T', 'ThunderApp', 'FILE'));
    for (const s of this.screens.values()) { while (taken.has(s.py)) s.py += 'Screen'; taken.add(s.py); }
    for (const s of this.screens.values()) this.checkScreen(s);
    this.info.screens = [...this.screens.values()];
    const first = this.info.screens[0];
    const needs = first ? first.params.filter((p) => !p.dflt) : [];
    if (needs.length) this.err('TC214', first.line, `"${first.text}" is the first screen, where the app starts, so nothing gives it ${needs.map((p) => p.text).join(', ')}.`, `Put the screen the app starts on first, or give ${needs.length === 1 ? 'the input' : 'each input'} a value for when it isn't given: Receive ${needs[0].text} (… if not given).`);
    const main = new Scope(this.global, 'main');
    this.mainScope = main;
    const mainBody = top.filter((s) => !['record', 'func', 'use', 'keep', 'store', 'never', 'test', 'screen'].includes(s.k));
    this.block(mainBody, main, {});
    this.stopsNobodyHandles();
    this.p.main = mainBody;
    this.info.records = [...this.records.values()];
    this.info.funcs = [...this.funcs.values()];
    this.info.modules = top.filter((s) => s.k === 'use');
    this.info.rules = this.rules;
  }

  uniqueTestName(s) {
    this.testNames ??= new Set();
    let n = s.py, k = 2;
    while (this.testNames.has(n)) n = `${s.py}_${k++}`;
    s.py = n; this.testNames.add(n);
  }

  declare(s, kind, line, extra) {
    const prev = kind === 'record' ? this.records.get(s.name) : this.global.vars.get(s.name);
    if (prev) { this.err('TC203', line, `"${s.text}" is already defined on line ${prev.line}.`, 'Give one of them a different name.'); return; }
    const entry = { kind, line, name: s.name, text: s.text, ...extra };
    if (kind === 'record') { this.records.set(s.name, s); s.py = extra.py; return; }
    this.global.vars.set(s.name, entry);
    if (kind === 'func') this.funcs.set(s.name, s);
    s.py = extra.py;
  }

  checkRecordShape(r) {
    const seen = new Set();
    r.fieldMap = new Map();
    for (const f of r.fields) {
      if (seen.has(f.name)) this.err('TC203', f.line, `${r.text} already has a field "${f.text}".`);
      seen.add(f.name);
      f.py = pyName(f.name);
      this.resolveType(f.type, f.line);
      r.fieldMap.set(f.name, f);
    }
    if (r.alts) this.checkAlternatives(r);
  }
  /** A data type with alternatives: each alternative's fields, one kind per field name, and no field called "which". */
  /**
   * Depending on payment: one case per alternative (or Otherwise). A missing alternative is reported at this line.
   * Then it runs as If payment is successful … Otherwise if payment is declined …, with the value read once per test.
   */
  depending(s, sc, ctx) {
    const line = s.line;
    const before = this.d.length;
    const t = this.ex(s.subject, sc);
    const r = t.k === 'record' ? this.records.get(t.name) : null;
    const name = s.subject.k === 'name' ? s.subject.name : null;
    const otherwise = s.otherwise ? [{ body: s.otherwise, check: () => this.branch(() => this.block(s.otherwise, sc, ctx)) }] : [];
    const bodies = () => this.ways([...s.cases.map((c) => ({ body: c.body, check: () => this.branch(() => this.block(c.body, sc, ctx)) })), ...otherwise], !!s.otherwise);
    if (!r?.altMap) {
      if (known(t)) this.err('TC305', line, `"Depending on" chooses by the alternative a value is, but this is ${typeWords(t)}, not a data type with alternatives.`, 'For other values, use When … / Otherwise when ….');
      else if (s.cases.length && this.d.length === before && !this.troubled(s.subject)) this.kindNotKnown(s.subject, 'Depending on', s.cases.map((c) => c.alt), line);
      bodies();
      s.k = 'if';
      this.onlyOtherwise(s);
      return;
    }
    if (!['name', 'field'].includes(s.subject.k)) this.err('TC305', line, `"Depending on" reads its value once for each case, so give it a name first.`, `Set result to …, then write: Depending on result:`);
    const seen = new Set();
    this.ways([...s.cases.map((c) => ({ body: c.body, check: () => {
      if (!r.altMap.has(c.alt)) { this.err('TC217', c.line, `${aOrAn(r.text, true)} ${r.text} is ${this.altList(r)}; "${c.text}" isn't one of them.`); this.branch(() => this.block(c.body, sc, ctx)); return; }
      if (seen.has(c.alt)) this.err('TC203', c.line, `"${c.text}" already has a case above.`);
      seen.add(c.alt);
      if (name) this.narrow.push({ name, alt: c.alt });
      try { this.branch(() => this.block(c.body, sc, ctx)); } finally { if (name) this.narrow.pop(); }
    } })), ...otherwise], true);
    this.covered.add(s);
    const missing = [...r.altMap.values()].filter((a) => !seen.has(a.name));
    if (missing.length && !s.otherwise) {
      const ws = missing.map((a) => a.text.toLowerCase());
      this.err('TC215', line, `"Depending on ${s.subject.text ?? 'this'}" doesn't say what to do when it is ${ws.length <= 2 ? ws.join(' or ') : `${ws.slice(0, -1).join(', ')}, or ${ws[ws.length - 1]}`}.`,
        `Add ${missing.map((a) => `"${a.text}:"`).join(' and ')} with what to do, or "Otherwise:" for every case not listed.`,
        missing.map((a) => ({ line: a.line ?? r.line, message: `"${a.text}" is one of the alternatives of ${r.text}` })),
        // The blocks to add, each with a hole: a person says what happens then, and the program does not run until they
        // do. Only where every case gives something; elsewhere Thunder can't say even that much.
        s.cases.length && s.cases.every((c) => c.body?.at(-1)?.k === 'give') ? { title: `Add ${ws.join(' and ')}, each with a hole to fill in`, after: lastLine(s), like: s.cases[0].line, lines: missing.flatMap((a) => [`${a.text}:`, '  Give ?']) } : undefined);
    }
    const cases = s.cases.filter((c) => r.altMap.has(c.alt));
    Object.assign(s, { k: 'if', branches: cases.map((c) => ({ cond: this.altTest(s.subject, r, c.alt, false, c.line), body: c.body, line: c.line })), otherwise: s.otherwise });
    if (!s.branches.length) this.onlyOtherwise(s);
  }
  /** Is the kind of this value not known because of a problem (or a hole) already reported where it comes from? */
  troubled(e) {
    let root = e;
    while (root.k === 'field' || root.k === 'at' || root.k === 'paren') root = root.obj ?? root.e;
    return !!(root.ref?.troubled || (root.k === 'call' && this.global.vars.get(root.name)?.troubled));
  }
  /** TC305: which alternative a value is, asked of a value whose kind is not known (it could never be answered). */
  kindNotKnown(e, how, alts, line) {
    const said = (x) => (x.k === 'name' ? x.text : x.k === 'field' && said(x.obj) ? `${said(x.obj)}'s ${x.text}` : x.k === 'paren' ? said(x.e) : x.k === 'call' ? `what "${x.text}" gives` : null);
    let root = e;
    while (root.k === 'field' || root.k === 'at' || root.k === 'paren') root = root.obj ?? root.e;
    const what = said(e) ?? 'this value';
    // The data type meant: the one that has every alternative named here.
    const types = [...this.records.values()].filter((r) => r.alts && alts.every((a) => r.alts.some((x) => x.name === a)));
    const type = root === e || e.k === 'paren' ? (types.length === 1 ? types[0].text : '<the data type>') : '<its kind>';
    const hint = root.k === 'name' && (root.ref?.kind === 'param' || root.ref?.kind === 'input') ? `Give ${root.text} a kind: Receive ${root.text} as ${type}.`
      : root.k === 'call' ? `Thunder knows the kind of what a function gives when its inputs have kinds, every Give gives that kind, and it is written above this line.`
        : `Give it to a function that receives it with a kind: Receive ${root.k === 'name' && root.name !== 'it' && root.ref?.kind !== 'subject' ? root.text : 'value'} as ${type}.`;
    this.err('TC305', line, how === 'Depending on' ? `"Depending on ${what}" chooses by the alternative ${what} is, but the kind of ${what} is not known here.` : `"is ${how}" asks which alternative ${what} is, but the kind of ${what} is not known here.`, hint);
  }
  /** No case to test: what is under Otherwise (or nothing) is done, written as one branch so every target can run it. */
  onlyOtherwise(s) {
    const yes = !!s.otherwise;
    Object.assign(s, { branches: [{ cond: { k: 'bool', v: yes, line: s.line, type: T('bool') }, body: s.otherwise ?? [], line: s.line }], otherwise: null });
  }

  checkAlternatives(r) {
    r.altMap = new Map();
    for (const a of r.alts) {
      if (r.altMap.has(a.name)) this.err('TC203', a.line, `${r.text} already has an alternative "${a.text}".`);
      a.fieldMap = new Map();
      for (const f of a.fields) {
        if (f.name === 'which') { this.err('TC203', f.line, `"which" is the name Thunder gives to the alternative a ${r.text} is, so a field can't be called that.`, 'Give the field another name.'); continue; }
        if (a.fieldMap.has(f.name)) this.err('TC203', f.line, `${a.text} already has a field "${f.text}".`);
        f.py = pyName(f.name);
        this.resolveType(f.type, f.line);
        const shared = r.fieldMap.get(f.name);
        const plain = (t) => (t.k === 'optional' ? t.of : t);
        if (shared && known(f.type) && known(shared.type) && !sameKind(plain(shared.type), plain(f.type))) {
          this.err('TC303', f.line, `"${f.text}" is ${typeWords(plain(shared.type))} in another alternative of ${r.text}, so here it can't be ${typeWords(plain(f.type))}.`, 'Use one kind for a field name in every alternative, or give the fields different names.');
        }
        a.fieldMap.set(f.name, f);
      }
      r.altMap.set(a.name, a);
    }
  }
  /** The alternatives of a data type, as a person reads them: successful, declined, or pending. */
  altList(r, joiner = 'or') {
    const ws = [...r.altMap.values()].map((a) => a.text.toLowerCase());
    return ws.length <= 2 ? ws.join(` ${joiner} `) : `${ws.slice(0, -1).join(', ')}, ${joiner} ${ws[ws.length - 1]}`;
  }
  /** The alternative a name is known to be here (inside its case, or after "If x is …"), or null. */
  narrowed(e) {
    if (e.k !== 'name') return null;
    for (let i = this.narrow.length - 1; i >= 0; i--) if (this.narrow[i].name === e.name) return this.narrow[i].alt;
    return null;
  }
  /** A name has a new value, so which alternative it is isn't known any more, until it is checked again. */
  forget(names) {
    for (const n of this.narrow) if (names.has(n.name)) n.alt = null;
    this.sureOnly((path) => !names.has(path[0]));
  }
  /** What is known here: the alternative each checked name is, and what is not nothing. */
  narrowNow() { return { alts: this.narrow.map((n) => n.alt), sure: this.sure, files: this.files }; }
  narrowAs(known) { known.alts.forEach((alt, i) => { this.narrow[i].alt = alt; }); this.sure = known.sure; this.files = known.files; }
  /** What is known after one of several ways was taken: only what is known after each. */
  narrowBoth(ways, start) {
    if (!ways.length) return start;
    // A file closed on one of the ways may not be used after them.
    const files = new Map([...start.files].map(([entry, f]) => [entry, ways.map((a) => a.files.get(entry)).find((x) => x?.gone) ?? f]));
    return { files, alts: start.alts.map((alt, i) => (ways.every((a) => a.alts[i] === alt) ? alt : null)), sure: new Map([...ways[0].sure].filter(([k]) => ways.every((a) => a.sure.has(k)))) };
  }
  sureOnly(keep) { if ([...this.sure.values()].some((path) => !keep(path))) this.sure = new Map([...this.sure].filter(([, path]) => keep(path))); }
  nowSure(paths) { if (paths.size) this.sure = new Map([...this.sure, ...paths]); }
  /** A field can be changed by code that holds the same record, so a call forgets what was known about fields. */
  fieldsMayChange(name = null) { this.sureOnly((path) => (name === null ? path.length === 1 : !path.slice(1).includes(name))); }
  /**
   * Check blocks of which one runs (or none, when not `always`). What each forgets counts only in that block, and after
   * them when it goes on (one that ends with Give or Stop does not).
   */
  ways(blocks, always) {
    const before = this.narrowNow();
    const after = always ? [] : [before];
    for (const b of blocks) {
      this.narrowAs(before);
      b.check();
      if (!b.body || !(goesOn(b.body, this.covered).ends || ['leave', 'skip'].includes(b.body.at(-1)?.k))) after.push(this.narrowNow());
    }
    this.narrowAs(this.narrowBoth(after, before));
  }
  /** Check a function's body knowing only what its inputs say: which files it was lent, or is the one to close. */
  ownFrame(f, sc, check) {
    const { sure, files, depth } = this;
    this.sure = NONE_SURE; this.depth = 0;
    this.files = new Map(f.params.filter((p) => p.type?.k === 'file').map((p) => [sc.vars.get(p.name), { mode: p.type.mode, own: p.type.own, line: p.line, depth: 0, gone: null }]));
    try { check(); } finally { Object.assign(this, { sure, files, depth }); }
  }
  /** An open file used by name, the only way it can be: to read, to write, or to close it (or hand it to who closes it: `gone`). */
  openFile(e, sc, how, line, gone = null) {
    const entry = sc.get(e.name), f = entry && this.files.get(entry);
    e.ref = entry; e.type = entry?.type ?? UNKNOWN;
    if (!entry) { this.err('TC201', line, `I don't know what "${e.text}" is.`, `Open it first: Open file "…" to ${how === 'close' ? 'read' : how} as ${e.text}:`); return null; }
    if (entry.type?.k !== 'file') { this.err('TC305', line, `"${e.text}" isn't an open file; it is ${typeWords(entry.type)}.`); return null; }
    if (!f) { this.err('TC221', line, `"${e.text}" is opened outside this function (line ${entry.line}), and this function could run after it is closed.`, `Receive it instead: Receive ${e.text} as file to ${entry.type.mode}.`); return null; }
    if (this.elem.length || this.inComp) { this.err('TC221', line, `"${e.text}" can't be used inside "where", "sorted by", or "for each … in" on one line.`, 'Use a "For each" block, so it is clear when the file is read.'); return null; }
    if (f.gone) { this.err('TC220', line, how === 'close' ? `"${e.text}" was already ${f.gone.how} on line ${f.gone.line}.` : `"${e.text}" was ${f.gone.how} on line ${f.gone.line}, so it can't be ${how === 'read' ? 'read' : 'written to'} here.`, how === 'close' ? `Remove this line: a file is closed once (and always when its block ends).` : `Move this line before line ${f.gone.line}.`, [{ line: f.gone.line, message: `"${e.text}" is ${f.gone.how} here` }]); return null; }
    if (how !== 'close' && f.mode !== how) { this.err('TC222', line, `"${e.text}" is open to ${f.mode}, so it can't be ${how === 'read' ? 'read' : 'written to'}.`, f.own ? `Open it with "to ${how}" (line ${f.line}).` : `Receive it as file to ${how} (line ${f.line}).`, [{ line: f.line, message: `"${e.text}" comes from here` }]); return null; }
    if (how === 'close') {
      if (!f.own) { this.err('TC222', line, `"${e.text}" was only lent to this function (line ${f.line}), so it can't close it or hand it on to be closed.`, `Receive it as file to ${f.mode} and close, or leave closing it to the caller.`, [{ line: f.line, message: `"${e.text}" is lent here` }]); return null; }
      if (f.depth !== this.depth) { this.err('TC220', line, `"${e.text}" was opened before this loop (line ${f.line}), so the next round would use it after it is ${gone}.`, 'Close it after the loop, or open it inside the loop.', [{ line: f.line, message: `"${e.text}" is opened here` }]); return null; }
      this.files = new Map([...this.files, [entry, { ...f, gone: { line, how: gone } }]]);
    }
    return f;
  }
  /** Open sqlite.connect("shop.db") as shop: what a library opens. Inside the block its methods can be called; it can't be kept, and the block closes it. */
  openLibrary(s, sc, ctx) {
    const line = s.line, t = this.ex(s.lib, sc); let lib = s.lib; while (lib.k === 'paren') lib = lib.e;
    if (!t.library || !lib.args) this.err('TC305', line, '"Open" works with a file, or with something a library opens.', 'Write: Open file "orders.csv" to read as orders: or, after "Use sqlite3 as sqlite": Open sqlite.connect("shop.db") as shop:');
    let home = lib.obj; while (home && home.k !== 'name') home = home.obj ?? home.e;
    if (['rust', 'cargo'].includes(home && sc.get(home.name)?.ecosystem)) this.err('TC305', line, 'A Rust library gives only plain values here, so it has nothing to open for a block.', 'Rust closes what its own code opens. For a file, write: Open file "orders.csv" to read as orders:');
    this.loose('TC602', line, 'This may not open, and nothing says what to do then.', 'Add "If this fails:" after this block, with what to do then.');
    const was = sc.get(s.v.name) ?? this.global.vars.get(s.v.name);
    if (was) this.err('TC203', line, `"${s.v.text}" is already the name of something else${was.line ? ` (line ${was.line})` : ''}.`, 'Give what you open a name of its own.');
    const inner = new Scope(sc, 'loop'), entry = { kind: 'file', py: this.localPy(s.v.name, sc), type: T('unknown', { library: true }), line, opened: { func: findFunc(sc) } };
    s.v.ref = entry; inner.vars.set(s.v.name, entry);
    this.block(s.body, inner, ctx);
  }
  /** The open files a call gives: each lent to read or write, or handed over to be closed; none given twice while it is written or closed. */
  giveFiles(e, f, sc) {
    const given = new Map();
    e.args.forEach((a, k) => {
      const p = f.params[k], want = p?.type?.k === 'file' ? p.type : null;
      let name = a; while (name.k === 'paren') name = name.e;
      const is = name.k === 'name' ? sc.get(name.name) : null;
      if (!want) return;
      if (is?.type?.k !== 'file') { const t = this.ex(a, sc); this.err('TC303', e.line, `"${f.text}" receives ${p.text} as ${typeWords(want)}, but ${typeWords(t)} was given.`, `Open the file first: Open file "…" to ${want.mode} as ${p.text}:`, [{ line: p.line, message: `${p.text} is received here` }]); return; }
      const twice = given.get(is);
      if (twice && (want.own || twice.own || want.mode === 'write')) { this.err('TC223', e.line, `"${name.text}" is given to "${f.text}" twice, and it is ${want.own || twice.own ? 'closed' : 'written'} there.`, 'Give each file once.'); return; }
      given.set(is, want);
      if (this.openFile(name, sc, want.mode, e.line) && want.own) this.openFile(name, sc, 'close', e.line, 'handed over');
      a.type = is.type;
    });
  }
  /** Check the block of a loop: what a round forgets is not known in the next one, and after the loop. */
  round(s, check, vars = []) {
    this.forget(new Set([...goesOn(s.body, this.covered).names, ...vars]));
    if (changesFields(s.body)) this.fieldsMayChange();
    const before = this.narrowNow();
    this.depth++;
    try { check(); } finally { this.depth--; }
    this.narrowAs(before);
  }
  /** "x is successful", as the program runs it: x's which equals "successful". */
  altTest(subject, r, alt, neg, line) {
    const which = { k: 'field', obj: subject, name: 'which', text: 'which', py: 'which', static: true, line, type: { k: 'text' } };
    return { k: 'cmp', op: neg ? '!=' : '==', l: which, r: { k: 'str', parts: [alt], line, type: { k: 'text' } }, line, type: { k: 'bool' } };
  }
  resolveType(t, line, input = false) {
    if (!t) return;
    if (t.k === 'file' && !input) this.err('TC221', line, 'An open file can only be received by a function. It can\'t be a field, part of a list, or "or nothing".', 'Keep the file\'s name as text instead, and open it where it is used.');
    if (t.k === 'record') {
      const r = this.records.get(t.name);
      if (!r) this.err('TC209', line, `I don't know a record called "${t.name}".`); else { t.text = r.text; t.py = r.py; }
    }
    if (t.of) this.resolveType(t.of, line);
    if (t.key) this.resolveType(t.key, line);
  }

  addRule(rule, record) {
    // A rule is about exactly one value that changes (a name or a field); kept values may also appear.
    const names = [];
    walkExpr(rule.cond, (e) => { if (e.k === 'name') names.push(e); });
    const changing = [...new Set(names.filter((n) => this.global.vars.get(n.name)?.kind !== 'const').map((n) => n.name))];
    if (changing.length !== 1) {
      this.err('TC403', rule.line, changing.length ? `"${rule.text}" names ${changing.length} changing values (${changing.join(', ')}). In Thunder Core a Never rule is about one value.` : `"${rule.text}" does not name a value to watch.`,
        'Split it into one rule per value, or check the combination with "When … : Stop with …".');
      return;
    }
    const subject = changing[0];
    const fieldOf = record ? (record.fieldMap.has(subject) ? [record] : []) : [...this.records.values()].filter((r) => r.fieldMap.has(subject));
    if (record && !fieldOf.length) { this.err('TC206', rule.line, `${record.text} has no field "${subject}" for this rule to watch.`); return; }
    const isVar = !record && (this.mainNames.has(subject) || this.anyParamOrLocal(subject));
    if (!fieldOf.length && !isVar && this.global.vars.get(subject)?.kind === 'store') {
      this.err('TC403', rule.line, `"${rule.text}" watches "${subject}", which is a stored list, and a Never rule can't watch a stored list yet.`, `Check it where ${subject} changes: When the count of ${subject} is more than …: Stop with "…". A rule about one record goes inside "A ${this.global.vars.get(subject).type.of.text ?? 'Record'} has:".`);
      return;
    }
    if (!fieldOf.length && !isVar) { this.err('TC201', rule.line, `"${rule.text}" watches "${subject}", but nothing in this program is called that.`); return; }
    // Type the condition with the subject as an unknown value (it is checked against each place it is set).
    const sc = new Scope(this.global, 'rule');
    const fieldType = fieldOf[0]?.fieldMap.get(subject).type ?? UNKNOWN;
    sc.vars.set(subject, { kind: 'subject', py: 'value', type: fieldType });
    this.ex(rule.cond, sc, {});
    const entry = { rule, subject, records: fieldOf, watchesVar: isVar, line: rule.line, text: rule.text };
    this.rules.push(entry);
    for (const r of fieldOf) (r.rulesToCheck ??= []).push(entry);
  }
  anyParamOrLocal(key) {
    let hit = false;
    const visit = (body) => { for (const s of body) { if (s.k === 'set' && s.target.k === 'name' && s.target.name === key) hit = true; if ((s.k === 'each' && s.vars.some((v) => v?.name === key)) || (s.k === 'range' && s.v.name === key)) hit = true; for (const b of childBlocks(s)) visit(b); } };
    for (const f of this.funcs.values()) { if (f.params.some((p) => p.name === key)) hit = true; visit(f.body); }
    for (const s of this.p.body) if (s.k === 'test') visit(s.body);
    return hit;
  }
  rulesFor(key) { return this.rules.filter((r) => r.watchesVar && r.subject === key); }

  /**
   * An endpoint (When someone calls GET /habits/{name}:): a known method, one per method and path, every {part} of
   * the path received, and inputs of kinds a request can carry (an input with no kind is text).
   */
  checkEndpoint(f) {
    const ep = f.endpoint;
    const line = ep.line;
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(ep.method)) this.err('TC108', line, `"${ep.method}" isn't an HTTP method Thunder answers.`, 'Use GET, POST, PUT, PATCH, or DELETE.');
    this.routes ??= new Map();
    const key = `${ep.method} /${ep.segments.map((g) => (g.param ? '{}' : g.lit)).join('/')}`;
    // The same method and path twice is already reported as a name defined twice ("GET /x" is already defined); a
    // different spelling of one route (/x/{a} and /x/{b}) is caught here.
    if (this.routes.has(key) && this.routes.get(key).path !== ep.path) this.err('TC203', line, `${ep.method} ${ep.path} is answered already, by ${ep.method} ${this.routes.get(key).path} (line ${this.routes.get(key).line}).`, 'Each method and path is answered by one endpoint.');
    else if (!this.routes.has(key)) this.routes.set(key, ep);
    const plain = (t) => t && (['whole', 'number', 'money', 'text', 'bool', 'date'].includes(t.k) || (t.k === 'optional' && plain(t.of)));
    for (const p of f.params) {
      if (!p.type) p.type = { k: 'text' };
      if (!plain(p.type)) this.err('TC306', p.line, `"${p.text}" can't come from a request: it is ${typeWords(p.type)}.`, 'An endpoint receives whole numbers, numbers, money, text, yes/no, dates, or optional ones of those. Receive a record\'s fields one by one.');
    }
    const inPath = new Set();
    for (const g of ep.segments.filter((x) => x.param)) {
      if (inPath.has(g.param)) { this.err('TC203', line, `The path has {${g.text}} twice, so it would have two values.`, 'Give each part of the path its own name.'); continue; }
      inPath.add(g.param);
      const p = f.params.find((x) => x.name === g.param);
      if (p?.cookie) this.err('TC203', p.line, `"${p.text}" comes from the path, so it can't come from a cookie too.`);
      if (!p) this.err('TC207', line, `The path has {${g.text}}, but the endpoint doesn't receive "${g.text}".`, `Add: Receive ${g.text} as text (or the kind it is).`);
      else g.py = pyName(p.name);
    }
    this.info.endpoints.push(f);
  }

  /** calling GET /habits/walk with name "run": the endpoint that answers it, called directly with those inputs. */
  callEndpoint(e, sc, o) {
    const segs = e.path.split('/').filter(Boolean);
    const fit = (this.info.endpointsAll ?? []).filter((x) => x.endpoint.method === e.method && x.endpoint.segments.length === segs.length && x.endpoint.segments.every((g, i) => g.param || g.lit === segs[i]));
    // Literal parts win over {parts}, then the first one written, as the servers choose (routeFor in store-format.mjs).
    const literal = (x) => x.endpoint.segments.map((g) => (g.param ? 1 : 0)).join('');
    const f = fit.reduce((best, x) => (best && literal(best) <= literal(x) ? best : x), null);
    if (!f) {
      const known = (this.info.endpointsAll ?? []).map((x) => `${x.endpoint.method} ${x.endpoint.path}`);
      this.err('TC207', e.line, `Nothing in this program answers ${e.method} ${e.path}.`, known.length ? `Endpoints: ${known.join(', ')}.` : 'Write one: When someone calls GET /habits:');
      for (const fl of e.fields) this.ex(fl.e, sc, o);
      return UNKNOWN;
    }
    const given = new Map();
    f.endpoint.segments.forEach((g, i) => { if (g.param) given.set(g.param, this.pathValue(segs[i], f.params.find((p) => p.name === g.param), e.line)); });
    for (const fl of e.fields) {
      if (!f.params.some((p) => p.name === fl.name)) { this.err('TC207', e.line, `${f.endpoint.method} ${f.endpoint.path} doesn't receive "${fl.text}".`, `It receives: ${f.params.map((p) => p.text).join(', ') || 'nothing'}.`); continue; }
      if (given.has(fl.name)) { this.err('TC203', e.line, `"${fl.text}" is already given by the path.`); continue; }
      given.set(fl.name, fl.e);
    }
    // Inputs in order, up to the last one given: a default fills a gap, an optional one is nothing, others are needed.
    const args = [];
    const last = f.params.reduce((k, p, i) => (given.has(p.name) ? i : k), -1);
    f.params.forEach((p, i) => {
      if (given.has(p.name)) { args.push(given.get(p.name)); return; }
      if (p.dflt) { if (i < last) args.push(JSON.parse(JSON.stringify(p.dflt))); return; }
      if (p.type?.k === 'optional') { if (i < last) args.push({ k: 'nothing', line: e.line }); return; }
      this.err('TC207', e.line, `${f.endpoint.method} ${f.endpoint.path} needs "${p.text}".`, `Give it: calling ${e.method} ${e.path} with ${p.text} ….`);
    });
    Object.assign(e, { k: 'call', name: f.name, text: f.text, args });
    return this.call(e, sc, o);
  }
  /** A part of a path written in a test (walk, 3) as the value its input receives. */
  pathValue(text, p, line) {
    const k = p?.type?.k === 'optional' ? p.type.of.k : p?.type?.k;
    if ((k === 'whole' || k === 'number') && /^-?\d+(\.\d+)?$/.test(text)) return { k: 'num', text, whole: !text.includes('.'), line };
    if (k === 'money' && /^\d+(\.\d+)?$/.test(text)) return { k: 'money', text, line };
    if (k === 'bool' && /^(yes|no|true|false)$/i.test(text)) return { k: 'bool', v: /^(yes|true)$/i.test(text), line };
    if (k === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(text)) return { k: 'date', text, line };
    if (k && k !== 'text') this.err('TC303', line, `"${text}" in the path isn't ${typeWords(p.type)}, which "${p.text}" is.`);
    return { k: 'str', parts: [decodeURIComponent(text)], line };
  }

  checkStatus(n, line, [lo, hi], what) {
    if (!(n >= lo && n <= hi)) this.err('TC303', line, `${what} ${n}: ${what.startsWith('Give') ? 'an answer that worked' : 'a request that could not be done'} has a status from ${lo} to ${hi}.`, what.startsWith('Give') ? 'For example 200 (done) or 201 (created). To say no, use Stop with "…" and status 404.' : 'For example 400 (bad request), 404 (not found), or 409 (conflict).');
  }

  checkFunc(f) {
    if (f.endpoint) this.checkEndpoint(f);
    const sc = new Scope(this.global, 'func');
    const before = this.d.length;
    sc.func = f;
    f.gives = [];
    let sawDefault = false;
    for (const p of f.params) {
      if (p.dflt) {
        sawDefault = true;
        // A default is a fixed value (Python would create a list or map default once and share it between calls).
        const fixed = (e) => ['num', 'money', 'percent', 'bool', 'nothing'].includes(e.k) || (e.k === 'str' && e.parts.every((x) => typeof x === 'string'))
          || (e.k === 'neg' && fixed(e.e)) || (e.k === 'name' && this.global.vars.get(e.key ?? e.name)?.kind === 'const');
        const dt = this.ex(p.dflt, this.global, {});
        if (!fixed(p.dflt)) this.err('TC404', p.line, `The default for "${p.text}" must be a fixed value: a number, money, a percent, text, yes/no, nothing, or a kept value.`, p.dflt.k === 'list' || p.dflt.k === 'map' ? 'A list or a map as a default would be shared between calls. Give nothing, and Set it inside the function.' : null);
        else if (p.type && known(p.type) && known(dt) && !compatible(p.type, dt) && dt.k !== 'nothing') this.err('TC303', p.line, `"${p.text}" is ${typeWords(p.type)}, but its default is ${typeWords(dt)}.`);
      } else if (sawDefault) this.err('TC404', p.line, `"${p.text}" has no default, so it must come before the inputs that have one.`);
      if (sc.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is received twice.`);
      if (this.global.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is already the name of ${this.global.vars.get(p.name).kind === 'func' ? 'a function' : 'something else'} (line ${this.global.vars.get(p.name).line}).`, 'Receive it under a different name.');
      this.resolveType(p.type, p.line, !f.endpoint && !p.dflt);
      p.py = pyName(p.name);
      p.rules = this.rulesFor(p.name);
      sc.vars.set(p.name, { kind: 'param', py: p.py, type: p.type ?? UNKNOWN, line: p.line });
    }
    sc.family = { owner: new Map(f.params.map((p) => [p.py, f])) };
    this.ownFrame(f, sc, () => this.block(f.body, sc, { inFunc: true }));
    // The result's kind is known only when every Give gives the same known kind.
    const ts = f.gives;
    const entry = this.global.vars.get(f.name);
    if (entry) entry.ret = ts.length && ts.every(known) && ts.every((t) => sameKind(t, ts[0])) ? (ts.some((t) => t.k === 'number') ? T('number') : ts[0]) : UNKNOWN;
    f.ret = entry?.ret;
    if (entry && this.d.length > before) entry.troubled = true;
  }

  block(body, sc, ctx) {
    // Inner functions are known in the whole block they are written in, so they can call each other.
    for (const s of body) {
      if (s.k !== 'func' || !s.nested) continue;
      if (sc.kind !== 'func' || !sc.family) { this.err('TC402', s.line, 'A "To" block inside another one is a step of that block, not of a When, a loop, or a test.'); continue; }
      const prev = sc.vars.get(s.name) ?? this.global.vars.get(s.name);
      if (prev) this.err('TC203', s.line, `"${s.text}" is already the name of ${prev.kind === 'func' || prev.kind === 'innerFunc' ? 'a function' : 'something else'}${prev.line ? ` (line ${prev.line})` : ''}.`, 'Give one of them a different name.');
      s.py = `${sc.func.py}_${pyName(s.name)}`;
      sc.vars.set(s.name, { kind: 'innerFunc', line: s.line, name: s.name, text: s.text, py: s.py, stmt: s, ret: UNKNOWN });
      (sc.family.funcs ??= []).push({ func: s, parent: sc.func });
    }
    for (const s of body) this.stmt(s, sc, ctx);
  }

  stmt(s, sc, ctx) {
    const line = s.line;
    if (ctx.inPress && (s.k === 'say' || s.k === 'give' || s.k === 'expect')) {
      const word = { __proto__: null, say: 'Say', give: 'Give', expect: 'Expect' }[s.k];
      this.err('TC407', line, `"${word}" can't run when a button is pressed.`, s.k === 'say' ? 'A screen shows things instead: Remember a value, set it here, and Show it on the screen.' : s.k === 'give' ? 'A button gives nothing back. Set a remembered value instead.' : 'Expect lines go in a "Test" block.');
      return;
    }
    switch (s.k) {
      case 'open': {
        if (!ctx.inPress) { this.err('TC402', line, '"Open" is a step for a button: under "When pressed:".'); return; }
        this.screenRef(s, line);
        return;
      }
      case 'screen': this.err('TC402', line, 'A "Screen" must be written at the left edge of the file.'); return;
      case 'say': if (hasSecret(this.ex(s.e, sc))) this.err('TC307', line, 'A secret can\'t be said: it would show in the output, and in any log of it.', SEND_IT); return;
      case 'set': return this.checkSet(s, sc, ctx);
      case 'keep': this.err('TC402', line, '"Keep" is written at the left edge of the file, not inside a block.', 'Keep values are fixed for the whole program.'); return;
      case 'give': {
        if (!ctx.inFunc || ctx.inTest) { this.err('TC208', line, '"Give" can only be used inside a "To" block, to give back a result.'); return; }
        const t = this.ex(s.e, sc);
        if (hasSecret(t) && findFunc(sc)?.endpoint) this.err('TC307', line, 'An endpoint can\'t give back a secret: it would be sent to whoever called.', SEND_IT);
        sc.func ? sc.func.gives.push(t) : (findFunc(sc)?.gives.push(t));
        if (s.status != null) this.checkStatus(s.status, line, [200, 299], 'Give … with status');
        return;
      }
      case 'stop': if (!this.handled && findFunc(sc) && !ctx.inTest) this.stops.set(findFunc(sc), line); if (hasSecret(this.ex(s.e, sc))) this.err('TC307', line, 'A secret can\'t be the reason a program stops: the reason is shown and sent.', SEND_IT); if (s.status != null) this.checkStatus(s.status, line, [400, 599], 'Stop … and status'); return;
      case 'cookie': {
        if (!s.e) return;
        const t = this.ex(s.e, sc);
        if (hasSecret(t)) this.err('TC307', line, 'A secret can\'t be put in a cookie: the browser would keep it.', SEND_IT);
        else if (known(t) && t.k !== 'text') this.err('TC305', line, `A cookie holds text, but this is ${typeWords(t)}.`);
        return;
      }
      case 'depending': return this.depending(s, sc, ctx);
      case 'if': {
        const not = new Map(); // what is not nothing when no condition so far was true
        this.ways([...s.branches.map((b) => ({ body: b.body, check: () => {
          this.nowSure(not);
          // If payment is successful: inside, payment is known to be successful.
          const c = b.cond.k === 'isAlt' && b.cond.e.k === 'name' ? { name: b.cond.e.name, alt: b.cond.alt } : null;
          this.cond(b.cond, sc);
          const tells = sureWhen(b.cond); for (const [k, path] of tells.no) not.set(k, path);
          this.nowSure(tells.yes);
          if (c && b.cond.k === 'cmp') this.narrow.push(c);
          try { this.branch(() => this.block(b.body, sc, ctx)); } finally { if (c && b.cond.k === 'cmp') this.narrow.pop(); }
        } })), { body: s.otherwise, check: () => { this.nowSure(not); if (s.otherwise) this.branch(() => this.block(s.otherwise, sc, ctx)); } }], true);
        return;
      }
      case 'each': {
        const it = this.ex(s.iter, sc);
        const inner = new Scope(sc, 'loop');
        const [a, b] = s.vars;
        if (s.vars.length > 2) {
          this.eachVars(s.vars, it, sc, inner, line);
          this.round(s, () => this.block(s.body, inner, { ...ctx, inLoop: true }), s.vars.map((v) => v.name));
          return;
        }
        let ta = UNKNOWN, tb = UNKNOWN;
        if (it.k === 'set' || it.k === 'queue') ta = it.of ?? UNKNOWN;
        else if (it.k === 'list') { ta = it.of ?? UNKNOWN; if (b && it.of?.k === 'pair') { ta = it.of.a; tb = it.of.b; } else if (b && it.of?.k === 'list') [ta, tb] = partsOf(it.of, 2); }
        else if (it.k === 'map') { ta = it.key ?? UNKNOWN; tb = it.of ?? UNKNOWN; }
        else if (it.k === 'text') ta = T('text');
        else if (known(it) && it.k !== 'optional') this.err('TC305', line, `"For each" goes through a list, a map, or text, but this is ${typeWords(it)}.`);
        if (b && it.k === 'list' && it.of?.k !== 'pair' && it.of?.k !== 'list' && known(it.of)) this.err('TC305', line, `"For each ${a.text} and ${b.text}" needs a map (or a sorted map), but this is ${typeWords(it)}.`);
        s.iterKind = it.k === 'map' ? 'map' : it.k === 'list' && (it.of?.k === 'pair' || (b && it.of?.k === 'list')) ? 'pairs' : it.k === 'list' || it.k === 'text' ? 'list' : 'unknown';
        for (const [v, t] of [[a, ta], [b, tb]]) if (v) { v.py = this.localPy(v.name, sc); v.rules = this.rulesFor(v.name); inner.vars.set(v.name, { kind: 'var', py: v.py, type: t, line }); }
        this.round(s, () => this.block(s.body, inner, { ...ctx, inLoop: true }), s.vars.filter(Boolean).map((v) => v.name));
        return;
      }
      case 'range': {
        for (const e of [s.from, s.to]) { const t = this.ex(e, sc); if (known(t) && t.k !== 'whole') this.err('TC305', line, `"For each … from … to" counts in whole numbers, but this is ${typeWords(t)}.`); }
        const inner = new Scope(sc, 'loop');
        s.v.py = this.localPy(s.v.name, sc);
        s.v.rules = this.rulesFor(s.v.name);
        inner.vars.set(s.v.name, { kind: 'var', py: s.v.py, type: T('whole'), line });
        this.round(s, () => this.block(s.body, inner, { ...ctx, inLoop: true }), [s.v.name]);
        return;
      }
      case 'while': this.round(s, () => { this.cond(s.cond, sc); this.nowSure(sureWhen(s.cond)[s.until ? 'no' : 'yes']); this.block(s.body, sc, { ...ctx, inLoop: true }); }); return;
      case 'times': { const t = this.ex(s.count, sc); if (known(t) && t.k !== 'whole') this.err('TC305', line, `"Repeat … times" needs a whole number, but this is ${typeWords(t)}.`); this.round(s, () => this.block(s.body, sc, { ...ctx, inLoop: true })); return; }
      case 'func': if (s.nested && sc.kind === 'func' && sc.family) { this.innerFunc(s, sc, ctx); return; }
        this.err('TC402', line, 'This must be written at the left edge of the file.'); return;
      case 'leave': case 'skip':
        if (!ctx.inLoop) this.err('TC402', line, `"${s.k === 'leave' ? 'Leave the loop' : 'Skip to the next one'}" only means something inside a loop (For each or Repeat).`);
        return;
      case 'setMany': return this.checkSetMany(s, sc, ctx);
      case 'record': case 'use': case 'test': this.err('TC402', line, 'This must be written at the left edge of the file.'); return;
      case 'never': this.err('TC402', line, 'In Thunder Core, "Never allow" is written at the left edge of the file or inside a record ("A … has:").', 'It then watches the value everywhere it is set.'); return;
      case 'expect': return this.checkExpect(s, sc);
      case 'add': case 'remove': {
        const tt = this.ex(s.target, sc);
        const te = this.ex(s.e, sc);
        this.lvalue(s.target, sc, line);
        s.targetKind = tt.k === 'list' ? 'list' : (numeric(tt) || tt.k === 'money') ? 'number' : (tt.k === 'map' || tt.k === 'set') && s.k === 'remove' ? 'map' : 'unknown';
        if (tt.k === 'queue' && s.k === 'remove') this.err('TC305', line, 'A queue gives up its first or its last item: Remove the first from …, Remove the last from ….');
        if (tt.k === 'queue' && s.k === 'add' && known(tt.of) && known(te) && !compatible(tt.of, te)) this.err('TC303', line, `This queue holds ${typeWords(tt.of)}, so ${typeWords(te)} can't be added to it.`);
        if (known(tt) && tt.k !== 'set' && tt.k !== 'queue' && s.targetKind === 'unknown') this.err('TC305', line, `I can only ${s.k} ${s.k === 'add' ? 'to' : 'from'} a list or a number, but this is ${typeWords(tt)}.`);
        if (s.targetKind === 'number') this.arith(s.k === 'add' ? '+' : '-', tt, te, line);
        if (s.targetKind === 'list' && known(tt.of) && known(te) && !compatible(tt.of, te)) this.err('TC303', line, `This list holds ${typeWords(tt.of)}, so ${typeWords(te)} can't be added to it.`);
        // An empty list learns what it holds from the first thing added to it.
        if (s.k === 'add' && s.targetKind === 'list' && !known(tt.of) && known(te) && s.target.k === 'name' && s.target.ref?.type?.k === 'list') s.target.ref.type = T('list', { of: te });
        this.afterAssign(s, s.target, sc);
        // A list a Never rule watches (a name, or a record's field) is changed on a copy, checked, then kept: a change
        // that breaks the rule is refused and the old list stays, like any other value. Every target does the same.
        if (s.targetKind === 'list' || (s.targetKind === 'map' && s.k === 'remove')) {
          const watched = s.target.k === 'name' ? s.rules?.length > 0
            : s.target.k === 'field' && (this.records.get(s.target.record)?.rulesToCheck ?? []).some((r) => r.subject === s.target.name);
          if (watched && s.targetKind === 'list') s.guard = true;
        }
        return;
      }
      case 'increase': case 'decrease': {
        const tt = this.ex(s.target, sc);
        const te = this.ex(s.e, sc);
        this.lvalue(s.target, sc, line);
        if (known(tt) && !numeric(tt) && tt.k !== 'money') this.err('TC305', line, `Only a number or money can be ${s.k}d, but this is ${typeWords(tt)}.`);
        this.arith(s.k === 'increase' ? '+' : '-', tt, te, line);
        this.afterAssign(s, s.target, sc);
        return;
      }
      case 'sort': case 'reverse': {
        const tt = this.ex(s.target, sc);
        this.notAnInput(s.target, line);
        if (known(tt) && tt.k !== 'list') this.err('TC305', line, `Only a list can be ${s.k === 'sort' ? 'sorted' : 'reversed'}, but this is ${typeWords(tt)}.`);
        if (s.k === 'sort' && s.key) this.keyOfEach(s.key, tt.of ?? UNKNOWN, sc);
        if (s.k === 'sort' && s.by) s.field = this.fieldOfElem(tt.of ?? UNKNOWN, s.by, s.text, line);
        return;
      }
      case 'openFile': {
        if (ctx.inPress) { this.err('TC407', line, 'A file can\'t be opened when a button is pressed: a screen runs in a browser, which has no files.'); return; }
        if (s.lib) { this.openLibrary(s, sc, ctx); return; }
        const t = this.ex(s.path, sc);
        if (known(t) && t.k !== 'text') this.err('TC305', line, 'A file is named with text, for example: Open file "orders.csv" to read as orders:');
        this.loose('TC602', line, 'A file may not be there or may not open, and nothing says what to do then.', 'Add "If this fails:" after this block, with what to do then.');
        const was = sc.get(s.v.name) ?? this.global.vars.get(s.v.name);
        if (was) this.err('TC203', line, `"${s.v.text}" is already the name of something else${was.line ? ` (line ${was.line})` : ''}.`, 'Give the open file a name of its own.');
        const named = s.path.k === 'str' && s.path.parts.every((p) => typeof p === 'string') ? s.path.parts.join('') : null;
        for (const [, f] of this.files) if (named !== null && f.named === named && !f.gone && (f.mode === 'write' || s.mode === 'write')) this.err('TC223', line, `"${named}" is already open here, to ${f.mode} (line ${f.line}).`, 'Close it first, or move this block after that one.');
        const inner = new Scope(sc, 'loop'), entry = { kind: 'file', py: this.localPy(s.v.name, sc), type: T('file', { mode: s.mode }), line };
        s.v.ref = entry;
        inner.vars.set(s.v.name, entry);
        this.files = new Map([...this.files, [entry, { mode: s.mode, own: true, named, line, depth: this.depth, gone: null }]]);
        this.block(s.body, inner, ctx);
        this.files = new Map([...this.files].filter(([e]) => e !== entry));
        return;
      }
      case 'writeTo': {
        const t = this.ex(s.e, sc);
        if (hasSecret(t)) this.err('TC307', line, 'A secret can\'t be written to a file: it would be there for anyone who opens it.', SEND_IT);
        this.openFile(s.f, sc, 'write', line);
        return;
      }
      case 'closeFile': this.openFile(s.f, sc, 'close', line, 'closed'); return;
      case 'unknownVerb': return this.unknownVerb(s, sc);
      case 'do': this.ex(s.e, sc); return;
      case 'tryFail': {
        // A Set that failed changed nothing; a longer statement may have set a name before it failed.
        const before = this.narrowNow();
        this.handled++;
        try { this.stmt(s.stmt, sc, ctx); } finally { this.handled--; }
        const after = this.narrowNow();
        const inner = new Scope(sc, 'handler');
        s.errPy = this.localPy('error', sc);
        inner.vars.set('error', { kind: 'var', py: s.errPy, type: T('text'), line });
        if (s.stmt.k === 'set') this.narrowAs(before);
        this.block(s.handler, inner, ctx);
        if (goesOn(s.handler, this.covered).ends) this.narrowAs(after);
        else this.narrowAs(this.narrowBoth([after, this.narrowNow()], after));
        return;
      }
      default: this.err('TC402', line, `Thunder Core does not support "${s.k}" here yet.`);
    }
  }

  // ------------------------------------------------------------ screens

  inputChanged(e, entry, line) {
    if (entry.kind === 'item') {
      this.err('TC213', line, `"${e.text}" is an item of the list shown on line ${entry.line}, so it can't be changed here.`, 'Change the remembered list it comes from instead (for example: Remove it from the list, then Add the changed one).');
      return;
    }
    this.err('TC213', line, `"${e.text}" is an input of the screen (line ${entry.line}): the screen that shows it gives it, so it can't be changed here.`,
      `To change it on this screen, remember a copy: Remember ${e.text} now starting at ${e.text}, and change that.`);
  }

  /** "opens Home" / "Open Home": the screen must exist, and it must not need inputs (nothing gives them). */
  screenRef(s, line) {
    const target = this.screens.get(s.name);
    if (!target) {
      const near = nearName(s.name, [...this.screens.keys()]);
      this.err('TC212', line, `I don't know a screen called "${s.text}".`, near ? `Did you mean "${this.screens.get(near).text}"?` : this.screens.size ? `The screens: ${[...this.screens.values()].map((x) => x.text).join(', ')}.` : 'Write it: Screen <name>: and what it shows.');
      return null;
    }
    s.py = target.py;
    const needs = target.params.filter((p) => !p.dflt);
    if (needs.length) this.err('TC214', line, `"${target.text}" needs ${needs.map((p) => p.text).join(', ')}, and a screen that is opened is given no inputs.`, `Give ${needs.length === 1 ? 'it' : 'each'} a value to use when it isn't given: Receive ${needs[0].text} (… if not given). Or show it inside this screen: Show ${target.text}: with the inputs under it.`);
    return target;
  }

  checkScreen(s) {
    const sc = new Scope(this.global, 'screen');
    sc.screen = s;
    for (const p of s.params) {
      if (p.dflt) this.ex(p.dflt, this.global, {});
      if (sc.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is received twice.`);
      if (this.global.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is already the name of ${this.global.vars.get(p.name).kind === 'func' ? 'a function' : 'something else'} (line ${this.global.vars.get(p.name).line}).`, 'Receive it under a different name.');
      this.resolveType(p.type, p.line);
      if (p.type && p.dflt && known(p.type) && known(p.dflt.type) && !compatible(p.type, p.dflt.type) && p.dflt.type.k !== 'nothing') this.err('TC303', p.line, `"${p.text}" is ${typeWords(p.type)}, but its default is ${typeWords(p.dflt.type)}.`);
      p.py = pyName(p.name);
      sc.vars.set(p.name, { kind: 'input', py: p.py, type: p.type ?? (p.dflt && known(p.dflt.type) ? p.dflt.type : UNKNOWN), line: p.line });
    }
    for (const r of s.remember) {
      const t = this.ex(r.e, sc);
      this.resolveType(r.type, r.line);
      if (r.type && known(r.type) && known(t) && !compatible(r.type, t) && !(t.k === 'list' && r.type.k === 'list' && !known(t.of))) this.err('TC303', r.line, `"${r.text}" is ${typeWords(r.type)}, but it starts at ${typeWords(t)}.`);
      if (sc.vars.has(r.name)) { this.err('TC203', r.line, `"${r.text}" is already ${sc.vars.get(r.name).kind === 'input' ? 'an input' : 'remembered'} on line ${sc.vars.get(r.name).line}.`, 'Give one of them a different name.'); continue; }
      if (this.global.vars.has(r.name)) { this.err('TC203', r.line, `"${r.text}" is already the name of ${this.global.vars.get(r.name).kind === 'func' ? 'a function' : 'something else'} (line ${this.global.vars.get(r.name).line}).`); continue; }
      r.py = pyName(r.name);
      sc.vars.set(r.name, { kind: 'state', py: r.py, type: r.type ?? t, line: r.line });
    }
    if (s.opened) this.steps(s.opened, sc);
    this.elements(s.body, sc, s);
  }
  /** The steps of a press, or of a screen that opens: they change what the screen remembers. */
  steps(press, sc) {
    const ps = new Scope(sc, 'press');
    const outside = this.sure; this.sure = NONE_SURE;
    this.block(press.body, ps, { inPress: true });
    this.sure = outside;
    press.locals = [...ps.vars.values()].map((v) => v.py);
  }

  elements(els, sc, screen) {
    for (const el of els) {
      const line = el.line;
      switch (el.k) {
        case 'heading': case 'text': this.ex(el.e, sc); break;
        case 'when':
          for (const b of el.branches) { this.cond(b.cond, sc); this.elements(b.body, sc, screen); }
          if (el.otherwise) this.elements(el.otherwise, sc, screen);
          break;
        case 'list': {
          const it = this.ex(el.iter, sc);
          if (known(it) && it.k !== 'list' && it.k !== 'optional') this.err('TC305', line, `"Show a list" goes through a list, but this is ${typeWords(it)}.`);
          const inner = new Scope(sc, 'loop');
          el.v.py = pyName(el.v.name);
          inner.vars.set(el.v.name, { kind: 'item', py: el.v.py, type: it.k === 'list' ? it.of ?? UNKNOWN : UNKNOWN, line });
          this.elements(el.body, inner, screen);
          break;
        }
        case 'row': this.elements(el.body, sc, screen); break;
        case 'textbox': case 'numberbox': case 'datebox': case 'passwordbox': case 'choicebox': {
          this.ex(el.label, sc);
          if (el.options) {
            const of = this.ex(el.options, sc);
            if (known(of) && (of.k !== 'list' || (known(of.of) && of.of.k !== 'text'))) this.err('TC305', line, `A choice is made from a list of text, but this is ${typeWords(of)}.`);
          }
          const v = sc.get(el.target.name);
          if (!v || (v.kind !== 'state' && v.kind !== 'input')) {
            const near = nearName(el.target.name, [...sc.vars.keys()].filter((k) => sc.vars.get(k).kind === 'state'));
            this.err('TC201', line, `A box changes a remembered value, and this screen remembers nothing called "${el.target.text}".`, near ? `Did you mean "${near}"?` : `Add it at the top of the screen: Remember ${el.target.text} starting at ${{ numberbox: '0', datebox: 'today' }[el.k] ?? '""'}.`);
            break;
          }
          if (v.kind === 'input') { this.inputChanged(el.target, v, line); break; }
          el.target.ref = v;
          if (el.k === 'textbox' && known(v.type) && v.type.k !== 'text') this.err('TC305', line, `A text box holds text, but "${el.target.text}" is ${typeWords(v.type)}.`, numeric(v.type) ? `Use a number box: Show a number box … for ${el.target.text}.` : null);
          if (el.k === 'numberbox' && known(v.type) && !numeric(v.type)) this.err('TC305', line, `A number box holds a number, but "${el.target.text}" is ${typeWords(v.type)}.`, v.type.k === 'text' ? `Use a text box: Show a text box … for ${el.target.text}.` : 'Money in a box is not supported yet: remember a number.');
          if ((el.k === 'passwordbox' || el.k === 'choicebox') && known(v.type) && v.type.k !== 'text') this.err('TC305', line, `${el.k === 'choicebox' ? 'A choice' : 'A password box'} holds text, but "${el.target.text}" is ${typeWords(v.type)}.`);
          if (el.k === 'datebox' && known(v.type) && v.type.k !== 'date' && !(v.type.k === 'optional' && v.type.of?.k === 'date')) this.err('TC305', line, `A date box holds a date, but "${el.target.text}" is ${typeWords(v.type)}.`, `Remember it as a date: Remember ${el.target.text} as date, starting at today.`);
          if (!known(v.type)) v.type = T({ numberbox: 'number', datebox: 'date' }[el.k] ?? 'text');
          el.boxKind = v.type.k;
          break;
        }
        case 'button': {
          this.ex(el.label, sc);
          if (el.off) this.cond(el.off, sc);
          if (el.opens) this.screenRef(el.opens, line);
          if (el.press) this.steps(el.press, sc);
          break;
        }
        case 'child': {
          const target = this.screens.get(el.screen.name);
          if (!target) break; // (the parser knew it)
          el.screen.py = target.py;
          if (target === screen) { this.err('TC402', line, `"${screen.text}" can't show itself: it would never finish showing.`); break; }
          const keys = target.params.map((p) => p.name);
          const given = new Map();
          for (const g of el.given) {
            const t = this.ex(g.e, sc);
            const p = target.params.find((x) => x.name === g.name);
            if (!p) {
              const near = nearName(g.name, keys);
              this.err('TC214', g.line, `"${target.text}" has no input called "${g.text}".${near ? ` Did you mean "${near}"?` : ''}`, keys.length ? `Its inputs: ${keys.join(', ')}.` : `"${target.text}" receives no inputs.`);
              continue;
            }
            if (given.has(g.name)) { this.err('TC114', g.line, `"${g.text}" is given twice (also on line ${given.get(g.name).line}).`, 'Give each input once.'); continue; }
            given.set(g.name, g);
            g.py = p.py;
            if (p.type && known(p.type) && known(t) && !compatible(p.type, t)) this.err('TC303', g.line, `"${target.text}" receives ${p.text} as ${typeWords(p.type)}, but ${typeWords(t)} was given.`);
          }
          const missing = target.params.filter((p) => !p.dflt && !given.has(p.name));
          if (missing.length) this.err('TC214', line, `"${target.text}" needs ${missing.map((p) => p.text).join(', ')}, but ${missing.length === 1 ? 'it is' : 'they are'} not given.`, `Write it as a block:\n    Show ${target.text}:\n      ${missing.map((p) => `${p.text}: …`).join('\n      ')}`);
          break;
        }
        default: this.err('TC402', line, `A screen can't show "${el.k}" yet.`);
      }
    }
  }

  /** Check a branch: what is set only there is not offered to a hole elsewhere. */
  branch(check) {
    const before = this.path;
    this.path = [...before, {}];
    try { check(); } finally { this.path = before; }
  }

  /**
   * The name a value has in generated code. Inside a function with inner functions, each function's own names are
   * told apart, because an inner function may also use the outer one's.
   */
  localPy(key, sc) {
    const func = findScope(sc, 'func');
    const base = pyName(key);
    if (!func?.family || !func.func) return base;
    const { owner } = func.family;
    let n = base;
    for (let k = 2; owner.has(n) && owner.get(n) !== func.func; k++) n = `${base}_${k}`;
    owner.set(n, func.func);
    return n;
  }

  /** A "To" block inside another one: checked where it is written, seeing the outer one's names. */
  innerFunc(f, sc, ctx) {
    const outer = findScope(sc, 'func');
    const inner = new Scope(sc, 'func');
    inner.func = f;
    inner.family = outer.family;
    f.gives = [];
    const entry = sc.vars.get(f.name);
    for (const p of f.params) {
      if (p.dflt) {
        const dt = this.ex(p.dflt, this.global, {});
        if (!['num', 'money', 'percent', 'bool', 'nothing', 'neg'].includes(p.dflt.k) && !(p.dflt.k === 'str' && p.dflt.parts.every((x) => typeof x === 'string'))) this.err('TC404', p.line, `The default for "${p.text}" must be a fixed value: a number, money, a percent, text, yes/no, or nothing.`);
        else if (p.type && known(p.type) && known(dt) && !compatible(p.type, dt) && dt.k !== 'nothing') this.err('TC303', p.line, `"${p.text}" is ${typeWords(p.type)}, but its default is ${typeWords(dt)}.`);
      }
      if (inner.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is received twice.`);
      if (this.global.vars.has(p.name)) this.err('TC203', p.line, `"${p.text}" is already the name of ${this.global.vars.get(p.name).kind === 'func' ? 'a function' : 'something else'} (line ${this.global.vars.get(p.name).line}).`, 'Receive it under a different name.');
      this.resolveType(p.type, p.line, !p.dflt);
      p.py = this.localPy(p.name, inner);
      p.rules = this.rulesFor(p.name);
      inner.vars.set(p.name, { kind: 'param', py: p.py, type: p.type ?? UNKNOWN, line: p.line });
    }
    this.ownFrame(f, inner, () => this.block(f.body, inner, { ...ctx, inFunc: true, inLoop: false })); // (it may run later, when what is known here has changed)
    this.fieldsMayChange();
    const ts = f.gives;
    f.ret = ts.length && ts.every(known) && ts.every((t) => sameKind(t, ts[0])) ? (ts.some((t) => t.k === 'number') ? T('number') : ts[0]) : UNKNOWN;
    if (entry) entry.ret = f.ret;
  }

  /** Set a, b to b, a (a value for each) or Set a, b to pair (the items of one list). */
  checkSetMany(s, sc, ctx) {
    let ts;
    if (s.values.length === 1) {
      const t = this.ex(s.values[0], sc);
      if (known(t) && t.k !== 'list') this.err('TC305', s.line, `"Set" with several names takes one value for each, or a list that holds them, but this is ${typeWords(t)}.`);
      ts = t.k === 'list' ? partsOf(t, s.targets.length) : s.targets.map(() => UNKNOWN);
    } else ts = s.values.map((v) => this.ex(v, sc));
    // Each is then set as on a line of its own.
    s.sets = s.targets.map((target, i) => ({ k: 'set', target, e: { k: 'hole', type: ts[i], line: s.line }, line: s.line }));
    for (const one of s.sets) this.checkSet(one, sc, ctx);
  }
  /** For each a, b, c in rows: the names that get each row's items. */
  eachVars(vars, it, sc, inner, line) {
    if (known(it) && it.k !== 'list' && it.k !== 'set' && it.k !== 'queue') this.err('TC305', line, `"For each" with ${vars.length} names goes through a list of lists, but this is ${typeWords(it)}.`);
    const ts = it.of?.k === 'list' ? partsOf(it.of, vars.length) : vars.map(() => UNKNOWN);
    vars.forEach((v, i) => { v.py = this.localPy(v.name, sc); v.rules = this.rulesFor(v.name); inner.vars.set(v.name, { kind: 'var', py: v.py, type: ts[i], line }); });
  }
  /** The value a list is sorted by, worked out from each item ("it", or one of its fields). */
  keyOfEach(e, of, sc) {
    this.elem.push({ type: of });
    try { return this.ex(e, sc); } finally { this.elem.pop(); }
  }
  /**
   * A value made from each item: x * 2 for each x in xs where x > 1, x > 3 for any x in xs. Its names are its own.
   */
  comp(e, sc) {
    const outside = this.inComp; this.inComp = true;
    try { return this.compOf(e, sc); } finally { this.inComp = outside; }
  }
  compOf(e, sc) {
    let at = sc;
    const own = [];
    for (const c of e.clauses) {
      const it = this.ex(c.iter, at);
      const inner = new Scope(at, 'loop');
      if (known(it) && !['list', 'map', 'set', 'queue', 'text', 'optional'].includes(it.k)) this.err('TC305', e.line, `"for ${e.mode}" goes through a list, a set, a map, or text, but this is ${typeWords(it)}.`);
      if (c.vars.length === 1) {
        const v = c.vars[0];
        v.py = pyName(v.name);
        inner.vars.set(v.name, { kind: 'var', py: v.py, type: (it.k === 'map' ? it.key : it.k === 'text' ? T('text') : it.of) ?? UNKNOWN, line: e.line });
      } else {
        const ts = it.k === 'map' && c.vars.length === 2 ? [it.key ?? UNKNOWN, it.of ?? UNKNOWN] : it.of?.k === 'pair' ? [it.of.a, it.of.b] : it.of?.k === 'list' ? partsOf(it.of, c.vars.length) : c.vars.map(() => UNKNOWN);
        c.iterKind = it.k === 'map' ? 'map' : it.k === 'list' ? 'pairs' : 'unknown';
        c.vars.forEach((v, i) => { v.py = pyName(v.name); inner.vars.set(v.name, { kind: 'var', py: v.py, type: ts[i] ?? UNKNOWN, line: e.line }); });
      }
      for (const v of c.vars) { v.entry = inner.vars.get(v.name); own.push(v.entry); if (this.global.vars.has(v.name)) this.err('TC203', e.line, `"${v.text}" is already the name of something else (line ${this.global.vars.get(v.name).line}).`, 'Give the item a different name.'); }
      at = inner;
      if (c.cond) this.cond(c.cond, at);
    }
    e.own = own;
    if (e.mode !== 'each') { this.cond(e.item, at); return T('bool'); }
    return T('list', { of: this.ex(e.item, at) });
  }

  /** A built-in written in words that every target runs the same way (items 2 to 4 of xs, xs reversed, 2 ** 10, …). */
  fn(e, sc, o) {
    const line = e.line;
    const ts = e.args.map((a) => this.ex(a, sc, o));
    const bad = (t, words) => this.err('TC305', line, `${words}, but this is ${typeWords(t)}.`);
    const whole = (t, what) => { if (known(t) && t.k !== 'whole') bad(t, `${what} a whole number`); };
    const listy = (t, what, kinds = ['list', 'text']) => { if (known(t) && t.k !== 'optional' && !kinds.includes(t.k)) bad(t, what); };
    const itemOf = (t) => (t.k === 'text' ? T('text') : t.k === 'map' ? t.key ?? UNKNOWN : t.of ?? UNKNOWN);
    const same = (t) => (t.k === 'list' ? T('list', { of: t.of ?? UNKNOWN }) : t.k === 'text' ? t : UNKNOWN);
    const changes = (arg) => { const before = this.d.length; this.lvalue(arg.k === 'paren' ? arg.e : arg, sc, line); if (this.d.length > before && this.d[this.d.length - 1].code === 'TC305') this.d[this.d.length - 1].message = 'Items can only be taken from, or put into, a list that has a name, a field, or an entry.'; };
    switch (e.fn) {
      case 'slice': whole(ts[0], '"items … to … of" starts at'); if (ts[1].k !== 'nothing') whole(ts[1], '"items … to … of" ends at'); listy(ts[2], '"items … to … of" takes part of a list or text'); return same(ts[2]);
      case 'firstOf': case 'lastOf': whole(ts[0], `"the ${e.fn === 'firstOf' ? 'first' : 'last'} … of" takes`); listy(ts[1], `"the ${e.fn === 'firstOf' ? 'first' : 'last'} … of" takes part of a list or text`); return same(ts[1]);
      case 'reversed': listy(ts[0], 'Only a list or text can be reversed', ['list', 'text', 'queue']); return ts[0].k === 'queue' ? T('list', { of: ts[0].of ?? UNKNOWN }) : same(ts[0]);
      case 'numbered': whole(ts[1], '"numbered from" starts at'); listy(ts[0], '"numbered" goes through a list or text', ['list', 'text', 'set', 'map', 'queue']); return T('list', { of: T('list', { of: UNKNOWN, each: [T('whole'), itemOf(ts[0])] }) });
      case 'paired': for (const t of ts) listy(t, '"paired with" puts two lists side by side', ['list', 'text', 'set', 'map', 'queue']); return T('list', { of: T('list', { of: UNKNOWN, each: [itemOf(ts[0]), itemOf(ts[1])] }) });
      case 'counted': for (const t of ts.slice(0, 3)) whole(t, '"from … to" counts in whole numbers; it needs'); return T('list', { of: T('whole') });
      case 'takeFirst': case 'takeLast': case 'takeSmallest': case 'takeLargest': if (ts[0].k === 'queue' && e.fn !== 'takeFirst' && e.fn !== 'takeLast') bad(ts[0], 'A queue gives its first or its last item (the first taken from …, the last taken from …)'); listy(ts[0], 'An item can only be taken from a list', ['list', 'set', 'queue']); changes(e.args[0]); return itemOf(ts[0]);
      case 'takeAt': listy(ts[1], 'An item can only be taken from a list or a map', ['list', 'map']); if (ts[1].k === 'list') whole(ts[0], 'A position in a list is'); changes(e.args[1]); return ts[1].of ?? UNKNOWN;
      case 'insertAt': listy(ts[0], 'An item can only be inserted into a list', ['list']); whole(ts[1], 'A position in a list is'); changes(e.args[0]); if (ts[0].k === 'list' && known(ts[0].of) && known(ts[2]) && !compatible(ts[0].of, ts[2])) this.err('TC303', line, `This list holds ${typeWords(ts[0].of)}, so ${typeWords(ts[2])} can't be inserted into it.`); return T('nothing');
      // A list in heap order, the binary search, and counting every item in one pass.
      case 'heapAdd': listy(ts[0], 'Heap order is kept in a list', ['list']); changes(e.args[0]); if (ts[0].k === 'list' && known(ts[0].of) && known(ts[1]) && !compatible(ts[0].of, ts[1])) this.err('TC303', line, `This list holds ${typeWords(ts[0].of)}, so ${typeWords(ts[1])} can't be added to it.`); return T('nothing');
      case 'heapOrder': listy(ts[0], 'Heap order is kept in a list', ['list']); changes(e.args[0]); return T('nothing');
      case 'takeHeap': case 'takeHeapAfter': case 'takeHeapBefore': listy(ts[0], 'Heap order is kept in a list', ['list']); changes(e.args[0]); return e.fn === 'takeHeap' || (known(ts[1]) && known(itemOf(ts[0])) && compatible(itemOf(ts[0]), ts[1])) ? itemOf(ts[0]) : UNKNOWN;
      case 'countBelow': case 'countAtMost': listy(ts[1], `"count ${e.fn === 'countBelow' ? 'below' : 'at most'} … in sorted" searches a list`, ['list']); return T('whole');
      case 'countEach': listy(ts[0], '"the count of each item in" counts in a list or text'); return T('map', { key: itemOf(ts[0]), of: T('whole') });
      case 'positionOf': listy(ts[1], '"the position of … in" looks in a list or text', ['list', 'text', 'queue']); return T('whole');
      case 'countIn': listy(ts[1], '"the count of … in" counts in a list or text', ['list', 'text', 'queue']); return T('whole');
      // A queue: quick at both ends.
      case 'queueOf': listy(ts[0], 'A queue is made from a list', ['list', 'text', 'set', 'map', 'queue']); return T('queue', { of: itemOf(ts[0]) });
      case 'addFront': if (known(ts[0]) && ts[0].k !== 'optional' && ts[0].k !== 'queue') this.err('TC305', line, `Only a queue takes an item at its front, but this is ${typeWords(ts[0])}.`, ts[0].k === 'list' ? 'For a list: Insert x at 1 in the list (every item moves one place back). Or make it a queue: a queue of the list.' : null); changes(e.args[0]); if (ts[0].k === 'queue' && known(ts[0].of) && known(ts[1]) && !compatible(ts[0].of, ts[1])) this.err('TC303', line, `This queue holds ${typeWords(ts[0].of)}, so ${typeWords(ts[1])} can't be added to it.`); return T('nothing');
      case 'setOf': listy(ts[0], 'A set is made from a list', ['list', 'text', 'set', 'map', 'queue']); return T('set', { of: itemOf(ts[0]) });
      case 'mapFrom': listy(ts[0], 'A map is made from a list of pairs: (key, value)', ['list', 'map']); return ts[0].k === 'map' ? ts[0] : T('map', { key: UNKNOWN, of: UNKNOWN });
      case 'mapOf': {
        const one = (from) => { const xs = ts.filter((_, i) => i % 2 === from); const k = xs.find(known); return k && xs.every((x) => known(x) && sameKind(x, k)) ? k : UNKNOWN; };
        return T('map', { key: one(0), of: one(1) });
      }
      case 'power': {
        for (const t of ts) if (known(t) && !numeric(t)) bad(t, '"**" raises a number to a power');
        whole(ts[1], 'The power is');
        // (A negative power gives a decimal, so only a power written out, or one that cannot be negative, is whole.)
        return ts[0].k === 'whole' && e.args[1].k === 'num' ? T('whole') : UNKNOWN;
      }
      case 'bitAnd': case 'bitOr': case 'bitXor': for (const t of ts) whole(t, '"bits and", "bits or", and "bits xor" work on'); return T('whole');
      case 'shiftLeft': case 'shiftRight': for (const t of ts) whole(t, '"shifted … by" works on'); return T('whole');
      case 'isDigit': case 'isLetter': listy(ts[0], `"is a ${e.fn === 'isDigit' ? 'digit' : 'letter'}" asks about text`, ['text']); return T('bool');
      case 'indexIn': return T('whole');
      case 'wholePart': if (known(ts[0]) && !numeric(ts[0])) bad(ts[0], '"the whole part of" needs a number'); return T('whole');
      case 'movedDate': {
        const step = e.args[1].parts[0], way = e.args[2].parts[0];
        whole(ts[0], `"${step}s ${way}" moves by`);
        if (known(ts[3]) && ts[3].k !== 'date' && ts[3].k !== 'optional') bad(ts[3], `"${step}s ${way}" needs a date`);
        return T('date');
      }
      case 'daysFrom': for (const t of ts) if (known(t) && t.k !== 'date' && t.k !== 'optional') bad(t, '"days from … to …" needs two dates'); return T('whole');
      case 'sameOne':
        // x is the same list as y: both are lists (the very same one, or not).
        if (e.kind === 'list') for (const t of ts) if (known(t) && t.k !== 'optional' && t.k !== 'list') bad(t, '"is the same list as" asks about two lists');
        return T('bool');
      case 'copyOf': case 'fullCopyOf': return ts[0];
      case 'exp': if (known(ts[0]) && !numeric(ts[0])) bad(ts[0], '"e to the power of" needs a number'); this.info.usesDecimal = true; return T('number');
      case 'infinity': return T('number');
      default: return UNKNOWN;
    }
  }

  checkSet(s, sc, ctx) {
    const line = s.line;
    const before = this.d.length;
    const tv = s.e.k === 'hole' ? s.e.type : this.ex(s.e, sc);
    const troubled = this.d.length > before || this.troubled(s.e);
    const tgt = s.target;
    if (tgt.k === 'name') {
      this.forget(new Set([tgt.name]));
      const g = this.global.vars.get(tgt.name);
      if (g && g.kind === 'store') { this.err('TC205', line, `"${tgt.text}" is a stored list (line ${g.line}): change its items, don't replace it.`, `Use Add … to ${tgt.text}, Remove … from ${tgt.text}, or Set ${tgt.text} at <position> to ….`); return; }
      if (g && g.kind === 'const') { this.err('TC205', line, `"${tgt.text}" is kept at a fixed value (line ${g.line}), so it can't be set.`, 'Use a different name for a value that changes, or change the Keep line.'); return; }
      if (g && g.kind !== 'const') { this.err('TC203', line, `"${tgt.text}" is already the name of ${g.kind === 'func' ? 'a function' : g.kind === 'record' ? 'a record' : 'a module'} (line ${g.line}).`, 'Give this value a different name.'); return; }
      const cur = sc.get(tgt.name);
      if (cur?.type?.k === 'file') { this.err('TC203', line, `"${tgt.text}" is an open file (line ${cur.line}), so it can't be set to something else.`, 'Use another name.'); return; }
      if (cur && (cur.kind === 'input' || cur.kind === 'item')) { this.inputChanged(tgt, cur, line); return; }
      if (cur && cur.kind !== 'subject') {
        if (cur.kind === 'param' && cur.type && known(cur.type) && known(tv) && !compatible(cur.type, tv)) this.err('TC303', line, `"${tgt.text}" is ${typeWords(cur.type)}, so it can't be set to ${typeWords(tv)}.`);
        else if (known(cur.type) && known(tv) && !compatible(cur.type, tv)) this.err('TC303', line, `"${tgt.text}" was ${typeWords(cur.type)} (line ${cur.line}); now it is set to ${typeWords(tv)}. A name keeps one kind of value.`, 'Use a new name for the new kind of value.');
        else if (!known(cur.type) && known(tv) && !cur.none) { cur.type = tv; cur.guessed = true; } // (it may still hold something else where this Set is not reached)
        else if (cur.type?.k === 'whole' && tv.k === 'number') cur.type = tv;
        if (troubled && !known(tv)) cur.troubled = true;
        if (cur.path) cur.path = cur.path.filter((b, i) => b === this.path[i]); // set in other branches too: there from where they part
        tgt.ref = cur; tgt.type = cur.type;
      } else {
        // A new name lives in the nearest function, test, or main program (not only in a loop or a branch).
        let home = sc;
        while (home.kind === 'loop' || home.kind === 'handler') home = home.parent;
        // (Set to nothing first: what it will hold is not known yet, so nothing is claimed about it.)
        const none = tv.k === 'nothing' && this.setAgain(home, s, tgt.name);
        const entry = { kind: 'var', py: this.localPy(tgt.name, home), none, type: none ? UNKNOWN : tv, line, path: this.path, troubled };
        home.vars.set(tgt.name, entry);
        tgt.ref = entry; tgt.type = tv;
      }
    } else {
      const tt = this.ex(tgt, sc);
      if (tgt.k === 'field' && tgt.name === 'which' && tgt.obj.type?.k === 'record' && this.records.get(tgt.obj.type.name)?.altMap) this.err('TC205', line, `Which alternative a ${tgt.obj.type.text ?? 'value'} is can't be changed.`, 'Build a new one instead: Set payment to a declined Payment with ….');
      this.lvalue(tgt, sc, line);
      if (tgt.k === 'field') this.fieldsMayChange(tgt.name);
      if (known(tt) && known(tv) && !compatible(tt, tv)) this.err('TC303', line, `${tgt.k === 'field' ? `The field "${tgt.text}"` : 'This entry'} holds ${typeWords(tt)}, so it can't be set to ${typeWords(tv)}.`);
    }
    this.afterAssign(s, tgt, sc);
  }
  /** Is this name set somewhere else too, in the block (function, test, or main program) that holds it? */
  setAgain(home, first, name) {
    const seen = new Set();
    const visit = (v) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return false;
      seen.add(v);
      if (Array.isArray(v)) return v.some(visit);
      if (v.k === 'set' && v !== first && v.target.k === 'name' && v.target.name === name) return true;
      if (v.k === 'setMany' && !v.sets?.includes(first) && v.targets.some((t) => t.k === 'name' && t.name === name)) return true;
      return [v.body, v.branches, v.otherwise, v.handler, v.stmt].some(visit);
    };
    return visit(home.func ? home.func.body : home.kind === 'test' ? this.p.body.filter((x) => x.k === 'test') : this.p.body.filter((x) => x.k !== 'func' && x.k !== 'test'));
  }
  /** A screen's input, or an item of a list it shows, can't be changed there (TC213). True when that was said. */
  notAnInput(e, line) {
    let root = e;
    while (root.k === 'field' || root.k === 'at' || root.k === 'paren') root = root.obj ?? root.e;
    if (root.k !== 'name' || (root.ref?.kind !== 'input' && root.ref?.kind !== 'item')) return false;
    this.inputChanged(root, root.ref, line);
    return true;
  }
  lvalue(e, sc, line) {
    if (this.notAnInput(e, line)) return;
    if (e.k === 'name') {
      if (e.ref?.kind === 'const') this.err('TC205', line, `"${e.text}" is kept at a fixed value, so it can't be changed.`);
    } else if (e.k === 'field' || e.k === 'at') {
      if (e.obj.k === 'name' && e.obj.ref?.kind === 'const') this.err('TC205', line, `"${e.obj.text}" is kept at a fixed value, so it can't be changed.`);
    } else this.err('TC305', line, 'Only a name, a field, or an entry can be changed here.');
  }
  // Never rules on a name are checked right after it is set (the check names the line where it was set).
  afterAssign(s, tgt, sc) {
    if (tgt.k === 'name') s.rules = this.rulesFor(tgt.name);
    // Set to a value that is there: it is not nothing now.
    if (s.k === 'set' && s.e.type && known(s.e.type) && !['optional', 'nothing'].includes(s.e.type.k)) { const path = pathOf(tgt); if (path) this.nowSure(new Map([[path.join('\0'), path]])); }
  }

  checkExpect(s, sc) {
    const line = s.line;
    if (s.mode === 'true') { this.cond(s.e, sc); return; }
    if (s.mode === 'fail') { this.ex(s.e, sc); if (s.msg) this.ex(s.msg, sc); return; }
    const ta = this.ex(s.e, sc);
    if (hasSecret(ta)) { this.err('TC307', line, 'A test can\'t expect a secret to be a value: a failing test shows both sides.', 'Expect key is "…" checks it without showing it.'); return; }
    if (s.mode === 'cmp') { this.ex(s.want, sc); return; }
    const c = s.check;
    // The hole stands for the already checked subject. A predicate (identity, a digit,
    // a letter, or a data alternative's tag) must test that subject in its usual place.
    const holes = [];
    walkExpr(c, (e) => { if (e.k === 'hole') { e.type = ta; holes.push(e); } });
    this.ex(c, sc);
    const inner = c.k === 'not' ? c.e : c;
    if (inner.k === 'fn' || (inner.k === 'cmp' && inner.l.k === 'field')) {
      Object.assign(holes[0], s.e);
      s.e = c;
      s.mode = 'true';
      delete s.check;
    }
  }

  unknownVerb(s, sc) {
    const verb = s.verb.toLowerCase();
    const t = s.object ? this.exQuiet(s.object, sc) : UNKNOWN;
    const funcs = [...this.funcs.values()].map((f) => f.name);
    const guess = closest(verb, [...funcs, ...STATEMENT_WORDS]);
    if (t.k === 'list') this.err('TC401', s.line, `I don't know how to '${verb}' a list yet. Supported: ${LIST_ACTIONS.join(', ')}.`, guess ? `Did you mean "${guess}"?` : 'You can also write a "To" block that does it.');
    else this.err('TC401', s.line, `I don't know how to '${verb}' yet.`, guess ? `Did you mean "${guess}"?` : `A line starts with one of: ${STATEMENT_WORDS.join(', ')}, or the name of a "To" block.`);
  }
  exQuiet(e, sc) { const n = this.d.length; try { return this.ex(e, sc); } finally { this.d.length = n; } }

  cond(e, sc) {
    const t = this.ex(e, sc);
    if (known(t) && t.k !== 'bool') this.err('TC304', e.line, `A condition must be yes or no, but this is ${typeWords(t)}.`, t.k === 'list' || t.k === 'text' ? 'Did you mean "is empty" or "is not empty"?' : 'Compare it with something, for example: is at least 10.');
  }

  // ------------------------------------------------------------ expressions
  ex(e, sc, o = {}) {
    const parent = this.exParent;
    this.exParent = e;
    const before = this.d.length;
    let t;
    try { t = this.ex1(e, sc, o) ?? UNKNOWN; } finally { this.exParent = parent; }
    // A Java, Maven, Go, or Rust library by its name alone is no value: what is used is one of its functions or constants.
    if (['java', 'maven', 'go', 'rust', 'cargo'].includes(e.k === 'name' ? e.ref?.ecosystem : null) && !(parent?.k === 'dot' && parent.obj === e)) {
      this.err('TC402', e.line, `"${e.text}" names a library. Use one of its functions with parentheses, or one of its constants: ${e.text}.<name>.`);
    }
    if (t.k === 'optional' && this.sure.size) { const path = pathOf(e); if (path && this.sure.has(path.join('\0'))) t = t.of; }
    if (this.sure.size && (e.k === 'call' || e.k === 'callValue')) this.fieldsMayChange();
    e.type = t;
    // Said once: when a secret was refused in here (TC307), "… but this is a secret" from the same line adds nothing.
    const mine = this.d.slice(before);
    if (mine.some((d) => d.code === 'TC307')) {
      this.d.splice(before, mine.length, ...mine.filter((d) => d.code === 'TC307' || !/this is a secret\b/.test(d.message)));
    }
    // A secret goes only where its value can't show: sent with a call, compared with "is", kept in a list, given to
    // a function. Text, sums, and conversions say why themselves; anything else that would reshape it is refused here.
    if (parent && hasSecret(t) && !SECRET_PARENTS.has(parent.k)) {
      this.err('TC307', e.line ?? parent.line, `A secret can't be used${parent.word ? ` with "${parent.word}"` : ' here'}: what it makes could show the secret.`, SEND_IT);
    }
    return t;
  }

  ex1(e, sc, o) {
    const line = e.line;
    switch (e.k) {
      case 'num': if (!e.whole) this.info.usesDecimal = true; return T(e.whole ? 'whole' : 'number');
      case 'money': return T('money');
      case 'percent': this.info.usesDecimal = true; return T('number');
      case 'str':
        for (const p of e.parts) {
          if (typeof p !== 'string' && hasSecret(this.ex(p.e, sc, o))) this.err('TC307', line, `A secret can't be put into text ("{${p.source ?? '…'}}"): the text could be said, saved, or sent.`, SEND_IT);
        }
        return T('text');
      // the secret "PAYMENT_KEY": read from the environment while the program runs (on Python, TypeScript, the engine).
      case 'secret': (this.info.secrets ??= []).includes(e.name) || this.info.secrets.push(e.name); return T('secret');
      case 'bool': return T('bool');
      case 'nothing': return T('nothing');
      case 'hole': return e.type ?? UNKNOWN;
      case 'draftHole': return this.draftHole(e, sc);
      case 'callEndpoint': return this.callEndpoint(e, sc, o);
      case 'httpCall': {
        this.loose('TC602', line, 'A call to another service can fail, and nothing says what to do then.', 'Add "If this fails:" under this step, with what to do then.');
        this.info.usesHttp = true;
        const ut = this.ex(e.url, sc, o);
        if (known(ut) && ut.k !== 'text') this.err('TC305', line, `The address to call is text ("https://…"), but this is ${typeWords(ut)}.`);
        if (e.using) {
          const st = this.ex(e.using.value, sc, o);
          if (known(st) && st.k !== 'secret') this.err('TC305', line, `"using" sends a secret with the call, but this is ${typeWords(st)}.`, 'Read it as a secret first: Set key to the secret "PAYMENT_KEY".');
          if (e.using.header != null && !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(e.using.header)) this.err('TC305', line, `"${e.using.header}" can't be the name of a header: use letters, digits, and - (like X-Api-Key).`);
        }
        if (e.body) {
          if (hasSecret(this.ex(e.body, sc, o))) this.err('TC307', line, 'A secret can\'t be sent as the data of a call: the service could keep it, or show it.', 'Send it as the sign-in: … using key (or using key in header "X-Api-Key").');
          if (e.method === 'GET') this.err('TC112', line, 'A call with GET sends no value, so it can\'t have "with".', 'Put it in the address (GET "https://…?name={name}"), or send it with POST, PUT, or PATCH.');
        }
        if (!e.as) return T('text');
        this.resolveType(e.as, line);
        const rec = e.as.k === 'record' ? this.records.get(e.as.name) : e.as.k === 'list' && e.as.of?.k === 'record' ? this.records.get(e.as.of.name) : null;
        const plain = (t) => t && (['whole', 'number', 'money', 'text', 'bool', 'date'].includes(t.k) || (t.k === 'optional' && plain(t.of)));
        if (!rec) { this.err('TC306', line, `An answer is read as a record or a list of records, for example: as Rate, as list of Rate.`, 'Without "as", the answer is its text.'); return UNKNOWN; }
        // A field may be another record, or a list: each is read the same way, as deep as the records go.
        const parts = new Map();
        const why = (r, via) => {
          if (via.includes(r)) return `An answer can't be read as ${rec.text} yet: ${aOrAn(r.text)} ${r.text} can hold another ${r.text}, with no end.`;
          parts.set(r.name, r);
          for (const f of r.fields) {
            let t = f.type; while (t && (t.k === 'list' || t.k === 'optional')) t = t.of;
            const said = t?.k === 'record' && this.records.get(t.name) ? why(this.records.get(t.name), [...via, r]) : plain(t) ? null
              : `An answer can't be read as ${rec.text} yet: ${r === rec ? 'its' : `${aOrAn(r.text)} ${r.text}'s`} field "${f.text}" is not a plain value, a record, or a list of them.`;
            if (said) return said;
          }
          return null;
        };
        const said = why(rec, []);
        if (said) { this.err('TC306', line, said); return UNKNOWN; }
        e.record = rec; e.parts = parts;
        return e.as;
      }
      case 'isAlt': {
        const before = this.d.length;
        const t = this.ex(e.e, sc, o);
        const r = t.k === 'record' ? this.records.get(t.name) : null;
        if (!r?.altMap) {
          if (known(t)) this.err('TC305', line, `"is ${e.text}" asks which alternative a value is, but this is ${typeWords(t)}, not a data type with alternatives.`);
          else if (this.d.length === before && !this.troubled(e.e)) this.kindNotKnown(e.e, e.text, [e.alt], line);
          return T('bool');
        }
        if (!r.altMap.has(e.alt)) { this.err('TC217', line, `${aOrAn(r.text, true)} ${r.text} is ${this.altList(r)}; "${e.text}" isn't one of them.`); return T('bool'); }
        const neg = e.neg;
        Object.assign(e, this.altTest(e.e, r, e.alt, false, line));
        return T('bool');
      }
      case 'date':
        if (!PyDate.parse(e.text)) this.err('TC305', line, `"${e.text}" is not a date.`, e.hole ? 'A date written with date "…" is fixed. To make one from a value, put the text in parentheses: ("2026-01-{day}" as date).' : 'Write it as YYYY-MM-DD, a day that is in the calendar: date "2026-11-27".');
        return T('date');
      case 'today': return T('date');
      case 'paren': return this.ex(e.e, sc, o);
      case 'fn': return this.fn(e, sc, o);
      case 'comp': return this.comp(e, sc);
      case 'when': {
        this.cond(e.cond, sc);
        const before = this.sure, tells = sureWhen(e.cond), given = (x, paths) => { this.nowSure(paths); const t = this.ex(x, sc, o); this.sure = before; return t; };
        const a = given(e.a, tells.yes), b = given(e.b, tells.no);
        if (a.k === 'nothing' && known(b) && b.k !== 'nothing') return b.k === 'optional' ? b : T('optional', { of: b });
        if (b.k === 'nothing' && known(a) && a.k !== 'nothing') return a.k === 'optional' ? a : T('optional', { of: a });
        if (!known(a) || !known(b)) return UNKNOWN;
        if (!compatible(a, b)) this.err('TC303', line, `"when … otherwise" gives one of two values of the same kind, but these are ${typeWords(a)} and ${typeWords(b)}.`);
        return a.k === 'list' && !known(a.of) ? b : a.k === 'whole' && b.k === 'number' ? b : a;
      }
      case 'sortedKey': {
        const lt = this.ex(e.list, sc, o);
        if (known(lt) && !['list', 'set', 'map', 'text', 'queue'].includes(lt.k)) this.err('TC305', line, `Only a list can be sorted this way, but this is ${typeWords(lt)}.`);
        const of = (lt.k === 'map' ? lt.key : lt.k === 'text' ? T('text') : lt.of) ?? UNKNOWN;
        this.keyOfEach(e.cond, of, sc);
        return T('list', { of });
      }
      case 'list': {
        if (!e.items) return T('map', { key: UNKNOWN, of: UNKNOWN });
        const ts = e.items.map((x) => this.ex(x, sc, o));
        if (e.of) { this.resolveType(e.of, line); return T('list', { of: e.of }); }
        // (3, "a"): each item of its own kind, known by its position.
        if (e.group) { const k0 = ts[0]; return T('list', { of: ts.length && k0.k !== 'nothing' && ts.every((x) => known(x) && sameKind(x, k0) && compatible(x, k0)) ? k0 : UNKNOWN, each: ts }); }
        // [nothing] * 5: places to fill in later.
        if (ts.length && ts.every((x) => x.k === 'nothing')) return T('list', { of: UNKNOWN });
        const kt = ts.find(known);
        if (kt && ts.some((x) => known(x) && !compatible(x, kt))) this.err('TC303', line, 'All items in a list should be the same kind of value.', `This list mixes ${[...new Set(ts.filter(known).map(typeWords))].join(' and ')}.`);
        return T('list', { of: kt ?? UNKNOWN });
      }
      case 'map': return T('map', { key: UNKNOWN, of: UNKNOWN });
      case 'name': return this.name(e, sc, o);
      case 'call': return this.call(e, sc, o);
      case 'funcValue': return this.funcValue(e, sc);
      case 'callValue': return this.callValue(e, sc, o);
      case 'new': return this.newRecord(e, sc, o);
      case 'field': {
        const ot = this.ex(e.obj, sc, o);
        const r = ot.k === 'record' ? this.records.get(ot.name) : null;
        if (r) e.record = r.name;
        if (r?.altMap && e.name !== 'which' && r.fieldMap.has(e.name)) {
          // A field one alternative has: only where that alternative is known.
          const alt = this.narrowed(e.obj);
          const a = alt ? r.altMap.get(alt) : null;
          const owners = [...r.altMap.values()].filter((x) => x.fieldMap.has(e.name));
          const f = a?.fieldMap.get(e.name);
          e.py = r.fieldMap.get(e.name).py; e.static = true;
          if (f) return f.type;
          const who = owners.map((x) => x.text.toLowerCase()).join(' or ');
          if (a) this.err('TC216', line, `A ${a.text.toLowerCase()} ${r.text} has no ${e.text}; only a ${who} one does.`, `Fields of a ${a.text.toLowerCase()} ${r.text}: ${[...a.fieldMap.keys()].join(', ') || 'none'}.`);
          else this.err('TC216', line, `Only a ${who} ${r.text} has ${/^[aeiou]/i.test(e.text) ? 'an' : 'a'} ${e.text}, and here it could be any of them.`, e.obj.k === 'name'
            ? `Check which it is first: put this under "Depending on ${e.obj.text}:" in the ${owners[0]?.text ?? ''} case, or under "If ${e.obj.text} is ${owners[0]?.text.toLowerCase() ?? ''}:".`
            : `Set it to a name first, then check which it is with "Depending on …:".`);
          return UNKNOWN;
        }
        if (r) {
          const f = r.fieldMap.get(e.name);
          if (!f) { const g = closest(e.name, [...r.fieldMap.keys()]); this.err('TC206', line, `${aOrAn(r.text, true)} ${r.text} has no field "${e.text}".`, g ? `Did you mean "${g}"? Fields: ${[...r.fieldMap.keys()].join(', ')}.` : `Fields: ${[...r.fieldMap.keys()].join(', ')}.`); return UNKNOWN; }
          e.py = f.py; e.static = true;
          return f.type;
        }
        if (ot.k === 'date' && ['day', 'month', 'year', 'weekday'].includes(e.name)) return T(e.name === 'weekday' ? 'text' : 'whole');
        if (ot.k === 'date') { this.err('TC206', line, `A date has no field "${e.text}".`, 'A date has a day, a month, a year, and a weekday (the word, such as "Monday").'); return UNKNOWN; }
        if (ot.k === 'optional') this.loose('TC601', line, `${sayIt(e.obj)} may be nothing, and nothing has no ${e.text}.`, MAYBE_HINT);
        if (known(ot) && ot.k !== 'map' && ot.k !== 'optional') { this.err('TC305', line, `"'s ${e.text}" reads a field of a record, but this is ${typeWords(ot)}.`); return UNKNOWN; }
        return UNKNOWN;
      }
      case 'at': {
        // grid at r at c, unless r is known to hold entries (a list, a map, a text): the entry of an entry, read left to
        // right as grid at 2 at 3 is. (A number has no entries; an input given no kind is read the same way.)
        const holdsEntries = (v) => { const t = v?.type; return !!t && known(t) && ['list', 'map', 'text', 'optional'].includes(t.k); };
        while (e.key.k === 'at' && e.key.obj.k === 'name' && sc.get(e.key.obj.name) && !holdsEntries(sc.get(e.key.obj.name))) { e.obj = { k: 'at', obj: e.obj, key: e.key.obj, dflt: null, line }; e.dflt ??= e.key.dflt; e.key = e.key.key; }
        // (An entry of a sorted map, counts sorted by value, is its key and its value: a list of the two.)
        const ot0 = this.ex(e.obj, sc, o), ot = ot0.k === 'pair' ? T('list', { of: UNKNOWN, each: [ot0.a, ot0.b] }) : ot0;
        const kt = this.ex(e.key, sc, o);
        if (e.dflt) this.ex(e.dflt, sc, o);
        let root = e.obj; while (root.k === 'at' || root.k === 'paren') root = root.obj ?? root.e;
        e.objKind = root.k === 'name' && root.ref?.guessed ? 'unknown' : ot.k === 'map' ? 'map' : ot.k === 'list' ? 'list' : 'unknown';
        // at index i: a position counted from 0, which only a list or a text has (a map's keys are not counted).
        const ix = !!e.key.index, kind = ix ? (known(kt) && kt.k !== 'whole' ? this.ex(e.key.l, sc, o) : kt) : kt;
        // A plain list (a name, a field, an entry of one): the index is checked against it, so a stop names the index and
        // the indexes there are ("There is no index 3: the list has 3 items (indexes 0 to 2)."). With "otherwise", or a list
        // worked out by a call, it stays the position i + 1, whose stop counts from 1.
        const plain = (x) => x.k === 'name' || ((x.k === 'field' || x.k === 'paren') && plain(x.obj ?? x.e)) || (x.k === 'at' && !x.dflt && plain(x.obj) && (x.key.k === 'name' || x.key.k === 'num' || (x.key.k === 'fn' && x.key.fn === 'indexIn') || (x.key.index && plain(x.key.l))));
        if (ix && e.key.k === 'bin' && !e.dflt && ot.k !== 'map' && plain(e.obj)) e.key = { k: 'fn', fn: 'indexIn', args: [e.obj, e.key.l], index: true, l: e.key.l, col: e.key.col, line: e.key.line };
        if (ix && ot.k === 'map') this.err('TC305', line, `"at index" counts positions from 0 in a list or a text, but a map has keys, not positions.`, `Look up the key itself: ${sayIt(e.obj)} at ${e.key.l.k === 'num' ? e.key.l.text : sayIt(e.key.l)}.`);
        if (ot.k === 'list') { if (known(kt) && kt.k !== 'whole') this.err('TC305', line, ix ? `An index is a whole number (index 0 is the first item), but this is ${typeWords(kind)}.` : `A position in a list is a whole number (1 is the first item), but this is ${typeWords(kt)}.`); if (ot.each && e.key.k === 'num') return ot.each[Number(e.key.text) - 1] ?? UNKNOWN; return ot.of ?? UNKNOWN; }
        if (ot.k === 'map' && !e.dflt) this.loose('TC602', line, `There may be no entry for ${sayIt(e.key)}, and nothing says what to do then.`, 'Write what to use instead (… otherwise $0), or add "If this fails:" under this step.');
        if (ot.k === 'map') return ot.of ?? UNKNOWN;
        // word at 1: its first letter.
        // q at 1, q at index 0: a queue's items have positions, front first (read, not set).
        if (ot.k === 'queue') { if (known(kt) && kt.k !== 'whole') this.err('TC305', line, ix ? `An index is a whole number (index 0 is the first item), but this is ${typeWords(kind)}.` : `A position in a queue is a whole number (1 is the first item), but this is ${typeWords(kt)}.`); return ot.of ?? UNKNOWN; }
        if (ot.k === 'text') { if (known(kt) && kt.k !== 'whole') this.err('TC305', line, ix ? `An index is a whole number (index 0 is the first letter), but this is ${typeWords(kind)}.` : `A position in a text is a whole number (1 is the first letter), but this is ${typeWords(kt)}.`); return T('text'); }
        if (known(ot)) this.err('TC305', line, `"at" looks up an entry in a map or a position in a list, but this is ${typeWords(ot)}.`);
        return UNKNOWN;
      }
      case 'conv': {
        const from = this.ex(e.e, sc, o);
        if (hasSecret(from)) { this.err('TC307', line, 'A secret can\'t be turned into other values: as text, it could be said, saved, or sent.', SEND_IT); return UNKNOWN; }
        this.resolveType(e.type, line);
        const to = e.type;
        if (!['number', 'whole', 'money', 'text', 'bool', 'date', 'list'].includes(to.k)) { this.err('TC402', line, `Converting to ${typeWords(to)} is not supported yet. Supported: number, whole number, money, text, yes/no, date, list.`); return UNKNOWN; }
        if (to.k === 'list') { e.to = 'list'; return T('list', { of: to.of ?? UNKNOWN }); }
        if (to.k === 'number' || to.k === 'money') this.info.usesDecimal = true;
        e.to = to.k; e.from = from;
        if ((from.k === 'text' || !known(from)) && !['text', 'bool'].includes(to.k)) this.loose('TC602', line, `Not every text is ${typeWords(to)}, and nothing says what to do with one that isn't.`, 'Add "If this fails:" under this step, with what to do then.');
        return T(to.k);
      }
      case 'where': {
        const lt = this.ex(e.list, sc, o);
        if (known(lt) && !['list', 'set', 'queue'].includes(lt.k)) this.err('TC305', line, `"where" picks items from a list, but this is ${typeWords(lt)}.`);
        this.elem.push({ type: lt.of ?? UNKNOWN });
        this.cond(e.cond, sc);
        this.elem.pop();
        return lt.k === 'list' ? lt : T('list', { of: lt.of ?? UNKNOWN });
      }
      case 'from': {
        const lt = this.ex(e.list, sc, o);
        if (known(lt) && lt.k !== 'list') { this.err('TC305', line, `"${e.text} from …" takes a field from each item of a list, but this is ${typeWords(lt)}.`); return UNKNOWN; }
        const f = this.fieldOfElem(lt.of ?? UNKNOWN, e.name, e.text, line, true);
        e.field = f;
        return T('list', { of: f?.type ?? UNKNOWN });
      }
      case 'sorted': {
        const lt = this.ex(e.list, sc, o);
        if (lt.k === 'map') {
          if (e.by !== 'key' && e.by !== 'value') { this.err('TC305', line, 'A map is sorted by "key" or by "value".'); return UNKNOWN; }
          e.mapSort = true;
          return T('list', { of: T('pair', { a: lt.key ?? UNKNOWN, b: lt.of ?? UNKNOWN }) });
        }
        if (known(lt) && lt.k !== 'list') { this.err('TC305', line, `Only a list or a map can be sorted, but this is ${typeWords(lt)}.`); return UNKNOWN; }
        e.field = this.fieldOfElem(lt.of ?? UNKNOWN, e.by, e.text, line, true);
        return lt.k === 'list' ? lt : T('list', { of: UNKNOWN });
      }
      case 'dot': {
        // A thing opened in a block is reached with a dot, or given to its library; its block closes it.
        const opened = (x) => (x.k === 'name' ? sc.get(x.name)?.opened : null), reach = (x) => { const o2 = opened(x); if (o2 && o2.func === findFunc(sc)) x.reached = true; };
        reach(e.obj); for (const a of e.args ?? []) reach(a);
        if (opened(e.obj) && e.args && /^(?:close|dispose|closeSync)$/i.test(e.attr)) this.err('TC220', line, `"${e.obj.text}" is closed when its block ends (it was opened on line ${sc.get(e.obj.name).line}), so closing it here would close it twice.`, 'Remove this line, or end the block earlier.');
        const ot = this.ex(e.obj, sc, o);
        const habit = ot.k !== 'module' && !ot.library ? methodHabit(e, ot) : null;
        // A method written as in Python or JavaScript, on a Thunder value: what Thunder says for it, and the exact place.
        if (habit) this.d.push({ ...diag('TC402', line, `Thunder values have no methods after a dot, so "${e.attr}" can't be called on ${e.obj.k === 'name' ? `"${e.obj.text}"` : 'this value'}${known(ot) ? ` (${typeWords(ot)})` : ''}.`, `Write: ${habit.words}`), rewrite: { ...habit, span: e.span } });
        else if (ot.k !== 'module' && !ot.library) this.err('TC402', line, `"${e.attr}" with a dot reaches into a library brought in with "Use". ${e.obj.k === 'name' ? `"${e.obj.text}"` : 'This'} is not one.`, 'Write "Use <module> as <name>" (Python) or Use "<package>" from npm as <name> at the top of the file first.');
        // Go makes a name public by its capital letter, so a small one can never be reached: said here, not when Go builds.
        if (ot.k === 'module' && e.obj.ref?.ecosystem === 'go' && /^[a-z_]/.test(e.attr)) this.err('TC402', line, `Go keeps "${e.attr}" to its own package: a name another program can use starts with a capital letter.`, `Write the name as the package exports it, for example ${e.obj.text}.${e.attr[0].toUpperCase()}${e.attr.slice(1)}(…).`);
        for (const a of e.args ?? []) this.ex(a, sc, o);
        return T('unknown', { library: true }); // what a library gives: its own methods can be called in turn
      }
      case 'op': return this.op(e, sc, o);
      case 'sortedValues': {
        const lt = this.ex(e.list, sc, o);
        if (known(lt) && !['list', 'set', 'text', 'queue'].includes(lt.k)) this.err('TC305', line, `Only a list can be sorted this way, but this is ${typeWords(lt)}.`, lt.k === 'map' ? 'A map is sorted by "key" or by "value".' : null);
        return lt.k === 'list' ? lt : T('list', { of: (lt.k === 'text' ? T('text') : lt.of) ?? UNKNOWN });
      }
      case 'joined': {
        const lt = this.ex(e.list, sc, o), st = this.ex(e.sep, sc, o);
        if (known(lt) && !['list', 'set', 'text', 'queue'].includes(lt.k)) this.err('TC305', line, `"joined with" joins the items of a list, but this is ${typeWords(lt)}.`);
        if (lt.k === 'list' && known(lt.of) && lt.of.k !== 'text') this.err('TC305', line, `"joined with" joins text, but this list holds ${typeWords(lt.of)}.`, 'Turn each item into text first: (item as text).');
        if (known(st) && st.k !== 'text') this.err('TC305', line, 'What goes between the items is text, for example: joined with ", ".');
        return T('text');
      }
      case 'splitAt': {
        const tt = this.ex(e.text, sc, o), st = this.ex(e.sep, sc, o);
        for (const [x, what] of [[tt, 'what is split'], [st, 'what it is split at']]) if (known(x) && x.k !== 'text') this.err('TC305', line, `"split at" works on text: ${what} is ${typeWords(x)}.`);
        return T('list', { of: T('text') });
      }
      case 'replacing': {
        for (const [x, what] of [[e.text, 'the text'], [e.from, 'what is replaced'], [e.to, 'what replaces it']]) { const xt = this.ex(x, sc, o); if (known(xt) && xt.k !== 'text') this.err('TC305', line, `"replacing … with" works on text: ${what} is ${typeWords(xt)}.`); }
        return T('text');
      }
      case 'affix': {
        for (const x of [e.l, e.r]) { const xt = this.ex(x, sc, o); if (known(xt) && xt.k !== 'text') this.err('TC305', line, `"${e.end ? 'ends' : 'starts'} with" compares text, but this is ${typeWords(xt)}.`); }
        return T('bool');
      }
      case 'round': {
        const t = this.ex(e.e, sc, o);
        if (e.places) { const pt = this.ex(e.places, sc, o); if (known(pt) && pt.k !== 'whole') this.err('TC305', line, 'The number of places to round to is a whole number.'); }
        if (e.mode && known(t) && !numeric(t)) { this.err('TC305', line, `Only a number can be rounded ${e.mode}, but this is ${typeWords(t)}.`); return T('whole'); }
        if (known(t) && !numeric(t) && t.k !== 'money') this.err('TC305', line, `Only a number or money can be rounded, but this is ${typeWords(t)}.`);
        return t.k === 'money' ? t : !e.places && numeric(t) ? T('whole') : known(t) ? T('number') : UNKNOWN;
      }
      case 'nextLine': this.openFile(e.f, sc, 'read', line); return T('optional', { of: T('text') });
      case 'readFile': { this.loose('TC602', line, 'A file may not be there or may not open, and nothing says what to do then.', 'Add "If this fails:" under this step, with what to do then.'); const t = this.ex(e.path, sc, o); if (known(t) && t.k !== 'text') this.err('TC305', line, 'A file is named with text, for example: read file "orders.csv".'); return T('text'); }
      case 'neg': { const t = this.ex(e.e, sc, o); if (known(t) && !numeric(t) && t.k !== 'money') this.err('TC305', line, `Only numbers and money can be negative, but this is ${typeWords(t)}.`); return t; }
      case 'not': this.cond(e.e, sc); return T('bool');
      case 'bin': {
        if (e.op === 'and' || e.op === 'or') { this.cond(e.l, sc); const before = this.sure; this.nowSure(sureWhen(e.l)[e.op === 'and' ? 'yes' : 'no']); this.cond(e.r, sc); this.sure = before; return T('bool'); }
        const l = this.ex(e.l, sc, o), r = this.ex(e.r, sc, o);
        if (hasSecret(l) || hasSecret(r)) { this.err('TC307', line, 'A secret can\'t be added to or joined with anything: the result would carry it.', SEND_IT); return UNKNOWN; }
        return this.arith(e.op, l, r, line);
      }
      case 'cmp': {
        const l = this.ex(e.l, sc, o);
        // paid is refunded: a word that is neither a value here nor an alternative of the data type.
        const lr = l.k === 'record' ? this.records.get(l.name) : null;
        // outcome is passed, where "passed" is also a value of your own, here or in another function: it means the alternative,
        // unless your value is one of that data type (or its kind is not known).
        if (lr?.altMap?.has(e.r.name) && e.r.k === 'name' && ['==', '!='].includes(e.op)) {
          const own = (sc.get(e.r.name) ?? this.global.vars.get(e.r.name)), kind = own?.type;
          if (!own || (kind && known(kind) && !['record', 'optional'].includes(kind.k))) { Object.assign(e, this.altTest(e.l, lr, e.r.name, e.op === '!=', line)); return T('bool'); }
        }
        if (lr?.altMap && e.r.k === 'name' && !sc.get(e.r.name) && !this.global.vars.get(e.r.name)) { this.err('TC217', line, `${aOrAn(lr.text, true)} ${lr.text} is ${this.altList(lr)}; "${e.r.text}" isn't one of them.`); return T('bool'); }
        const r = this.ex(e.r, sc, o);
        // key is the secret "WEBHOOK_TOKEN": a secret is compared with text or a secret, only for "is" (in constant
        // time, so how long it takes says nothing about how much of it matched).
        if (l.k === 'secret' || r.k === 'secret') {
          const other = l.k === 'secret' ? r : l;
          if (!['==', '!='].includes(e.op)) this.err('TC307', line, 'A secret is only compared with "is" or "is not": ordering it would tell something about it.', SEND_IT);
          else if (known(other) && !['secret', 'text'].includes(other.k)) this.err('TC302', line, `A secret is compared with text or another secret, but this is ${typeWords(other)}.`);
          return T('bool');
        }
        if (e.dates) {
          const other = [l, r].find((t) => known(t) && t.k !== 'date' && !(t.k === 'optional' && (!known(t.of) || t.of.k === 'date')));
          if (other) { this.err('TC305', line, `"is ${e.dates}" compares two dates, but this is ${typeWords(other)}.`, `For numbers and money, write "is ${e.dates === 'before' ? 'less' : 'more'} than".`); return T('bool'); }
        }
        this.comparable(l, r, line, e.op);
        if (!['==', '!='].includes(e.op) && (l.k === 'optional' || r.k === 'optional')) this.loose('TC601', line, `${sayIt(l.k === 'optional' ? e.l : e.r)} may be nothing, and nothing can't be compared this way.`, MAYBE_HINT);
        return T('bool');
      }
      case 'between': { const t = this.ex(e.e, sc, o); this.comparable(t, this.ex(e.lo, sc, o), line, '<='); this.comparable(t, this.ex(e.hi, sc, o), line, '<='); return T('bool'); }
      case 'contains': {
        const l = this.ex(e.l, sc, o), r = this.ex(e.r, sc, o);
        if (known(l) && !['list', 'text', 'map', 'set', 'queue'].includes(l.k)) this.err('TC305', line, `"contains" looks inside a list, a map, or text, but this is ${typeWords(l)}.`);
        if (l.k === 'text' && known(r) && r.k !== 'text') this.err('TC302', line, `Text can only contain text, but this is ${typeWords(r)}.`);
        return T('bool');
      }
      case 'adj': {
        const t = this.ex(e.e, sc, o);
        if (e.adj === 'empty') { if (known(t) && !['list', 'text', 'map', 'set', 'queue'].includes(t.k)) this.err('TC305', line, `Only a list, a map, or text can be empty, but this is ${typeWords(t)}.`); }
        else if (known(t) && !numeric(t) && t.k !== 'money') this.err('TC305', line, `Only numbers and money can be ${e.adj}, but this is ${typeWords(t)}.`);
        return T('bool');
      }
      case 'isNothing': this.ex(e.e, sc, o); return T('bool');
      default: this.err('TC402', line, `Thunder Core can't use "${e.k}" here yet.`); return UNKNOWN;
    }
  }

  name(e, sc, o) {
    const line = e.line;
    // Inside "where" / "sorted by": a field of each item comes first.
    const el = this.elem[this.elem.length - 1];
    if (el) {
      const r = el.type.k === 'record' ? this.records.get(el.type.name) : null;
      if (r && r.fieldMap.has(e.name)) {
        // The item's field wins, so a value of the same name is hidden here: "orders where number is number" would
        // compare each order's number with itself and keep every order. Almost always a mistake, so it is a problem.
        const shadowed = sc.get(e.name);
        if (shadowed && ['param', 'input', 'var', 'item', 'state'].includes(shadowed.kind) && !el.reported?.has(e.name)) {
          (el.reported ??= new Set()).add(e.name);
          this.err('TC219', e.line, `Here "${e.text}" means each ${r.text}'s ${e.text}, so your own "${e.text}"${shadowed.line ? ` (line ${shadowed.line})` : ''} isn't used.`, `Give your value another name, for example "wanted ${e.text}", and write: where ${e.text} is wanted ${e.text}.`);
        }
        const f = r.fieldMap.get(e.name); e.ref = { kind: 'elemField', py: f.py }; return f.type;
      }
      if (e.name === 'it' && !sc.get('it')) { e.ref = { kind: 'elem' }; return el.type; }
      if (!r && !sc.get(e.name) && !el.type.k.match(/^(whole|number|money|text|bool|date)$/)) { e.ref = { kind: 'elemKey', key: e.text }; return UNKNOWN; }
      if (!r && !sc.get(e.name) && e.name === 'it') { e.ref = { kind: 'elem' }; return el.type; }
    }
    if (e.name === 'it' && el) { e.ref = { kind: 'elem' }; return el.type; }
    const v = sc.get(e.name);
    if (v) {
      if (o.keep && v.kind !== 'const' && v.kind !== 'func' && v.kind !== 'module') this.err('TC204', line, `A kept value can only use numbers, text, and other kept values, but "${e.text}" changes.`);
      if (v.kind === 'record') { this.err('TC305', line, `"${e.text}" is a record. Make one with: a ${v.text} with …`); return UNKNOWN; }
      e.ref = v;
      if (v.opened && !e.reached) { this.err('TC221', line, v.opened.func !== findFunc(sc) ? `"${e.text}" is opened outside this function (line ${v.line}), and this function could run after it is closed.` : `"${e.text}" is closed when its block ends (it was opened on line ${v.line}), so it can't be kept, given back, or given to a function.`, `Use it inside the block, with a dot: ${e.text}.<method>(…). Keep what it answers instead.`, v.line ? [{ line: v.line, message: `"${e.text}" was opened here` }] : undefined); return UNKNOWN; }
      if (v.type?.k === 'file') { this.err('TC221', line, `"${e.text}" is an open file: it can be read, written to, closed, or given to a function that receives a file, and nothing else.`, 'A copy kept somewhere else could be used after the file is closed.', v.line ? [{ line: v.line, message: `"${e.text}" is opened here` }] : undefined); return UNKNOWN; }
      return v.type ?? UNKNOWN;
    }
    // Not found: explain why, as precisely as possible.
    const inFunc = findScope(sc, 'func') ?? findScope(sc, 'test');
    if (inFunc && this.mainNames.has(e.name)) {
      this.err('TC204', line, `${inFunc.func ? `"${inFunc.func.text}"` : 'A test'} can't use "${e.text}", because it is set in the main program (line ${this.mainNames.get(e.name)}).`, inFunc.func ? 'Give it to the function with "Receive", or make it fixed with "Keep".' : 'Set it inside the test, or make it fixed with "Keep".');
      return UNKNOWN;
    }
    if (!inFunc && this.mainNames.has(e.name) && this.mainNames.get(e.name) >= line) {
      this.err('TC211', line, `"${e.text}" is used before it is set (it is first set on line ${this.mainNames.get(e.name)}).`);
      return UNKNOWN;
    }
    const all = [...allNames(sc)];
    const g = closest(e.name, all);
    const fieldHint = [...this.records.values()].find((r) => r.fieldMap.has(e.name));
    // "Outcome Worked", with "An Outcome is one of: … Worked": the word is known, the way to make one is not.
    const choice = [...this.records.values()].find((r) => r.alts?.some((a) => a.name === e.name)), alt = choice?.alts.find((a) => a.name === e.name), one = alt && `${/^[aeiou]/.test(alt.name) ? 'an' : 'a'} ${alt.name.replaceAll('_', ' ')} ${choice.text}`;
    // any x > 4 for each x in xs: "any x" is not a name; the question goes first, then "for any".
    if (/^(any|every|all) /i.test(e.text ?? '')) { this.err('TC201', line, `I don't know what "${e.text}" is.`, ANY_HINT); return UNKNOWN; }
    this.err('TC201', line, `I don't know what "${e.text}" is.`, choice ? `"${e.text}" is one of the kinds of ${choice.text}. ${alt.fields?.length ? `To make one, write: ${one} with …, giving its fields.` : `To make one, write: ${one}.`}` : g ? `Did you mean "${g}"?` : fieldHint ? `"${e.text}" is a field of ${fieldHint.text}. Write it with an owner: customer's ${e.text}.` : 'Set it first (Set … to …), receive it, or check the spelling.');
    return UNKNOWN;
  }

  call(e, sc, o) {
    const near = sc.get(e.name);
    const inner = near?.kind === 'innerFunc' ? near : null;
    const f = inner ? inner.stmt : this.funcs.get(e.name);
    const entry = inner ?? this.global.vars.get(e.name);
    if (inner) e.inner = f;
    if (!f && near) {
      // Another function has an inner function of this name; here it is a value.
      const name = { k: 'name', name: e.name, text: e.text, col: e.col, line: e.line };
      if (e.bare) { delete e.bare; delete e.args; Object.assign(e, name); } else Object.assign(e, { k: 'callValue', f: name });
      return this.ex(e, sc, o);
    }
    if (!f) { this.err('TC201', e.line, `I don't know a function called "${e.text}".`); return UNKNOWN; }
    e.py = f.py;
    e.args.forEach((a, k) => { if (a.k === 'draftHole' && !a.want && f.params[k]?.type) a.expected = f.params[k].type; });
    if (f.params.some((p) => p.type?.k === 'file')) this.giveFiles(e, f, sc);
    // "rank with place is more than 3" compares the place, not the answer. Said once, with the way to write it.
    const last = e.args.length - 1, tail = e.args[last], into = f.params[last]?.type;
    if (tail?.k === 'cmp' && last === f.params.length - 1 && known(into) && !['bool', 'optional', 'file'].includes(into.k)) {
      e.args.forEach((a, k) => this.ex(k === last ? a.l : a, sc, o)); this.ex(tail.r, sc, o);
      this.err('TC303', e.line, `"${f.text}" receives ${f.params[last].text} as ${typeWords(into)}, but a comparison (yes or no) was given.`, `To compare the answer, put parentheses around the call: (${f.text} with …) is more than 3.`); return UNKNOWN;
    }
    const ts = e.args.map((a, k) => (f.params[k]?.type?.k === 'file' ? (a.type?.k === 'file' ? a.type : UNKNOWN) : this.ex(a, sc, o)));
    const required = f.params.filter((p) => !p.dflt).length;
    if (ts.length < required || ts.length > f.params.length) {
      const range = required === f.params.length ? `${f.params.length} value${f.params.length === 1 ? '' : 's'}` : `${required} to ${f.params.length} values`;
      this.err('TC207', e.line, `"${f.text}" receives ${range} (${f.params.map((p) => (p.dflt ? `${p.text}, if given` : p.text)).join(', ') || 'none'}), but ${ts.length} ${ts.length === 1 ? 'was' : 'were'} given.`,
        f.params.length > 1 && ts.length === 1 ? `Separate the values with commas or "and": ${f.text} with ${f.params.map((p) => p.text).join(' and ')}. To give a yes/no made with "and", put it in parentheses.` : null);
    } else f.params.slice(0, ts.length).forEach((p, k) => { if (p.type && known(p.type) && known(ts[k]) && !compatible(p.type, ts[k])) this.err('TC303', e.line, `"${f.text}" receives ${p.text} as ${typeWords(p.type)}, but ${typeWords(ts[k])} was given.`); });
    if (!this.handled && !findScope(sc, 'test')) this.calls.push({ from: findFunc(sc), to: f, line: e.line, text: f.text });
    this.info.uses.push({ f, from: findFunc(sc), line: e.line, types: ts });
    f.params.slice(0, ts.length).forEach((p, k) => { if (ts[k].k === 'optional' && p.type && known(p.type) && p.type.k !== 'optional') this.loose('TC601', e.line, `${sayIt(e.args[k])} may be nothing, but "${f.text}" receives ${p.text} as ${typeWords(p.type)}.`, MAYBE_HINT); });
    return entry?.ret ?? UNKNOWN;
  }
  /** Who calls a function that can stop, where nobody is left to say what happens then: the main program or an endpoint's answer. */
  stopsNobodyHandles() {
    for (let more = true; more;) { more = false; for (const c of this.calls) if (c.from && !c.from.endpoint && this.stops.has(c.to) && !this.stops.has(c.from)) { this.stops.set(c.from, this.stops.get(c.to)); more = true; } }
    for (const c of this.calls) if (!c.from && this.stops.has(c.to)) this.loose('TC603', c.line, `"${c.text}" can stop with a message (line ${this.stops.get(c.to)}), and nothing here says what to do then.`, 'Add "If this fails:" under this step. {error} is the message.');
  }

  /** the function double: the function itself. What it uses of the functions around it goes with it (lower.mjs). */
  funcValue(e, sc) {
    const near = sc.get(e.name);
    const inner = near?.kind === 'innerFunc' ? near : null;
    const f = inner ? inner.stmt : this.funcs.get(e.name);
    if (!f) { this.err('TC201', e.line, `I don't know a function called "${e.text}".`); return UNKNOWN; }
    if (f.params.some((p) => p.type?.k === 'file')) this.err('TC221', e.line, `"${e.text}" receives an open file, so it can only be called by name: kept as a value, it could run after the file is closed.`);
    if (inner) e.inner = f;
    e.py = f.py; e.text = f.text; e.n = f.params.length; e.id = `${f.py}:${f.line}`;
    return T('function');
  }

  /** check with x: calls the function a name, a field, or an entry holds. What it gives is not known in advance. */
  callValue(e, sc, o) {
    const t = this.ex(e.f, sc, o);
    for (const a of e.args) this.ex(a, sc, o);
    const k = t.k === 'optional' ? t.of : t;
    if (known(k) && k.k !== 'function') this.err('TC305', e.line, `${e.f.text ? `"${e.f.text}"` : 'This'} is ${typeWords(k)}, not a function, so it can't be given values.`, 'A name holds a function after a line such as: Set check to the function double.');
    return UNKNOWN;
  }

  /**
   * A hole in a draft (TC120): what kind of value it needs (written, or expected where it stands) and what is
   * available here with that kind. Thunder asks; it never chooses a value. The hole has its kind, so nothing else on
   * the line is reported because of it.
   */
  /** a successful Payment with amount $5: the alternative's own fields, all it needs, and "which" set for it. */
  newAlternative(e, r, sc, o) {
    const ty = T('record', { name: r.name, text: r.text });
    const a = e.alt ? r.altMap.get(e.alt) : null;
    if (!a) {
      for (const f of e.fields) this.ex(f.e, sc, o);
      const kinds = [...r.altMap.values()].map((x) => `a ${x.text.toLowerCase()} ${r.text}`);
      if (e.alt) this.err('TC217', e.line, `${aOrAn(r.text, true)} ${r.text} is ${this.altList(r)}; "${e.altText}" isn't one of them.`);
      else this.err('TC217', e.line, `Say which ${r.text} it is: ${kinds.length <= 2 ? kinds.join(' or ') : `${kinds.slice(0, -1).join(', ')}, or ${kinds[kinds.length - 1]}`}.`, `For example: ${kinds[0]}${r.alts[0]?.fields.length ? ' with …' : ''}.`);
      return ty;
    }
    const given = new Set();
    for (const f of e.fields) {
      const def = a.fieldMap.get(f.name);
      if (def && f.e.k === 'draftHole' && !f.e.want) f.e.expected = def.type;
      const t = this.ex(f.e, sc, o);
      if (!def) { const others = [...r.altMap.values()].filter((x) => x.fieldMap.has(f.name)).map((x) => x.text.toLowerCase()); this.err('TC206', e.line, `A ${a.text.toLowerCase()} ${r.text} has no field "${f.text}"${others.length ? ` (a ${others.join(' or ')} one does)` : ''}.`, `Fields of a ${a.text.toLowerCase()} ${r.text}: ${[...a.fieldMap.keys()].join(', ') || 'none'}.`); continue; }
      f.py = def.py;
      if (given.has(f.name)) this.err('TC203', e.line, `The field "${f.text}" is given twice.`);
      given.add(f.name);
      if (known(def.type) && known(t) && !compatible(def.type, t)) this.err('TC303', e.line, `A ${a.text.toLowerCase()} ${r.text}'s ${def.text} is ${typeWords(def.type)}, but ${typeWords(t)} was given.`);
    }
    const missing = a.fields.filter((f) => !given.has(f.name) && f.type.k !== 'optional' && f.type.k !== 'list' && f.type.k !== 'map');
    if (missing.length) this.err('TC210', e.line, `A ${a.text.toLowerCase()} ${r.text} needs ${missing.map((f) => f.text).join(', ')}.`, `Write: a ${a.text.toLowerCase()} ${r.text} with ${a.fields.map((f) => `${f.text} …`).join(' and ')}.`);
    e.fields.unshift({ name: 'which', text: 'which', py: 'which', e: { k: 'str', parts: [a.name], line: e.line, type: T('text') }, line: e.line });
    return ty;
  }

  draftHole(e, sc) {
    // A record's kind as written in its "A … has:" line (a Line, not a line).
    const named = (t) => (!t ? t : t.k === 'record' ? { ...t, text: this.records.get(t.name)?.text ?? t.text } : t.of ? { ...t, of: named(t.of) } : t);
    const want = named(e.want ?? e.expected ?? null);
    // Stricter than compatible(): only what really is that kind (a whole number can stand for a number, not the
    // other way round, and money is not a number).
    const same = (w, t) => {
      if (!known(w) || !known(t)) return false;
      if (w.k === 'optional') return t.k === 'optional' ? same(w.of, t.of) : same(w.of, t);
      if (w.k === 'number') return t.k === 'number' || t.k === 'whole';
      if (w.k !== t.k) return false;
      if (w.k === 'record') return w.name === t.name;
      if (w.k === 'list') return !known(w.of) || same(w.of, t.of);
      return true;
    };
    const fits = (t) => !want || !known(want) || same(want, t);
    const what = { param: 'input', input: 'input', var: 'value', state: 'remembered value', item: 'item', const: 'kept value', store: 'stored list' };
    const seen = new Set();
    const available = [];
    for (let at = sc; at; at = at.parent) {
      for (const [name, v] of at.vars) {
        if (seen.has(name) || !what[v.kind] || v.path?.some((b, i) => b !== this.path[i])) continue;
        seen.add(name);
        if (fits(v.type)) available.push({ name: v.text ?? name, what: what[v.kind], kind: known(v.type) ? typeWords(v.type) : null });
      }
    }
    if (want && known(want)) {
      for (const f of this.funcs.values()) {
        const ret = this.global.vars.get(f.name)?.ret;
        if (same(want, ret)) available.push({ name: f.text, what: 'function', kind: typeWords(ret), call: f.params.length ? `${f.text} with ${f.params.map((p) => p.text).join(' and ')}` : f.text });
      }
    }
    const needs = want ? typeWords(want) : 'a value';
    const typed = want && known(want);
    const shown = available.slice(0, 8).map((a) => (a.what === 'function' ? `${a.call} (a function)` : `${a.name} (${a.what}${!typed && a.kind ? `, ${a.kind}` : ''})`));
    const more = available.length > 8 ? `, and ${available.length - 8} more` : '';
    const hint = !available.length ? `Nothing here is ${needs} yet. Write the value, or receive it as an input.`
      : typed ? `Here, ${needs} could come from: ${shown.join(', ')}${more}.`
        : `Values here: ${shown.join(', ')}${more}. Write the kind after the ? (?number) to see only what fits.`;
    const d = diag('TC120', e.line, `This is a hole: it needs ${needs}, and Thunder won't choose it for you. Fill it in before the program can run.`, hint);
    d.hole = { col: e.col ?? null, needs: want ? needs : null, written: !!e.want, available };
    this.d.push(d);
    return want ?? UNKNOWN;
  }

  newRecord(e, sc, o) {
    // Inside "where" / "sorted by", each item's own field comes first, also when a record has the same name:
    // "links where technique is wanted", with a Technique record in the program.
    const item = this.elem[this.elem.length - 1]?.type;
    if (e.bare && !e.fields.length && item?.k === 'record' && this.records.get(item.name)?.fieldMap.has(e.record)) {
      Object.assign(e, { k: 'name', name: e.record, text: e.bare });
      return this.name(e, sc, o);
    }
    const r = this.records.get(e.record);
    if (!r) { this.err('TC209', e.line, `I don't know a record called "${e.record}".`); return UNKNOWN; }
    e.py = r.py;
    if (r.altMap) return this.newAlternative(e, r, sc, o);
    const given = new Set();
    for (const f of e.fields) {
      const def = r.fieldMap.get(f.name);
      if (f.e.k === 'draftHole' && !f.e.want && def?.type) f.e.expected = def.type;
      const t = this.ex(f.e, sc, o);
      if (!def) { const g = closest(f.name, [...r.fieldMap.keys()]); this.err('TC206', e.line, `${aOrAn(r.text, true)} ${r.text} has no field "${f.text}".`, g ? `Did you mean "${g}"?` : `Fields: ${[...r.fieldMap.keys()].join(', ')}.`); continue; }
      f.py = def.py;
      if (given.has(f.name)) this.err('TC203', e.line, `The field "${f.text}" is given twice.`);
      given.add(f.name);
      if (known(def.type) && known(t) && !compatible(def.type, t)) this.err('TC303', e.line, `${aOrAn(r.text, true)} ${r.text}'s ${def.text} is ${typeWords(def.type)}, but ${typeWords(t)} was given.`);
    }
    const missing = r.fields.filter((f) => !given.has(f.name) && f.type.k !== 'optional' && f.type.k !== 'list' && f.type.k !== 'map');
    if (missing.length) this.err('TC210', e.line, `${aOrAn(r.text, true)} ${r.text} needs ${missing.map((f) => f.text).join(', ')}.`, `Write: a ${r.text} with ${r.fields.map((f) => `${f.text} …`).join(' and ')}.`);
    return T('record', { name: r.name, text: r.text });
  }

  op(e, sc, o) {
    // the keys of m sorted by value: the keys, in the order the sorted map has them (each key and value goes through
    // as "for each key and value in m sorted by value" does). The same for the values of m sorted by key.
    if ((e.op === 'keys' || e.op === 'values') && e.arg?.k === 'sorted' && (e.arg.by === 'key' || e.arg.by === 'value') && !e.viaPairs) {
      const was = [this.d.length, this.looseEnds.length], lt = this.ex(e.arg.list, sc, o); this.d.length = was[0]; this.looseEnds.length = was[1];
      if (lt.k === 'map') {
        const K = { name: 'sorted key', text: 'sorted key', col: 0 }, V = { name: 'sorted value', text: 'sorted value', col: 0 }, pick = e.op === 'keys' ? K : V;
        const comp = { k: 'comp', mode: 'each', item: { k: 'name', name: pick.name, text: pick.text, line: e.line }, clauses: [{ vars: [K, V], iter: e.arg, cond: null }], line: e.line };
        for (const k of Object.keys(e)) delete e[k];
        Object.assign(e, comp);
        return this.ex(e, sc, o);
      }
    }
    const t = this.ex(e.arg, sc, o);
    const line = e.line;
    const need = (kinds, what) => { if (known(t) && !kinds.includes(t.k)) this.err('TC305', line, `"the ${e.word} of" needs ${what}, but this is ${typeWords(t)}.`); };
    const el = t.k === 'list' || t.k === 'set' || t.k === 'queue' ? (t.of ?? UNKNOWN) : UNKNOWN;
    switch (e.op) {
      case 'sum': need(['list', 'set', 'queue'], 'a list of numbers or money'); if (known(el) && !numeric(el) && el.k !== 'money') this.err('TC305', line, `Only numbers or money can be added up, but this list holds ${typeWords(el)}.`); return el;
      case 'average': need(['list', 'set', 'queue'], 'a list of numbers or money'); this.info.usesDecimal = true; return el.k === 'money' ? el : known(el) ? T('number') : UNKNOWN;
      case 'count': need(['list', 'map', 'text', 'set', 'queue'], 'a list, a map, or text'); return T('whole');
      case 'length': need(['list', 'map', 'text', 'set', 'queue'], 'text or a list'); return T('whole');
      case 'min': case 'max': case 'first': case 'last': need(['list', 'set', 'text', 'queue'], 'a list'); return t.k === 'text' ? T('text') : el;
      case 'code': need(['text'], 'one letter of text'); return T('whole');
      case 'character': need(['whole'], 'a whole number'); return T('text');
      case 'binaryText': need(['whole'], 'a whole number'); return T('text');
      case 'gcd': need(['list', 'set'], 'a list of whole numbers'); if (known(el) && el.k !== 'whole') this.err('TC305', line, `"the greatest common divisor of" needs whole numbers, but this list holds ${typeWords(el)}.`); return T('whole');
      case 'words': case 'lines': need(['text'], 'text'); return T('list', { of: T('text') });
      case 'lowercase': case 'uppercase': case 'trimmed': need(['text'], 'text'); return T('text');
      case 'parts': need(['text'], 'text'); return T('list', { of: T('text') });
      case 'abs': if (known(t) && !numeric(t) && t.k !== 'money') this.err('TC305', line, `"the absolute value of" needs a number or money, but this is ${typeWords(t)}.`); return known(t) ? t : UNKNOWN;
      case 'jsonText': return T('text');
      case 'jsonData': need(['text'], 'text'); return UNKNOWN;
      case 'keys': need(['map'], 'a map'); return T('list', { of: t.key ?? UNKNOWN });
      case 'values': need(['map'], 'a map'); return T('list', { of: t.of ?? UNKNOWN });
      default: return UNKNOWN;
    }
  }

  // A field of each item of a list (for "from", "sorted by", "Sort … by"). Plural words name a field only when
  // removing a final "s" or "es" gives exactly a field's name (prices -> price); otherwise the words are used as is.
  fieldOfElem(et, key, text, line, plural = false) {
    const r = et.k === 'record' ? this.records.get(et.name) : null;
    if (!r) return { dynamic: true, key: text, type: UNKNOWN };
    const options = [key, ...(plural ? [key.replace(/es$/, ''), key.replace(/s$/, ''), key.replace(/ies$/, 'y')] : [])];
    for (const k of options) if (r.fieldMap.has(k)) { const f = r.fieldMap.get(k); return { py: f.py, type: f.type }; }
    const g = closest(key, [...r.fieldMap.keys()]);
    this.err('TC206', line, `${aOrAn(r.text, true)} ${r.text} has no field "${text}".`, g ? `Did you mean "${g}"?` : `Fields: ${[...r.fieldMap.keys()].join(', ')}.`);
    return { dynamic: true, key: text, type: UNKNOWN };
  }

  arith(op, l, r, line) {
    if (op === 'div' || op === 'floordiv' || op === 'rem') {
      // Whole numbers only: a decimal or money has no remainder to drop in the same sense (round it instead).
      const form = op === 'div' ? '/ … without the remainder' : op === 'rem' ? 'the remainder of … / …' : '/ … rounded down';
      for (const t of [l, r]) if (known(t) && t.k !== 'whole') { this.err('TC305', line, `"${form}" divides whole numbers, but this is ${typeWords(t)}.`, op === 'rem' ? 'For other numbers, use mod: a mod b.' : `For other numbers, divide with / and round the answer: ${op === 'floordiv' ? '(a / b) rounded down' : 'the whole part of (a / b)'}.`); return UNKNOWN; }
      return T('whole');
    }
    const sym = { __proto__: null, '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide', mod: 'take the remainder of' }[op];
    // [0] * 5 repeats the items, "-" * 20 the text.
    if (op === '*' && ((l.k === 'list' || l.k === 'text') !== (r.k === 'list' || r.k === 'text'))) {
      const [seq, n] = l.k === 'list' || l.k === 'text' ? [l, r] : [r, l];
      if (!known(n) || n.k === 'whole') return seq.k === 'list' ? T('list', { of: seq.of ?? UNKNOWN }) : seq;
    }
    if (!known(l) || !known(r)) {
      if ((l.k === 'text' || r.k === 'text') && op !== '+') this.err('TC305', line, `Text can't be used to ${sym}.`);
      return op === '/' ? (l.k === 'money' || r.k === 'money' ? UNKNOWN : UNKNOWN) : (l.k === 'text' || r.k === 'text') && op === '+' ? T('text') : UNKNOWN;
    }
    if (op === '+' && l.k === 'text' && r.k === 'text') return T('text');
    if (op === '+' && l.k === 'list' && r.k === 'list') return known(l.of) && known(r.of) && sameKind(l.of, r.of) ? T('list', { of: l.of }) : T('list', { of: known(l.of) && known(r.of) ? UNKNOWN : known(l.of) ? l.of : r.of ?? UNKNOWN });
    if (l.k === 'text' || r.k === 'text') { this.err('TC305', line, `Text can't be used to ${sym}${op === '+' ? ' with other kinds of values' : ''}.`, op === '+' ? 'To put a value into text, write it in braces: "Total: {total}".' : null); return UNKNOWN; }
    if (numeric(l) && numeric(r)) return op === '/' ? (this.info.usesDecimal = true, T('number')) : l.k === 'whole' && r.k === 'whole' ? T('whole') : T('number');
    if (l.k === 'money' && r.k === 'money') {
      if (op === '*') { this.err('TC305', line, 'Money can\'t be multiplied by money.', 'Multiply money by a plain number: price * 3.'); return UNKNOWN; }
      return op === '/' ? T('number') : T('money');
    }
    if ((l.k === 'money' && numeric(r)) || (numeric(l) && r.k === 'money')) {
      if (op === '*' || (op === '/' && l.k === 'money')) return T('money');
      if (op === '/') { this.err('TC305', line, 'A plain number can\'t be divided by money.'); return UNKNOWN; }
      this.err('TC301', line, `I can't ${sym} money and a plain number.`, `Write the number as money (for example $${'5'}), or turn it into money with "as money".`);
      return T('money');
    }
    this.err('TC305', line, `I can't ${sym} ${typeWords(l)} and ${typeWords(r)}.`, l.k === 'optional' || r.k === 'optional' ? MAYBE_HINT : undefined);
    return UNKNOWN;
  }

  comparable(l, r, line, op) {
    if (!known(l) || !known(r) || l.k === 'nothing' || r.k === 'nothing') return;
    const order = ['<', '<=', '>', '>='].includes(op);
    if (numeric(l) && numeric(r)) return;
    if (l.k === 'money' && r.k === 'money') return;
    if ((l.k === 'money' && numeric(r)) || (numeric(l) && r.k === 'money')) {
      this.err('TC302', line, 'Money is compared with money, not with a plain number.', `Write the amount as money, for example $100.`);
      return;
    }
    if (l.k !== r.k && !(l.k === 'optional' || r.k === 'optional')) { this.err('TC302', line, `I can't compare ${typeWords(l)} with ${typeWords(r)}.`); return; }
    if (order && ['bool', 'map', 'set', 'queue', 'record'].includes(l.k)) this.err('TC302', line, `${typeWords(l)} can't be more or less than another; only equal or not.`);
  }
}

function sameKind(a, b) { return a.k === b.k || (numeric(a) && numeric(b)); }
export function compatible(a, b) {
  if (!known(a) || !known(b)) return true;
  if (a.k === 'nothing' || b.k === 'nothing') return a.k === 'optional' || b.k === 'optional' || a.k === b.k || true;
  if (a.k === 'optional') return compatible(a.of, b.k === 'optional' ? b.of : b);
  if (b.k === 'optional') return compatible(a, b.of);
  if (numeric(a) && numeric(b)) return true;
  if (a.k !== b.k) return false;
  if (a.k === 'record') return a.name === b.name;
  if (a.k === 'list' || a.k === 'queue') return compatible(a.of ?? UNKNOWN, b.of ?? UNKNOWN);
  return true;
}

/** The kinds of a list's first n items: each its own when the list was written as (a, b). */
function partsOf(t, n) { return Array.from({ length: n }, (_, i) => t.each?.[i] ?? t.of ?? UNKNOWN); }

function findScope(sc, kind) { for (let s = sc; s; s = s.parent) if (s.kind === kind) return s; return null; }
function findFunc(sc) { for (let s = sc; s; s = s.parent) if (s.func) return s.func; return null; }
function allNames(sc) { const out = new Set(); for (let s = sc; s; s = s.parent) for (const k of s.vars.keys()) out.add(k); return out; }

/**
 * The names a block sets on its way to its end, and whether it never gets there (it ends with Give or Stop). What is
 * set only on a way that gives or stops is not counted.
 */
function goesOn(body, covered) {
  const names = new Set();
  const take = (more) => { for (const n of more) names.add(n); };
  for (const s of body) {
    if (s.k === 'give' || s.k === 'stop') return { names: new Set(), ends: true };
    if (s.k === 'leave' || s.k === 'skip') return { names, ends: false };
    if (s.k === 'setMany') take(s.targets.filter((t) => t.k === 'name').map((t) => t.name));
    if (s.k === 'set' && s.target.k === 'name') names.add(s.target.name);
    if (s.k === 'each') take(s.vars.filter(Boolean).map((v) => v.name));
    if (s.k === 'range') names.add(s.v.name);
    if (s.k === 'each' || s.k === 'range' || s.k === 'while' || s.k === 'times') take(goesOn(s.body, covered).names);
    if (s.k === 'if' || s.k === 'depending') {
      const ways = [...(s.branches ?? s.cases).map((b) => b.body), ...(s.otherwise ? [s.otherwise] : [])].map((b) => goesOn(b, covered));
      if ((s.k === 'depending' || s.otherwise || covered.has(s)) && ways.length && ways.every((w) => w.ends)) return { names: new Set(), ends: true };
      for (const w of ways) if (!w.ends) take(w.names);
    }
    if (s.k === 'openFile') { const inside = goesOn(s.body, covered); if (inside.ends) return { names: new Set(), ends: true }; take(inside.names); }
    if (s.k === 'tryFail') {
      const done = goesOn([s.stmt], covered), failed = goesOn(s.handler, covered);
      if (done.ends && failed.ends) return { names: new Set(), ends: true };
      take(done.names);
      if (!failed.ends) take(failed.names);
    }
  }
  return { names, ends: false };
}

export function childBlocks(s) {
  switch (s.k) {
    case 'if': return [...s.branches.map((b) => b.body), ...(s.otherwise ? [s.otherwise] : [])];
    case 'each': case 'range': case 'while': case 'times': case 'func': case 'test': case 'openFile': case 'scoped': return [s.body];
    case 'tryFail': return [[s.stmt], s.handler];
    default: return [];
  }
}
// ── What is known not to be nothing ─────────────────────────────────────────────────────────────────────────────
const NONE_SURE = new Map(); // "d" or "order\0discount" -> its path
const MAYBE_HINT = 'It may be nothing, so say what to do then first: "If … is nothing:", or "Give … when … is nothing". After that, Thunder knows the value is there.';
/** A value as the program says it, for a message. */
const sayIt = (e) => (e.k === 'paren' ? sayIt(e.e) : e.k === 'name' ? e.text ?? e.name : e.k === 'field' ? `${sayIt(e.obj)}'s ${e.text}` : e.k === 'str' && e.parts.every((p) => typeof p === 'string') ? `"${e.parts.join('')}"` : 'this value');
/** A name, or a field of one (order's discount), as its path; null for anything else. */
function pathOf(e) {
  if (e.k === 'paren') return pathOf(e.e);
  if (e.k === 'name') return e.ref?.kind === 'elemField' ? ['#each', e.name] : e.ref?.kind === 'elem' || e.ref?.kind === 'elemKey' ? null : [e.name];
  if (e.k === 'field') { const of = pathOf(e.obj); return of && [...of, e.name]; }
  return null;
}
const either = (a, b) => new Map([...a, ...b]), shared = (a, b) => new Map([...a].filter(([k]) => b.has(k)));
/** What a condition says is not nothing: when it is true (`yes`), and when it is false (`no`). */
function sureWhen(e) {
  const none = { yes: NONE_SURE, no: NONE_SURE };
  if (e.k === 'paren') return sureWhen(e.e);
  if (e.k === 'not') { const x = sureWhen(e.e); return { yes: x.no, no: x.yes }; }
  if (e.k === 'isNothing') { const path = pathOf(e.e); if (!path) return none; const it = new Map([[path.join('\0'), path]]); return e.neg ? { yes: it, no: NONE_SURE } : { yes: NONE_SURE, no: it }; }
  if (e.k === 'cmp' && e.op === '==' && e.r.type && known(e.r.type) && !['optional', 'nothing'].includes(e.r.type.k)) { const path = pathOf(e.l); return path ? { yes: new Map([[path.join('\0'), path]]), no: NONE_SURE } : none; }
  if (e.k === 'bin' && (e.op === 'and' || e.op === 'or')) {
    const l = sureWhen(e.l), r = sureWhen(e.r), calls = changesFields(e.r); // (a call in the second half can change a field the first asked about)
    const lasting = (m) => (calls ? new Map([...m].filter(([, path]) => path.length === 1)) : m);
    return e.op === 'and' ? { yes: either(lasting(l.yes), r.yes), no: shared(lasting(l.no), r.no) } : { yes: shared(lasting(l.yes), r.yes), no: either(lasting(l.no), r.no) };
  }
  return none;
}
/** Can this code change a field of a record? (It sets one, or calls something that may.) */
function changesFields(code) {
  const seen = new Set(), todo = [code];
  while (todo.length) {
    const x = todo.pop(); if (!x || typeof x !== 'object' || seen.has(x)) continue; seen.add(x);
    if (Array.isArray(x)) { todo.push(...x); continue; }
    if (x.k === 'call' || x.k === 'callValue' || ((x.k === 'set' || x.k === 'increase' || x.k === 'decrease') && x.target?.k === 'field') || x.k === 'setMany') return true;
    for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record', 'rulesToCheck'].includes(k)) todo.push(v);
  }
  return false;
}
/** The last line of a statement, with everything under it. */
function lastLine(s) { let last = s.line ?? 0; const see = (x) => { if (Array.isArray(x)) x.forEach(see); else if (x && typeof x === 'object') { if (typeof x.line === 'number') last = Math.max(last, x.line); for (const [k, v] of Object.entries(x)) if (!['type', 'ref', 'record', 'rules', 'field', 'inner', 'entry'].includes(k) && v && typeof v === 'object') see(v); } }; see(s.cases ?? s); return last; }
function collectMainNames(top, out) {
  const visit = (body) => {
    for (const s of body) {
      if (s.k === 'func' || s.k === 'test' || s.k === 'record') continue;
      if (s.k === 'set' && s.target.k === 'name' && !out.has(s.target.name)) out.set(s.target.name, s.line);
      if (s.k === 'setMany') for (const t of s.targets) if (t.k === 'name' && !out.has(t.name)) out.set(t.name, s.line);
      if (s.k === 'each') for (const v of s.vars) if (!out.has(v.name)) out.set(v.name, s.line);
      if ((s.k === 'range' || s.k === 'openFile') && !out.has(s.v.name)) out.set(s.v.name, s.line);
      for (const b of childBlocks(s)) visit(b);
    }
  };
  visit(top);
}

export function walkExpr(e, fn) {
  if (!e || typeof e !== 'object') return;
  fn(e);
  for (const k of ['e', 'l', 'r', 'obj', 'key', 'dflt', 'list', 'cond', 'arg', 'places', 'path', 'lo', 'hi']) if (e[k]) walkExpr(e[k], fn);
  for (const a of e.args ?? []) walkExpr(a, fn);
  for (const a of e.items ?? []) walkExpr(a, fn);
  for (const f of e.fields ?? []) walkExpr(f.e, fn);
  if (e.k === 'str') for (const p of e.parts) if (typeof p !== 'string') walkExpr(p.e, fn);
  if (e.using) walkExpr(e.using.value, fn);
  if (e.k === 'when') { walkExpr(e.a, fn); walkExpr(e.b, fn); }
  if (e.k === 'comp') { walkExpr(e.item, fn); for (const c of e.clauses) { walkExpr(c.iter, fn); walkExpr(c.cond, fn); } }
}

export { RESERVED };
