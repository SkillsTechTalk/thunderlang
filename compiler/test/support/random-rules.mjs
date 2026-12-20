// Random small Thunder rules, from a seed: for checking the model of a rule (verify-model.mjs) against the engine.
export const rng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export function randomRule(seed) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], small = () => pick([-3, -2, -1, 0, 1, 2, 3, 5]);
  const cash = () => pick(['$0', '$1', '$0.5', '$2.25', '$0.01', '$3', '-$1', '-$0.75']);
  const whole = (d = 0) => (d > 1 || r() < 0.5 ? pick(['count', 'count', 'extra', String(Math.abs(small()))]) : pick([() => `(${whole(d + 1)} + ${whole(d + 1)})`, () => `(${whole(d + 1)} - ${whole(d + 1)})`, () => `(${whole(d + 1)} * ${pick([2, 3])})`, () => `(${whole(d + 1)} / ${pick([2, 3, 4])} rounded down)`, () => `(${whole(d + 1)} mod ${pick([2, 3])})`])());
  const money = (d = 0) => (d > 1 || r() < 0.5 ? pick(['amount', 'amount', 'fee', cash()]) : pick([() => `(${money(d + 1)} + ${money(d + 1)})`, () => `(${money(d + 1)} - ${money(d + 1)})`, () => `(${money(d + 1)} * ${pick(['2', '10%', '0.5', '12.5%'])})`, () => `(${money(d + 1)} / ${pick([2, 4, 5, 8])})`, () => `(round ${pick(['amount', 'fee', '(amount * 12.5%)', '(amount / 8)'])} to ${pick([0, 1, 2])} places)`])());
  const cond = (d = 0) => (d > 2 || r() < 0.4 ? pick([() => `(${whole(1)} is ${pick(['at least', 'at most', 'more than', 'less than', 'not'])} ${whole(1)})`, () => `${money(1)} is ${pick(['at least', 'at most', 'more than', 'less than', 'not'])} ${money(1)}`, () => pick(['member', 'not member', 'member is no']), () => `kind is ${pick(['', 'not '])}"${pick(['a', 'b'])}"`, () => `${whole(1)} is between ${small() < 0 ? 0 : 1} and ${pick([2, 4])}`, () => `${money(1)} is ${pick(['positive', 'negative', 'zero'])}`, () => `(check with ${whole(1)})`])() : pick([() => `(${cond(d + 1)} and ${cond(d + 1)})`, () => `(${cond(d + 1)} or ${cond(d + 1)})`, () => `not (${cond(d + 1)})`])());
  const answer = () => pick([() => `"${pick(['yes', 'no', 'maybe'])}"`, () => whole(), () => money(), () => cond(1)]);
  const kind = answer(); // one kind of answer for the whole rule
  const block = (ind, n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const c = r(), p = ' '.repeat(ind);
      if (c < 0.25) out.push(`${p}Give ${kind()} when ${cond()}`);
      else if (c < 0.4) out.push(`${p}Set extra to ${whole()}`);
      else if (c < 0.5) out.push(`${p}Increase fee by ${money(1)}`);
      else if (c < 0.6) out.push(`${p}Set fee to ${money()}`);
      else if (c < 0.67) out.push(`${p}If ${cond(1)}:`, `${p}  Stop with "no"`);
      else { out.push(`${p}If ${cond()}:`, ...block(ind + 2, 1 + Math.floor(r() * 2))); if (r() < 0.5) out.push(`${p}Otherwise:`, ...block(ind + 2, 1)); }
    }
    return out;
  };
  return `To check with n as whole number:\n  Give yes when n is ${pick(['more than', 'at most'])} ${pick([0, 1, 3])}\n  Give n is ${pick([-1, 2])}\n\nTo decide:\n  Receive amount as money, count as whole number, member as yes/no, kind as text\n  Set extra to ${pick([0, 1, 2])}\n  Set fee to ${pick(['$0', '$1', '$0.25'])}\n${block(2, 2 + Math.floor(r() * 3)).join('\n')}\n  Give ${kind()}\n`;
}
