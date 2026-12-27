// Thunder → Rattle (.rt), and a Rattle contract → Thunder claims.
//
//   a Thunder rule + its claims  ──▶  a Rattle function with `requires` and `ensures`     (coreToRattle)
//   a Rattle file read as Thunder, edited  ──▶  the same Rattle file, only the edited functions rewritten
//                                               (coreToRattle with `original`): what was not edited is kept
//                                               byte for byte, so its proofs still fit
//   a Rattle function's contract  ──▶  a Thunder claims file `thunder prove` can check     (claimsFromRattle)
//
// Honest by design. Thunder does not run Rattle's checker: what it writes is marked "not checked by Rattle" in the
// file itself, and `checked` is always false. Only what is exact is written. Anything else is refused with its line
// and the reason, never guessed. Pure and browser-safe.

import { compileCore } from './index.mjs';
import { rattleParts, clauseWords, clauseCondition } from '../rattle.mjs';
import { inlineClaimSets } from './inline-claims.mjs';

export const RATTLE_WRITE_NOTE = 'Experimental: written by Thunder, not checked by Rattle. Build it with Rattle to check it; until then nothing here is proved.';

class No extends Error { constructor(why, line = null) { super(why); this.line = line; } }
const no = (why, line) => { throw new No(why, line); };
const key = (s) => String(s).replace(/[_\s-]/g, '').toLowerCase();
const snake = (s) => String(s).trim().replace(/[\s-]+/g, '_');
const pascal = (s) => String(s).trim().split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
// Words Rust keeps for itself, and words a clause must write between « » (Rattle's reference, "Contracts").
const RUST_WORDS = new Set('as break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await abstract become box do final macro override priv typeof unsized virtual yield try ghost requires ensures spec result'.split(' '));
const ANTT_WORDS = new Set('data record module package open elim axiom abbrev unfold unfolding unfoldable ruleset mutual infix infixl infixr Type coe fcoe tcoe com hcom'.split(' '));

// ── 1. Which numbers count positions, and which are values ───────────────────────────────────────────────────
// Rust keeps two kinds of whole number apart: a place in a list (usize), and a value (u64 or i64). Thunder has one.
// Each name is put in one group by how it is used; a name used both ways is refused.
class Groups {
  constructor() { this.up = new Map(); for (const k of ['IDX', 'VAL']) this.up.set(k, k); }
  find(a) { let r = a; while (this.up.get(r) !== r) r = this.up.get(r); this.up.set(a, r); return r; }
  node(name) { const k = `v:${name}`; if (!this.up.has(k)) this.up.set(k, k); return k; }
  join(a, b, line) {
    if (a == null || b == null) return a ?? b;
    const x = this.find(a), y = this.find(b); if (x === y) return x;
    if ((x === 'IDX' || x === 'VAL') && (y === 'IDX' || y === 'VAL')) no('a number is used both as a place in a list and as a value there, and Rust keeps those two kinds apart', line);
    if (x === 'IDX' || x === 'VAL') { this.up.set(y, x); return x; }
    this.up.set(x, y); return y;
  }
  of(a) { if (a == null) return null; const r = this.find(a); return r === 'IDX' ? 'idx' : 'val'; }
}
const numeric = (t) => t?.k === 'whole' || t?.k === 'money';
const inner = (e) => { while (e?.k === 'paren') e = e.e; return e; };

/** The group of an expression's number (a node of `g`), or null for a number that fits either, or what is no number. */
function groupOf(e, g, names) {
  const go = (x) => groupOf(x, g, names), line = e?.line;
  switch (e?.k) {
    case 'paren': return go(e.e);
    case 'num': if (!e.whole) no('a number with decimals: Rattle would round it differently', line); return null;
    case 'money': return 'VAL';
    case 'bool': return null;
    case 'str': return null;
    case 'name': { if (e.name === 'answer' && names?.answer) return names.node ?? null; return numeric(e.type) ? (e.type.k === 'money' ? g.join(g.node(e.name), 'VAL', line) : g.node(e.name)) : null; }
    case 'neg': return go(e.e);
    case 'bin': { const l = go(e.l), r = go(e.r); return ['and', 'or'].includes(e.op) ? null : g.join(l, r, line); }
    case 'cmp': g.join(go(e.l), go(e.r), line); return null;
    case 'between': { const a = go(e.e); g.join(g.join(a, go(e.lo), line), go(e.hi), line); return null; }
    case 'not': go(e.e); return null;
    case 'adj': go(e.e); return null;
    case 'op': if (e.op === 'count') { go(e.arg); return 'IDX'; } return no(`"${e.word ?? e.op}" is not written as Rattle yet`, line);
    case 'at': { g.join(go(e.key), 'IDX', line); if (e.dflt) no('"at … or else" is not written as Rattle yet', line); return numeric(e.type) ? 'VAL' : null; }
    default: return no(`this kind of value (${e?.k ?? 'unknown'}) is not written as Rattle yet`, line);
  }
}
function groupBody(body, g, ret) {
  for (const s of body) {
    const e = (x) => groupOf(x, g), line = s.line;
    switch (s.k) {
      case 'set': case 'increase': case 'decrease': if (s.target?.k !== 'name') no('only a plain name can be given a value', line); { const v = e(s.e); if (numeric(s.target.type)) g.join(g.node(s.target.name), v, line); } break;
      case 'give': { const v = e(s.e); if (numeric(s.e.type)) g.join(ret, v, line); } break;
      case 'if': for (const b of s.branches) { e(b.cond); groupBody(b.body, g, ret); } if (s.otherwise) groupBody(s.otherwise, g, ret); break;
      case 'while': e(s.cond); groupBody(s.body, g, ret); break;
      case 'range': g.join(g.join(g.node(s.v.name), e(s.from), line), e(s.to), line); groupBody(s.body, g, ret); break;
      case 'each': if (s.vars.length !== 1 || s.iterKind !== 'list' || s.iter.k !== 'name') no('only "For each x in a list" is written as Rattle', line); if (numeric(s.iter.type?.of)) g.join(g.node(s.vars[0].name), 'VAL', line); groupBody(s.body, g, ret); break;
      case 'times': e(s.count); groupBody(s.body, g, ret); break;
      case 'stop': break;
      default: no(`"${s.k}" is not written as Rattle yet`, line);
    }
  }
}

// ── 2. The body, as Rust ─────────────────────────────────────────────────────────────────────────────────────
const CMP = { __proto__: null, '<': '<', '<=': '<=', '>': '>', '>=': '>=', '==': '==', '!=': '!=' };
const cents = (text, line) => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).replace(/,/g, '')); if (!m) no(`$${text} is not whole cents`, line); return String(BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0')); };
const rustName = (n, line) => { const s = snake(n); if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) || RUST_WORDS.has(s)) no(`the name "${n}" cannot be a name in Rattle`, line); return s; };

function rustExpr(e, cx, level = 0) {
  const wrap = (s, own) => (own < level ? `(${s})` : s), line = e.line;
  switch (e.k) {
    case 'paren': return rustExpr(e.e, cx, level);
    case 'num': return e.text.replace(/[,_]/g, '');
    case 'money': return cents(e.text, line);
    case 'bool': return e.v ? 'true' : 'false';
    case 'str': { const t = e.parts.length === 1 && typeof e.parts[0] === 'string' ? e.parts[0] : no('a text with a value inside it is not written as Rattle yet', line); if (!cx.answers?.has(t)) no('a text is written as Rattle only where it is one of the fixed answers a rule gives', line); return `${cx.enumName}::${cx.answers.get(t)}`; }
    case 'name': return rustName(e.name, line);
    case 'neg': if (!cx.signed) no('a number below 0', line); return wrap(`-${rustExpr(e.e, cx, 6)}`, 6);
    case 'not': return wrap(`!${rustExpr(e.e, cx, 6)}`, 6);
    case 'adj': if (e.adj !== 'empty' || e.e.type?.k !== 'list') no(`"is ${e.adj}" is not written as Rattle yet`, line); return `${rustExpr(e.e, cx, 7)}.is_empty()`;
    case 'op': if (e.op !== 'count') no(`"${e.word ?? e.op}" is not written as Rattle yet`, line); return `${rustExpr(e.arg, cx, 7)}.len()`;
    case 'at': {
      if (e.obj.type?.k !== 'list' || !(numeric(e.obj.type.of) || e.obj.type.of?.k === 'bool')) no('only a list of whole numbers, money, or yes/no is read by position', line);
      // Thunder counts from 1 and Rust from 0: `items at (i + 1)` is `items[i]`.
      const k = inner(e.key), one = (x) => inner(x)?.k === 'num' && inner(x).text === '1';
      const at = k.k === 'bin' && k.op === '+' && one(k.r) ? rustExpr(k.l, cx, 0) : k.k === 'bin' && k.op === '+' && one(k.l) ? rustExpr(k.r, cx, 0) : k.k === 'num' && k.whole && BigInt(k.text) >= 1n ? String(BigInt(k.text) - 1n) : `${rustExpr(k, cx, 4)} - 1`;
      return `${rustExpr(e.obj, cx, 7)}[${at}]`;
    }
    case 'between': return wrap(`${rustExpr(e.lo, cx, 4)} <= ${rustExpr(e.e, cx, 4)} && ${rustExpr(e.e, cx, 4)} <= ${rustExpr(e.hi, cx, 4)}`, 2);
    case 'cmp': { const op = CMP[e.op] ?? no(`the comparison "${e.op}" is not written as Rattle yet`, line); if (![e.l, e.r].every((x) => numeric(x.type) || x.type?.k === 'bool' || (x.type?.k === 'text' && cx.answers))) no('only whole numbers, money, and yes/no are compared', line); return wrap(`${rustExpr(e.l, cx, 4)} ${op} ${rustExpr(e.r, cx, 4)}`, 3); }
    case 'bin': {
      if (e.op === 'and') return wrap(`${rustExpr(e.l, cx, 2)} && ${rustExpr(e.r, cx, 2)}`, 2);
      if (e.op === 'or') return wrap(`${rustExpr(e.l, cx, 1)} || ${rustExpr(e.r, cx, 2)}`, 1);
      if (!numeric(e.type) || !numeric(e.l.type) || !numeric(e.r.type)) no('only whole numbers and money are calculated with', line);
      if (e.op === '+' || e.op === '-') return wrap(`${rustExpr(e.l, cx, 4)} ${e.op} ${rustExpr(e.r, cx, 5)}`, 4);
      if (e.op === '*') { if (e.l.type.k === 'money' && e.r.type.k === 'money') no('money times money', line); return wrap(`${rustExpr(e.l, cx, 5)} * ${rustExpr(e.r, cx, 6)}`, 5); }
      // Thunder's "/ … without the remainder" and "the remainder of" round toward zero, as Rust's `/` and `%` do.
      if ((e.op === 'div' || e.op === 'rem') && e.l.type.k === 'whole' && e.r.type.k === 'whole') return wrap(`${rustExpr(e.l, cx, 5)} ${e.op === 'div' ? '/' : '%'} ${rustExpr(e.r, cx, 6)}`, 5);
      if (e.op === 'mod' && !cx.signed && e.l.type.k === 'whole' && e.r.type.k === 'whole') return wrap(`${rustExpr(e.l, cx, 5)} % ${rustExpr(e.r, cx, 6)}`, 5);
      if (e.op === '/') no('a division that keeps decimals: write "/ … without the remainder" for whole numbers (money is rounded in Thunder, and Rattle would round it down)', line);
      return no(`"${e.op}" is not written as Rattle yet`, line);
    }
    default: return no(`this kind of value (${e.k}) is not written as Rattle yet`, line);
  }
}

function rustBody(f, cx) {
  // A name set more than once is `let mut`; one that gets its first value inside a block must not be used after it.
  const sets = new Map(), params = new Set(f.params.map((p) => p.name));
  const count = (body) => { for (const s of body) { if (['set', 'increase', 'decrease'].includes(s.k)) sets.set(s.target.name, (sets.get(s.target.name) ?? 0) + 1); for (const b of s.branches ?? []) count(b.body); if (s.otherwise) count(s.otherwise); if (s.body) count(s.body); } };
  count(f.body);
  cx.mutParams = new Set([...params].filter((p) => sets.has(p)));
  const born = new Map(); // name → the block it was first set in (a path of numbers)
  const inside = (path, of) => of.every((x, i) => path[i] === x);
  const uses = (x, path) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) { x.forEach((y) => uses(y, path)); return; } if (x.k === 'name' && born.has(x.name) && !inside(path, born.get(x.name))) no(`"${x.name}" gets its first value inside a block and is used after it: set it before the block`, x.line); for (const k of ['e', 'l', 'r', 'lo', 'hi', 'arg', 'obj', 'key', 'cond', 'count', 'from', 'to', 'iter']) uses(x[k], path); };
  let blocks = 0;
  const block = (body, path, pad, tail) => {
    const out = [];
    body.forEach((s, i) => {
      const last = tail && i === body.length - 1, e = (x) => { uses(x, path); return rustExpr(x, cx); };
      switch (s.k) {
        case 'set': {
          const n = s.target.name, v = e(s.e);
          if (params.has(n) || born.has(n)) { if (born.has(n) && !inside(path, born.get(n))) no(`"${n}" gets its first value inside a block and is used after it: set it before the block`, s.line); out.push(`${pad}${rustName(n, s.line)} = ${v};`); }
          else { born.set(n, path); out.push(`${pad}let ${sets.get(n) > 1 ? 'mut ' : ''}${rustName(n, s.line)} = ${v};`); }
          break;
        }
        case 'increase': case 'decrease': { const n = s.target.name; if (!params.has(n) && !born.has(n)) no(`"${n}" has no value yet`, s.line); uses(s.target, path); out.push(`${pad}${rustName(n, s.line)} ${s.k === 'increase' ? '+=' : '-='} ${e(s.e)};`); break; }
        case 'give': out.push(last ? `${pad}${e(s.e)}` : `${pad}return ${e(s.e)};`); break;
        case 'stop': { const t = s.e?.k === 'str' && s.e.parts.length === 1 && typeof s.e.parts[0] === 'string' ? s.e.parts[0] : no('a stop whose words are worked out is not written as Rattle yet', s.line); out.push(`${pad}panic!(${JSON.stringify(t)});`); break; }
        case 'if': s.branches.forEach((b, j) => { out.push(`${pad}${j ? '} else ' : ''}if ${e(b.cond)} {`, ...block(b.body, [...path, ++blocks], `${pad}    `, false)); }); if (s.otherwise) out.push(`${pad}} else {`, ...block(s.otherwise, [...path, ++blocks], `${pad}    `, false)); out.push(`${pad}}`); break;
        case 'while': out.push(`${pad}while ${e(s.cond)} {`, ...block(s.body, [...path, ++blocks], `${pad}    `, false), `${pad}}`); break;
        case 'range': { const p = [...path, ++blocks]; born.set(s.v.name, p); uses(s.from, path); uses(s.to, path); out.push(`${pad}for ${rustName(s.v.name, s.line)} in ${rustExpr(s.from, cx, 5)}..=${rustExpr(s.to, cx, 5)} {`, ...block(s.body, p, `${pad}    `, false), `${pad}}`); break; }
        case 'each': { const p = [...path, ++blocks]; const it = e(s.iter); born.set(s.vars[0].name, p); out.push(`${pad}for &${rustName(s.vars[0].name, s.line)} in ${it} {`, ...block(s.body, p, `${pad}    `, false), `${pad}}`); break; }
        case 'times': out.push(`${pad}for _ in 0..${rustExpr(s.count, cx, 6)} {`, ...block(s.body, [...path, ++blocks], `${pad}    `, false), `${pad}}`); uses(s.count, path); break;
        default: no(`"${s.k}" is not written as Rattle yet`, s.line);
      }
    });
    return out;
  };
  return block(f.body, [], '    ', true);
}

// ── 3. A Thunder condition as a clause (AnTT) ────────────────────────────────────────────────────────────────
/**
 * A condition's tree as the text of a clause. cx: { signed, g (groups), names: { answer }, lists, answers, enumName }.
 * Whole numbers that count positions are ℕ; values are ℕ when the rule's numbers are never below 0, and ℤ otherwise.
 */
function clauseOf(e, cx) {
  const kind = (x) => { const n = groupOf(x, cx.g, cx.names); return n == null ? null : cx.g.of(n); };
  const isZ = (x) => cx.signed && kind(x) === 'val';
  const name = (n, line) => { const s = rustName(n, line); return ANTT_WORDS.has(s) ? `«${s}»` : s; };
  const val = (x, z, level = 0) => { // a number or a list
    const wrap = (s, own) => (own < level ? `(${s})` : s), line = x.line;
    switch (x.k) {
      case 'paren': return val(x.e, z, level);
      case 'num': return z ? wrap(`pos ${x.text.replace(/[,_]/g, '')}`, 8) : x.text.replace(/[,_]/g, '');
      case 'money': return z ? wrap(`pos ${cents(x.text, line)}`, 8) : cents(x.text, line);
      case 'name': if (x.name === 'answer' && cx.names.answer) return 'result'; return x.type?.k === 'list' ? `${name(x.name, line)}.now` : name(x.name, line);
      case 'neg': if (!z) no('a number below 0', line); return wrap(`pos 0 -ℤ ${val(x.e, z, 7)}`, 6);
      case 'op': if (x.op !== 'count') no(`"${x.word ?? x.op}" is not written in a clause yet`, line); if (x.arg.k !== 'name') no('only the count of a list that was given', line); return wrap(`length ${name(x.arg.name, line)}.now`, 8);
      case 'bin': {
        if (!numeric(x.l.type) || !numeric(x.r.type)) no('only whole numbers and money are calculated with', line);
        if (x.op === '+') return wrap(`${val(x.l, z, 6)} ${z ? '+ℤ' : '+'} ${val(x.r, z, 7)}`, 6);
        if (x.op === '-') { if (!z) no('a subtraction in a claim about numbers that are never below 0: Rattle\'s stops at 0, and Thunder\'s goes below', line); return wrap(`${val(x.l, z, 6)} -ℤ ${val(x.r, z, 7)}`, 6); }
        if (x.op === '*') { if (x.l.type.k === 'money' && x.r.type.k === 'money') no('money times money', line); return wrap(`${val(x.l, z, 7)} ${z ? '*ℤ' : '*'} ${val(x.r, z, 8)}`, 7); }
        if (['div', 'rem', 'mod'].includes(x.op) && !z && inner(x.r).k === 'num' && BigInt(inner(x.r).text) > 0n && x.l.type.k === 'whole') return wrap(`${val(x.l, z, 7)} ${x.op === 'div' ? '/' : '%'} ${val(x.r, z, 8)}`, 7);
        return no(x.op === '/' ? 'a division that keeps decimals' : 'a division in a claim is written only by a fixed number above 0, for numbers that are never below 0', line);
      }
      default: return no(`this kind of value (${x.k}) is not written in a clause yet`, line);
    }
  };
  const SIGN = { __proto__: null, '<': '<', '<=': '≤', '>': '>', '>=': '≥', '==': '≡', '!=': '≢' };
  const group = (s) => `(${s})`;
  const between = (x) => { const z = isZ(x.e) || isZ(x.lo) || isZ(x.hi), le = z ? '≤ℤ' : '≤'; return [`(${val(x.lo, z, 5)} ${le} ${val(x.e, z, 5)})`, `(${val(x.e, z, 5)} ${le} ${val(x.hi, z, 5)})`]; };
  const fact = (x, alone = false) => { // (alone: nothing stands beside it, so it needs no brackets)
    const line = x.line, own = (s) => (alone ? s : group(s));
    switch (x.k) {
      case 'paren': return fact(x.e, alone);
      case 'bool': return x.v ? '⊤' : '⊥';
      case 'name': if (x.type?.k !== 'bool') no(`"${x.name}" is not yes or no`, line); return own(`${x.name === 'answer' && cx.names.answer ? 'result' : name(x.name, line)} ≡ true`);
      case 'not': { const i = inner(x.e); if (i.k === 'name' && i.type?.k === 'bool') return own(`${i.name === 'answer' && cx.names.answer ? 'result' : name(i.name, line)} ≡ false`); return own(`¬ ${fact(x.e)}`); }
      case 'bin': {
        if (x.op !== 'and' && x.op !== 'or') return no('this is a value, not a condition', line);
        // "a and b and c" is one row of facts, not brackets inside brackets.
        const flat = (y) => { const i = inner(y); return i.k === 'bin' && i.op === x.op ? [...flat(i.l), ...flat(i.r)] : i.k === 'between' && x.op === 'and' ? between(i) : [fact(i)]; };
        return own(flat(x).join(x.op === 'and' ? ' × ' : ' ⊎ '));
      }
      case 'between': return own(between(x).join(' × '));
      case 'adj': if (x.adj !== 'empty' || x.e.k !== 'name' || x.e.type?.k !== 'list') no(`"is ${x.adj}" is not written in a clause yet`, line); return own(`${name(x.e.name, line)}.now ≡ []`);
      case 'cmp': {
        const l = inner(x.l), r = inner(x.r), eq = x.op === '==' || x.op === '!=';
        if (eq && (l.type?.k === 'bool' || r.type?.k === 'bool')) {
          const side = (y) => (y.k === 'bool' ? (y.v ? 'true' : 'false') : y.k === 'name' && y.type?.k === 'bool' ? (y.name === 'answer' && cx.names.answer ? 'result' : name(y.name, y.line)) : no('yes/no is compared only with a name or with yes or no', line));
          return own(`${side(l)} ${SIGN[x.op]} ${side(r)}`);
        }
        if (eq && (l.type?.k === 'text' || r.type?.k === 'text')) {
          const side = (y) => (y.k === 'name' && y.name === 'answer' && cx.names.answer && cx.answers ? 'result' : y.k === 'str' && y.parts.length === 1 && cx.answers?.has(y.parts[0]) ? `types.${cx.enumName}.${cx.answers.get(y.parts[0])}` : no(y.k === 'str' ? `the rule never gives "${y.parts.join('')}"` : 'a text is compared only as the answer of a rule with fixed answers', line));
          return own(`${side(l)} ${SIGN[x.op]} ${side(r)}`);
        }
        if (!numeric(l.type) || !numeric(r.type)) no('only whole numbers, money, yes/no, and fixed answers are compared', line);
        const z = isZ(x.l) || isZ(x.r), sign = SIGN[x.op] ?? no(`the comparison "${x.op}"`, line);
        return own(`${val(x.l, z, 5)} ${eq || !z ? sign : `${sign}ℤ`} ${val(x.r, z, 5)}`);
      }
      default: return no(`this kind of condition (${x.k}) is not written in a clause yet`, line);
    }
  };
  return fact(e, true);
}

// ── 4. The whole function ────────────────────────────────────────────────────────────────────────────────────
/** A condition in Thunder words, read by Thunder's own checker beside the rule: its tree, or a refusal. */
function readCondition(source, f, text, { answer = false } = {}) {
  const kindText = (t) => (t?.k === 'whole' ? 'whole number' : t?.k === 'money' ? 'money' : t?.k === 'bool' ? 'yes/no' : t?.k === 'text' ? 'text' : t?.k === 'list' && kindText(t.of) ? `list of ${kindText(t.of)}` : null);
  const said = String(text).replace(/"(?:[^"\\]|\\.)*"|[A-Za-z_$][\w$]*/g, (w) => (w.includes('_') && f.params.find((p) => key(p.name) === key(w))?.text) || w);
  const head = [...f.params.map((p) => `${p.text}${kindText(p.type) ? ` as ${kindText(p.type)}` : ''}`), ...(answer ? [`answer${kindText(f.ret) ? ` as ${kindText(f.ret)}` : ''}`] : [])];
  const r = compileCore(`${source.replace(/\s+$/, '')}\n\nTo claim condition:\n${head.length ? `  Receive ${head.join(', ')}\n` : ''}  Give ${said}\n`, { claims: false });
  const g = r.program?.body.filter((b) => b.k === 'func' && b.name === 'claim condition') ?? [];
  if (!r.ok || g.length !== 1 || g[0].body.length !== 1 || g[0].body[0].k !== 'give') no(`Thunder could not read the condition "${text}"${r.diagnostics?.find((d) => d.severity === 'error') ? `: ${r.diagnostics.find((d) => d.severity === 'error').message}` : ''}`);
  return g[0].body[0].e;
}
/** The names a condition says are never below 0: `x is at least 0`, `x is between 0 and 9`, joined with "and". */
function neverBelowZero(e, out = new Set()) {
  const x = inner(e), zeroUp = (y) => { const i = inner(y); return (i?.k === 'num' || i?.k === 'money') && !/^-/.test(i.text); };
  if (x?.k === 'bin' && x.op === 'and') { neverBelowZero(x.l, out); neverBelowZero(x.r, out); }
  else if (x?.k === 'cmp' && ['>=', '>'].includes(x.op) && inner(x.l).k === 'name' && zeroUp(x.r)) out.add(inner(x.l).name);
  else if (x?.k === 'cmp' && ['<=', '<'].includes(x.op) && inner(x.r).k === 'name' && zeroUp(x.l)) out.add(inner(x.r).name);
  else if (x?.k === 'between' && inner(x.e).k === 'name' && zeroUp(x.lo)) out.add(inner(x.e).name);
  return out;
}
/** Is this condition only "x is at least 0" (and the like) about names whose type already says so? */
const onlyZeroFloor = (e) => { const x = inner(e), zero = (y) => { const i = inner(y); return (i?.k === 'num' || i?.k === 'money') && /^0(?:\.0+)?$/.test(i.text); }; return x?.k === 'bin' && x.op === 'and' ? onlyZeroFloor(x.l) && onlyZeroFloor(x.r) : (x?.k === 'cmp' && x.op === '>=' && inner(x.l).k === 'name' && zero(x.r)) || (x?.k === 'cmp' && x.op === '<=' && inner(x.r).k === 'name' && zero(x.l)); };
const hasKind = (x, test) => { let hit = false; JSON.stringify(x, (k, v) => { if (v && typeof v === 'object' && test(v)) hit = true; return k === 'type' || k === 'ref' ? undefined : v; }); return hit; };
const clauseName = (id, used) => { let n = String(id ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); if (!/^[a-z]/.test(n)) n = `claim_${n}`; if (RUST_WORDS.has(n) || ANTT_WORDS.has(n) || n === 'io') n = `${n}_`; while (used.has(n)) n += '_'; used.add(n); return n; };

/**
 * One Thunder function as a Rattle function. Gives { text, clauses, notes, enumText } or throws No.
 * `kept`: a contract read from Rattle before ({ marks, clauses, inputs, returnType }), written back as it was.
 */
function writeFunction(source, f, { set = null, kept = null } = {}) {
  const g = new Groups(), ret = g.node(' ret'), notes = [], clauses = [], left = [];
  if (f.nested) no('a function inside another is not written as Rattle yet', f.line);
  for (const p of f.params) {
    if (p.dflt) no(`"${p.text}" has a value for when it is not given, and Rattle has no such thing`, p.line);
    const t = p.type;
    if (!(numeric(t) || t?.k === 'bool' || (t?.k === 'list' && (numeric(t.of) || t.of?.k === 'bool')))) no(`"${p.text}" is ${t?.k === 'unknown' || !t ? 'of no stated kind' : `a ${t.k}`}: only whole numbers, money, yes/no, and lists of those are written as Rattle`, p.line);
    if (t.k === 'money') g.join(g.node(p.name), 'VAL', p.line);
  }
  groupBody(f.body, g, ret);
  // Fixed answers ("approve", "review") become an enum.
  let answers = null, enumName = null;
  if (f.ret?.k === 'text') {
    const texts = []; const gives = (body) => { for (const s of body) { if (s.k === 'give') { const e = inner(s.e); if (e.k !== 'str' || e.parts.length !== 1 || typeof e.parts[0] !== 'string' || !pascal(e.parts[0]) || !/^[A-Za-z]/.test(pascal(e.parts[0]))) no('a text answer is written as Rattle only when every answer is a fixed word', s.line); if (!texts.includes(e.parts[0])) texts.push(e.parts[0]); } for (const b of s.branches ?? []) gives(b.body); if (s.otherwise) gives(s.otherwise); if (s.body) gives(s.body); } };
    gives(f.body);
    answers = new Map(texts.map((t) => [t, pascal(t)])); enumName = `${pascal(f.name)}Answer`;
    if (new Set(answers.values()).size !== answers.size) no('two answers would have the same name in Rattle', f.line);
  } else if (f.ret && !(numeric(f.ret) || f.ret.k === 'bool')) no(`it gives ${f.ret.k === 'unknown' ? 'something of no stated kind' : `a ${f.ret.k}`}: only a whole number, money, yes/no, or a fixed word is written as Rattle`, f.line);

  // The conditions of the claims, read once: they also say which numbers are never below 0.
  const given = [], claimed = [];
  if (set) {
    for (const [k, v] of Object.entries(set.inputs ?? {})) {
      const p = f.params.find((x) => key(x.name) === key(k)); if (!p) no(`the claims name the input "${k}", and ${f.text} does not take it`, f.line);
      const lit = (n) => (p.type.k === 'money' ? `${String(n).startsWith('-') ? '-' : ''}$${String(n).replace('-', '')}` : String(n));
      if (v.oneOf) no(`"${k}" is one of a list of texts`, f.line);
      if (v.from != null) given.push({ text: `${p.text} is at least ${lit(v.from)}`, from: `inputs.${k}.from` });
      if (v.to != null) given.push({ text: `${p.text} is at most ${lit(v.to)}`, from: `inputs.${k}.to` });
    }
    for (const [i, t] of (set.given ?? []).entries()) given.push({ text: t, from: `given ${i + 1}` });
    if (set.assumes?.length) no('the claims assume what a library answers, and Rattle would need that as an axiom', f.line);
    if (set.loops?.length) notes.push('What the claims say each loop keeps is not written: in Rattle a loop\'s invariant goes in proofs/Invariants.antt.');
    for (const c of set.claims ?? []) claimed.push(c);
  }
  const tree = (text, answer) => { try { return { e: readCondition(source, f, text, { answer }) }; } catch (e) { if (!(e instanceof No)) throw e; return { why: e.message }; } };
  for (const x of given) Object.assign(x, tree(x.text, false));
  const floor = new Set(); for (const x of given) if (x.e) neverBelowZero(x.e, floor);
  const whole = f.params.filter((p) => numeric(p.type));
  const below = hasKind(f.body, (v) => v.k === 'neg' || ((v.k === 'num' || v.k === 'money') && /^-/.test(v.text ?? '')));
  const signed = kept ? null : below || whole.some((p) => g.of(g.node(p.name)) !== 'idx' && !floor.has(p.name));
  const VAL = kept ? null : signed ? 'i64' : 'u64';
  const typeOf = (p) => { const t = p.type, one = (k, name) => (k.k === 'bool' ? 'bool' : name && g.of(g.node(name)) === 'idx' ? 'usize' : VAL); return t.k === 'list' ? `&[${one(t.of)}]` : one(t, p.name); };
  const cx = { signed: !!signed, g, answers, enumName, names: { answer: true, node: f.ret && numeric(f.ret) ? ret : null } };
  if (kept) cx.signed = [...kept.inputs.map((p) => p.type), kept.returnType].some((t) => /\bi(?:8|16|32|64|128|size)\b/.test(t ?? ''));

  // The contract.
  if (!kept) {
    const used = new Set();
    for (const x of given) {
      if (!x.e) { left.push({ from: x.from, says: x.text, why: x.why }); notes.push(`Not written (${x.from}): "${x.text}". ${x.why}.`); continue; }
      if (!signed && onlyZeroFloor(x.e)) continue; // (the type already says so)
      try { clauses.push({ kind: 'requires', name: null, text: clauseOf(x.e, { ...cx, names: {} }), from: x.from, says: x.text }); } catch (e) { if (!(e instanceof No)) throw e; left.push({ from: x.from, says: x.text, why: e.message }); notes.push(`Not written (${x.from}): "${x.text}". ${e.message[0].toUpperCase()}${e.message.slice(1)}.`); }
    }
    for (const c of claimed) {
      try {
        const when = c.when ? tree(c.when, true) : null, want = tree(c.then ?? c.never, true);
        for (const t of [when, want]) if (t && !t.e) no(t.why);
        const W = when && clauseOf(when.e, cx), T = clauseOf(want.e, cx), N = c.then != null ? T : `¬ (${T})`;
        const side = (s) => (/[×⊎→]/.test(s.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '')) ? `(${s})` : s);
        clauses.push({ kind: 'ensures', name: clauseName(c.id, used), text: W ? `${side(W)} → ${side(N)}` : N, from: `claim ${c.id}`, says: c.says });
      } catch (e) { if (!(e instanceof No)) throw e; left.push({ from: `claim ${c.id}`, says: c.says, why: e.message }); notes.push(`Not written (claim ${c.id}): ${e.message[0].toUpperCase()}${e.message.slice(1)}.`); }
    }
  }
  // What Thunder's rule always does, said as Rattle's mark: it never stops by itself, and without a loop it ends.
  // (A place outside a list and a division by zero stop a Thunder rule too.)
  const fixed = (v) => { const i = inner(v); return i?.k === 'num' && !/^[-0.]*$/.test(i.text); };
  const stops = hasKind(f.body, (v) => v.k === 'stop' || v.k === 'at' || (v.k === 'bin' && ['div', 'rem', 'mod'].includes(v.op) && !fixed(v.r))), loops = hasKind(f.body, (v) => v.k === 'while');
  const marks = kept || stops ? [] : [loops ? '#[never_panics]' : '#[total]'];
  if (!kept && stops && clauses.some((c) => c.kind === 'ensures')) notes.push('This rule can stop (a Stop, a place outside a list, or a division by zero). In Rattle a promise is about the calls that return; a Thunder claim about the answer is also broken when the rule stops.');
  if (!kept && !signed && whole.some((p) => g.of(g.node(p.name)) !== 'idx')) notes.push('Whole numbers and money are u64 here, because the claims say they are never below 0. Money is whole cents.');
  if (!kept && signed) notes.push('Whole numbers and money are i64 here (money is whole cents). Thunder\'s have no limit; Rattle makes you prove that none overflows.');

  const body = rustBody(f, cx);
  if (kept) {
    if (kept.inputs.length !== f.params.length || f.params.some((p, i) => key(kept.inputs[i].name) !== key(p.name))) no('its inputs changed, so the contract may no longer fit: change the Rattle by hand', f.line);
    if (answers) no('its answer became a text', f.line);
    // The signature stays as it was, so an input that is now changed is taken over by a name of the body's own.
    return { body: [...[...cx.mutParams].map((n) => `    let mut ${rustName(n, f.line)} = ${rustName(n, f.line)};`), ...body], clauses, notes };
  }
  const params = f.params.map((p) => `${cx.mutParams.has(p.name) ? 'mut ' : ''}${rustName(p.name, p.line)}: ${typeOf(p)}`);
  const result = answers ? enumName : f.ret?.k === 'bool' ? 'bool' : f.ret ? (g.of(ret) === 'idx' ? 'usize' : VAL) : null;
  const clauseLine = (c) => `    ${c.kind}${c.memory ? '*' : ''}${c.about ? ` ${c.about}` : c.name ? ` ${c.name}` : ''} { ${c.text} }`;
  const head = `pub fn ${rustName(f.name, f.line)}(${params.join(', ')})${result ? ` -> ${result}` : ''}`;
  const text = [...marks, head, ...clauses.map(clauseLine), '{', ...body, '}'].join('\n');
  const enumText = answers ? `#[derive(Clone, Copy)]\npub enum ${enumName} {\n${[...answers.values()].map((v) => `    ${v},`).join('\n')}\n}` : null;
  return { text, clauses, notes, enumText, marks, left };
}

const sameTree = (a, b) => { const strip = (x) => JSON.stringify(x, function drop(k, v) { return ['line', 'col', 'ref', 'type', 'tokens', 'oneLine', 'rules', 'py'].includes(k) || (k === 'text' && this.name !== undefined) ? undefined : v; }); return strip(a) === strip(b); };
/** Where each function of a Rattle file starts and ends: from its marks and `fn` line to its closing brace. */
function spansOf(original, parts, functions) {
  const out = new Map(), code = parts.code, starts = [0]; for (let i = 0; i < original.length; i++) if (original[i] === '\n') starts.push(i + 1);
  for (const f of functions) {
    const at = starts[f.line - 1]; if (at == null) continue;
    const fn = code.indexOf('fn', at); if (fn < 0) continue;
    // The body is the first `{` after the signature's `)` that the blanked code still has.
    let depth = 0, open = -1;
    for (let i = fn; i < code.length; i++) { const c = code[i]; if (c === '(' || c === '[' || c === '<') depth++; else if (c === ')' || c === ']' || (c === '>' && code[i - 1] !== '-')) depth--; else if (c === ';' && depth === 0) break; else if (c === '{' && depth === 0) { open = i; break; } }
    if (open < 0) continue;
    let d = 0, end = -1;
    for (let i = open; i < code.length; i++) {
      const c = code[i];
      if (c === '"') { for (i++; i < code.length && code[i] !== '"'; i++) if (code[i] === '\\') i++; continue; }
      if (c === '/' && code[i + 1] === '/') { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
      if (c === '/' && code[i + 1] === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 1; continue; }
      if (c === "'") { const ch = /^'(?:\\.[^']*|[^'\\])'/.exec(code.slice(i, i + 12)); if (ch) { i += ch[0].length - 1; continue; } } // ('{' is a character, not a block)
      if (c === '{') d++; else if (c === '}' && --d === 0) { end = i + 1; break; }
    }
    if (end < 0) continue;
    // Marks (#[total]) on the lines just above belong to it.
    let from = at; const mine = parts.marks.filter((m) => m.line < f.line).map((m) => m.at);
    for (let l = f.line - 2; l >= 0; l--) { const line = original.slice(starts[l], starts[l + 1] ?? original.length); if (/^\s*#\[[^\]]*\]\s*$/.test(line) && mine.some((m) => m >= starts[l] && m < (starts[l + 1] ?? original.length))) from = starts[l]; else break; }
    out.set(f.coreName, { from, open, end, line: f.line, indent: /^[ \t]*/.exec(original.slice(at))[0] });
  }
  return out;
}

/**
 * Write Thunder as Rattle.
 *
 *   coreToRattle(core, { claims })               a rule and its claims file (thunder-claims-v1, as read by readClaims)
 *   coreToRattle(core, { original, reading })    a Rattle file that was read with codeToCore(original, 'rattle') and
 *                                                then edited as Thunder: only the edited functions are rewritten
 *
 * Gives { ok, rattle, checked: false, note, functions: [{ name, line, written, kept, clauses, notes, left, why }] }.
 * `ok`: everything asked for was written. `left`: the claims that were not, each with why.
 * `written`: Thunder wrote this function. `kept`: it is the original's text, byte for byte. `why`: why it was not written.
 */
export function coreToRattle(core, { claims = null, original = null, reading = null, file = null } = {}) {
  const compiled = compileCore(core);
  const funcs = (compiled.program?.body ?? []).filter((b) => b.k === 'func');
  if (!compiled.ok) return { ok: false, rattle: null, checked: false, note: RATTLE_WRITE_NOTE, functions: [], problem: `Thunder could not read the program: ${compiled.diagnostics.find((d) => d.severity === 'error')?.message ?? 'it has a mistake'}` };
  const sets = (Array.isArray(claims) ? claims : claims ? [claims] : []).map((s) => s.claims && s.schema == null && s.ok != null ? s.claims : s);
  // A function's own Needs and Promise lines are its claims too: with a claims file for it as well, both are written.
  const own = new Map(inlineClaimSets(compiled.program, file ?? 'rule.thunder').map((s) => [key(s.rule.name), s]));
  const setFor = (f) => {
    const a = sets.find((s) => key(s.rule?.name ?? '') === key(f.name)) ?? null, b = own.get(key(f.name)) ?? null;
    if (!a || !b) return a ?? b;
    return { ...a, given: [...(a.given ?? []), ...b.given], claims: [...(a.claims ?? []), ...b.claims.filter((c) => !(a.claims ?? []).some((x) => key(x.id) === key(c.id)))] };
  };
  const functions = [];

  if (original != null) {
    const first = reading ?? null; if (!first?.functions) return { ok: false, rattle: null, checked: false, note: RATTLE_WRITE_NOTE, functions: [], problem: 'Give the reading too: coreToRattle(core, { original, reading: codeToCore(original, "rattle") }).' };
    const parts = rattleParts(original), spans = spansOf(original, parts, first.functions.filter((x) => x.coreName));
    const before = compileCore(first.core), was = new Map((before.program?.body ?? []).filter((b) => b.k === 'func').map((b) => [b.name, b]));
    const edits = [];
    for (const f of funcs) {
      const o = first.functions.find((x) => key(x.coreName ?? '') === key(f.name)), span = o && spans.get(o.coreName), old = was.get(f.name);
      if (!o || !span) { functions.push({ name: f.text, line: f.line, written: false, kept: false, clauses: [], notes: [], why: 'It is not in the Rattle file. Thunder adds no function to a Rattle file: write its contract in Rattle first.' }); continue; }
      if (first.functions.filter((x) => key(x.coreName ?? '') === key(f.name)).length > 1) { functions.push({ name: f.text, line: span.line, written: false, kept: true, clauses: [], notes: [], why: 'Two functions of the Rattle file have this name, so Thunder cannot tell which one to write. The file keeps its own text.' }); continue; }
      const contract = (o.contract ?? []);
      if (old && sameTree(old.body, f.body) && sameTree(old.params, f.params)) { functions.push({ name: f.text, line: span.line, written: false, kept: true, clauses: contract.filter((c) => c.kind !== 'mark').map((c) => ({ kind: c.kind, name: c.name ?? null, text: c.code, kept: true })), notes: [] }); continue; }
      try {
        if (parts.clauses.some((c) => c.at >= span.open && c.at < span.end) || parts.ghosts.some((x) => x.at >= span.open && x.at < span.end)) no('its body has proof steps (prove! or ghost) that only Rattle understands: change it in Rattle', span.line);
        const w = writeFunction(core, f, { kept: { inputs: o.inputs ?? [], returnType: o.returnType ?? null } });
        edits.push({ from: span.open, end: span.end, text: ['{', ...w.body.map((l) => span.indent + l), `${span.indent}}`].join('\n') });
        functions.push({ name: f.text, line: span.line, written: true, kept: false, clauses: contract.filter((c) => c.kind !== 'mark').map((c) => ({ kind: c.kind, name: c.name ?? null, text: c.code, kept: true })), notes: ['Its marks, signature, and contract are the file\'s own text. The body is new: a proof that names the old body\'s steps has to be redone in Rattle.'] });
      } catch (e) { if (!(e instanceof No)) throw e; functions.push({ name: f.text, line: span.line, written: false, kept: true, clauses: [], notes: [], why: `Not rewritten, so the Rattle file still has the old body: ${e.message}${e.line ? ` (Thunder line ${e.line})` : ''}.` }); }
    }
    for (const o of first.functions) if (o.coreName && !funcs.some((f) => key(f.name) === key(o.coreName))) functions.push({ name: o.name, line: o.line, written: false, kept: true, clauses: [], notes: [], why: 'It is no longer in the Thunder. Thunder removes nothing from a Rattle file: take it out by hand.' });
    let rattle = original;
    for (const e of edits.sort((a, b) => b.from - a.from)) rattle = `${rattle.slice(0, e.from)}${e.text}${rattle.slice(e.end)}`;
    // Only a file Thunder changed carries its mark; an untouched one stays byte for byte.
    if (edits.length) rattle = `// Thunder rewrote the body of: ${functions.filter((f) => f.written).map((f) => snake(f.name)).join(', ')}. ${RATTLE_WRITE_NOTE}\n// Everything else in this file is as it was.\n${rattle}`;
    return { ok: functions.every((f) => !f.why), rattle, checked: false, note: RATTLE_WRITE_NOTE, functions };
  }

  const blocks = [], header = [`// Written by Thunder${file ? ` from ${file}` : ''}. ${RATTLE_WRITE_NOTE}`];
  for (const f of funcs) {
    try {
      const w = writeFunction(core, f, { set: setFor(f) });
      blocks.push([...w.notes.map((n) => `// ${n}`), ...(w.enumText ? [w.enumText, ''] : []), w.text].join('\n'));
      functions.push({ name: f.text, line: f.line, written: true, kept: false, clauses: w.clauses.map((c) => ({ ...c, inWords: clauseWords(c.text) != null, back: clauseCondition(c.text) })), notes: w.notes, left: w.left });
    } catch (e) { if (!(e instanceof No)) throw e; functions.push({ name: f.text, line: f.line, written: false, kept: false, clauses: [], notes: [], why: `${e.message[0].toUpperCase()}${e.message.slice(1)}${e.line ? ` (line ${e.line})` : ''}.` }); }
  }
  for (const s of sets) if (!funcs.some((f) => key(f.name) === key(s.rule?.name ?? ''))) functions.push({ name: s.rule?.name ?? '?', line: null, written: false, kept: false, clauses: [], notes: [], why: 'The claims are about a rule this program does not have.' });
  const other = (compiled.program?.body ?? []).filter((b) => b.k !== 'func' && b.k !== 'test');
  if (other.length) functions.push({ name: '(the rest of the file)', line: other[0].line ?? null, written: false, kept: false, clauses: [], notes: [], why: 'Only functions are written as Rattle: data types, saved data, and the steps a file runs are left out.' });
  const written = functions.filter((f) => f.written);
  return { ok: written.length > 0 && functions.every((f) => !f.why && !f.left?.length), rattle: written.length ? `${[...header, '', blocks.join('\n\n')].join('\n')}\n` : null, checked: false, note: RATTLE_WRITE_NOTE, functions };
}

/**
 * A Rattle file's contracts as Thunder claims, one claims file for each function that has a contract Thunder can say
 * exactly: `requires` is what is given, each `ensures` is a claim. `reading` is codeToCore(source, 'rattle').
 * Gives [{ function, claims (thunder-claims-v1), left: [{ kind, code, why }] }]. What `thunder prove` then says is about
 * Thunder's translation of the body, never about the Rattle proof.
 */
export function claimsFromRattle(reading, { file = 'rules.rt' } = {}) {
  const out = [];
  for (const f of reading.functions ?? []) {
    const contract = (f.contract ?? []).filter((c) => c.kind !== 'mark'); if (!contract.length || !f.coreName) continue;
    const given = [], claims = [], left = [], inputs = {};
    // A fixed-size number's range is part of what Rattle knows about it, so it is part of what Thunder is given.
    for (const p of f.inputs ?? []) { const m = /^([iu])(8|16|32|64|size)$/.exec(p.type ?? ''); if (!m) continue; const bits = BigInt(m[2] === 'size' ? 64 : m[2]); inputs[p.name] = m[1] === 'u' ? { kind: 'whole number', from: 0, to: String(2n ** bits - 1n) } : { kind: 'whole number', from: String(-(2n ** (bits - 1n))), to: String(2n ** (bits - 1n) - 1n) }; }
    for (const c of contract) {
      const back = c.kind === 'requires' || c.kind === 'ensures' ? clauseCondition(c.code) : null;
      if (!back) { left.push({ kind: c.kind, code: c.code, why: c.kind === 'requires' || c.kind === 'ensures' ? 'Thunder has no exact condition for it' : 'only requires and ensures become claims' }); continue; }
      if (c.kind === 'requires') { if (back.when || back.usesAnswer) { left.push({ kind: c.kind, code: c.code, why: 'a need that has an "if" in it' }); continue; } given.push(back.then); continue; }
      const n = claims.length + 1;
      claims.push({ id: (c.name ?? `${f.name}-${n}`).toUpperCase().replace(/_/g, '-'), says: `Rattle: ${c.says}`, ...(back.when ? { when: back.when } : {}), then: back.then });
    }
    if (claims.length) out.push({ function: f.name, claims: { schema: 'thunder-claims-v1', rule: { file, name: f.coreName }, ...(Object.keys(inputs).length ? { inputs } : {}), ...(given.length ? { given } : {}), claims }, left });
    else if (left.length) out.push({ function: f.name, claims: null, left });
  }
  return out;
}
