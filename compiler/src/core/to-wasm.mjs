// Small Thunder (small.mjs) as a WebAssembly module, written byte by byte. No other tool is needed. (docs/experiments.md)
//
// The module asks for nothing from outside: no imports, no memory. It can only be given values and give one back.
// A function that stops writes where (`site`) and with which value (`value`), then traps. Call it again and it starts fresh.
//   exports: one function for each Thunder function, and the globals `site`, `value`, `rounds` (how many rounds of loops are left)
// Browser-safe.
import { isWide } from './small.mjs';
import { MIN } from './small-run.mjs';

const I32 = 0x7f, I64 = 0x7e, NONE = 0x40, ty = (k) => (isWide(k) ? I64 : I32);
const u = (n) => { const out = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n); return out; };
const sl = (n) => { const out = []; let v = BigInt(n); for (;;) { const b = Number(v & 0x7fn); v >>= 7n; if ((v === 0n && !(b & 0x40)) || (v === -1n && b & 0x40)) { out.push(b); return out; } out.push(b | 0x80); } };
const many = (xs) => { const out = u(xs.length); for (const x of xs) for (const b of x) out.push(b); return out; };
const text = (t) => { const b = [...new TextEncoder().encode(t)]; return [...u(b.length), ...b]; };
const section = (id, body) => [id, ...u(body.length), ...body];
const SITE = 0, VALUE = 1, ROUNDS = 2;
const get = (i) => [0x20, ...u(i)], set = (i) => [0x21, ...u(i)], i32 = (n) => [0x41, ...sl(n)], i64 = (n) => [0x42, ...sl(n)], gset = (i) => [0x24, ...u(i)], gget = (i) => [0x23, ...u(i)];
const IF = [0x04, NONE], END = [0x0b], TRAP = [0x00], halt = (site) => [...site, ...gset(SITE), ...TRAP];

// Checked arithmetic: a and b are 0 and 1, the site for "too big" is 2, for "divided by zero" 3. `r` is the answer, local 4.
const [A, B, TOO, ZERO, R] = [0, 1, 2, 3, 4].map(get), keep = set(4), op = (c) => [c];
const ADD = op(0x7c), SUB = op(0x7d), MUL = op(0x7e), DIV = op(0x7f), REM = op(0x81), AND = op(0x83), XOR = op(0x85), LT = op(0x53), EQ = op(0x51), NE = op(0x52), EQZ = op(0x50), BOTH = op(0x71), EITHER = op(0x72);
const tooBig = [...IF, ...halt(TOO), ...END], noZero = [...B, ...EQZ, ...IF, ...halt(ZERO), ...END], atEdge = [...A, ...i64(MIN), ...EQ, ...B, ...i64(-1), ...EQ, ...BOTH];
const signs = [...R, ...i64(0), ...NE, ...A, ...B, ...XOR, ...i64(0), ...LT, ...BOTH]; // (something is left over, and the signs differ)
const HELP = {
  add: [...A, ...B, ...ADD, ...keep, ...A, ...R, ...XOR, ...B, ...R, ...XOR, ...AND, ...i64(0), ...LT, ...tooBig, ...R],
  sub: [...A, ...B, ...SUB, ...keep, ...A, ...B, ...XOR, ...A, ...R, ...XOR, ...AND, ...i64(0), ...LT, ...tooBig, ...R],
  // The smallest number times -1 is looked at first: dividing back to check would trap there.
  mul: [...A, ...i64(MIN), ...EQ, ...B, ...i64(-1), ...EQ, ...BOTH, ...A, ...i64(-1), ...EQ, ...B, ...i64(MIN), ...EQ, ...BOTH, ...EITHER, ...tooBig, ...A, ...B, ...MUL, ...keep, ...B, ...EQZ, 0x45, ...IF, ...R, ...B, ...DIV, ...A, ...NE, ...tooBig, ...END, ...R],
  quot: [...noZero, ...atEdge, ...tooBig, ...A, ...B, ...DIV],
  floor: [...noZero, ...atEdge, ...tooBig, ...A, ...B, ...REM, ...keep, ...A, ...B, ...DIV, ...signs, 0xac, ...SUB],
  rem: [...noZero, ...A, ...B, ...REM],
  mod: [...noZero, ...A, ...B, ...REM, ...keep, ...R, ...B, ...i64(0), ...signs, 0x1b, ...ADD], // (0x1b, select: b when the signs differ, else 0)
};
const CMP64 = { eq: 0x51, ne: 0x52, lt: 0x53, gt: 0x55, le: 0x57, ge: 0x59 }, CMP32 = { eq: 0x46, ne: 0x47 };

/** The module's bytes. Pass them to WebAssembly.instantiate, or runWasm below. */
export function toWasm(small) {
  const used = new Set(); const look = (steps) => { for (const s of steps) { if (s.op === 'arith') used.add(s.f); if (s.op === 'neg' || s.op === 'abs') used.add('sub'); for (const k of ['then', 'otherwise', 'body', 'next']) if (s[k]) look(s[k]); } }; small.functions.forEach((f) => look(f.steps));
  const helpers = Object.keys(HELP).filter((h) => used.has(h)), helper = (h) => [0x10, ...u(helpers.indexOf(h))], indexOf = new Map(small.functions.map((f, i) => [f.name, helpers.length + i]));
  const types = [[0x60, ...many([[I64], [I64], [I32], [I32]]), ...many([[I64]])], ...small.functions.map((f) => [0x60, ...many(f.inputs.map((p) => [ty(p.k)])), ...many([[ty(f.gives)]])])];

  const code = (f) => {
    const out = [], val = (v) => (v.c != null ? (isWide(v.k) ? i64(v.c) : i32(v.c)) : get(v.i)), put = (...parts) => { for (const p of parts) for (const b of p) out.push(b); };
    // labels: the blocks we are inside, from the outside in. A jump says how many to go out.
    const labels = [], jump = (to) => put([0x0c, ...u(labels.length - 1 - labels.lastIndexOf(to))]), loops = [];
    const block = (steps) => { for (const s of steps) step(s); };
    const step = (s) => {
      switch (s.op) {
        case 'copy': put(val(s.a), set(s.to)); return;
        case 'not': put(val(s.a), [0x45], set(s.to)); return;
        case 'step': put(get(s.to), i64(1), ADD, set(s.to)); return; // (never past the end: that was asked just before)
        case 'neg': put(i64(0), val(s.a), i32(s.site), i32(0), helper('sub'), set(s.to)); return;
        case 'abs': put(val(s.a), i64(0), LT, [0x04, I64], i64(0), val(s.a), i32(s.site), i32(0), helper('sub'), [0x05], val(s.a), END, set(s.to)); return;
        case 'arith': put(val(s.a), val(s.b), i32(s.site), i32(s.zero ?? 0), helper(s.f), set(s.to)); return;
        case 'cmp': put(val(s.a), val(s.b), [(isWide(s.a.k) ? CMP64 : CMP32)[s.f]], set(s.to)); return;
        case 'call': for (const a of s.args) put(val(a)); put([0x10, ...u(indexOf.get(s.name))], set(s.to)); return;
        case 'if': put(val(s.cond), IF); labels.push({}); block(s.then); if (s.otherwise.length) { put([0x05]); block(s.otherwise); } labels.pop(); put(END); return;
        case 'loop': {
          const L = { out: {}, again: {}, next: {} }; loops.push(L);
          put([0x02, NONE]); labels.push(L.out); put([0x03, NONE]); labels.push(L.again);
          put(gget(ROUNDS), i64(1), SUB, gset(ROUNDS), gget(ROUNDS), i64(0), LT, IF, halt(i32(s.long)), END);
          put([0x02, NONE]); labels.push(L.next); block(s.body); labels.pop(); put(END);
          block(s.next); jump(L.again); labels.pop(); put(END); labels.pop(); put(END); loops.pop(); return;
        }
        case 'leave': jump(loops.at(-s.loops).out); return;
        case 'skip': jump(loops.at(-1).next); return;
        case 'give': put(val(s.a), [0x0f]); return;
        case 'stop': put(val(s.a), isWide(s.a.k) ? [] : [0xad], gset(VALUE), halt(i32(s.site))); return;
        default: throw new Error(`No WebAssembly for "${s.op}".`);
      }
    };
    block(f.steps); put(TRAP, END); // (every way through has given an answer before this)
    const own = f.locals.slice(f.inputs.length).map((l) => [1, ty(l.k)]), all = [...many(own), ...out]; return [...u(all.length), ...all];
  };
  const help = helpers.map((h) => { const all = [...many([[1, I64]]), ...HELP[h], ...END]; return [...u(all.length), ...all]; });
  const globals = [[I32, 1, ...i32(0), ...END], [I64, 1, ...i64(0), ...END], [I64, 1, ...i64(0), ...END]];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, many(types)), ...section(3, many([...helpers.map(() => u(0)), ...small.functions.map((_, i) => u(i + 1))])), ...section(6, many(globals)),
    ...section(7, many([...small.functions.map((f) => [...text(f.name), 0, ...u(indexOf.get(f.name))]), ...['site', 'value', 'rounds'].map((n, i) => [...text(`thunder:${n}`), 3, ...u(i)])])),
    ...section(10, many([...help, ...small.functions.map(code)]))]);
}
