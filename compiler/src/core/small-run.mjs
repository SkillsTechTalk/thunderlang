// Runs a WebAssembly module that Thunder made, in a browser or in Node. This file stands on its own: `thunder experiment wasm`
// copies it beside the module. (docs/experiments.md)
//
//   const { call } = await runWasm(bytes, about);      // about: the .json file written beside the module
//   call('refund', [{ money: '99.50' }, 12n]);         // { gives: 'approve', kind: 'text' }
//   call('refund', [{ money: '1e99' }, 12n]);          // refused before it runs: not an amount of money

export const MIN = -(2n ** 63n), MAX = 2n ** 63n - 1n;

const cents = (v) => { const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(v).replace(/[$,]/g, '')); if (!m) throw new TypeError(`${v} is not an amount of money.`); const part = (m[3] ?? '').replace(/0+$/, ''); if (part.length > 2) throw new RangeError(`$${v} has a part of a cent, which does not fit here.`); return BigInt(m[2] + part.padEnd(2, '0')) * (m[1] ? -1n : 1n); };
export const dollars = (c) => { const a = (c < 0n ? -c : c).toString().padStart(3, '0'); return `${c < 0n ? '-' : ''}$${a.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',')}.${a.slice(-2)}`; };
/** What a program outside sees: whole number ↔ BigInt, money ↔ "12.50", yes/no ↔ true/false, text ↔ a string. */
export function edge(small) {
  const texts = [...small.texts], places = new Map(texts.map((t, i) => [t, i]));
  const textIn = (t) => { if (!places.has(t)) { places.set(t, texts.length); texts.push(t); } return places.get(t); };
  const into = (k, v) => {
    if (k === 'yesno') { if (typeof v !== 'boolean') throw new TypeError('Give true or false.'); return v ? 1 : 0; }
    if (k === 'text') { if (typeof v !== 'string') throw new TypeError('Give a text.'); return textIn(v); }
    if (k === 'whole' && typeof v !== 'bigint' && !Number.isSafeInteger(v)) throw new TypeError(`${v} is not a whole number.`);
    const n = k === 'money' ? cents(typeof v === 'object' && v ? v.money : v) : BigInt(v); if (n < MIN || n > MAX) throw new RangeError('This number needs more than 64 bits.'); return n;
  };
  const from = (k, v) => (k === 'yesno' ? !!Number(v) : k === 'text' ? texts[Number(v)] : k === 'money' ? { money: dollars(BigInt(v)).replace(/[$,]/g, '') } : BigInt(v));
  const say = (k, v) => (k === 'yesno' ? (Number(v) ? 'yes' : 'no') : k === 'text' ? texts[Number(v)] : k === 'money' ? dollars(BigInt(v)) : String(v));
  /** Where it stopped, in words: { code, says, line }, or { tooBig } / { tooLong }, which are this build's limits and not your program's. */
  const stopped = (n, value) => { const s = small.sites[n]; return s.why === 'too big' ? { tooBig: true, line: s.line } : s.why === 'too long' ? { tooLong: true, line: s.line } : { code: s.code, says: s.says.replace('{value}', () => say(s.kind, value)), line: s.line }; };
  return { into, from, say, stopped };
}

/** A module, ready to call: `call('refund', [...])` gives { gives } or { stops }. */
export async function runWasm(bytes, small, { rounds = 100000 } = {}) {
  const { instance } = await WebAssembly.instantiate(bytes), x = instance.exports, e = edge(small);
  const call = (name, args) => {
    const f = small.functions.find((g) => g.name === name); x['thunder:rounds'].value = BigInt(rounds);
    const given = f.inputs.map((p, i) => e.into(p.k, args[i]));
    try { const v = x[name](...given); return { gives: e.from(f.gives, v), says: e.say(f.gives, v), kind: f.gives }; }
    catch (err) { if (!(err instanceof WebAssembly.RuntimeError)) throw err; return { stops: e.stopped(x['thunder:site'].value, x['thunder:value'].value) }; }
  };
  return { call, edge: e };
}
