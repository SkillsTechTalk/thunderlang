// The one reader for every box on the site where a person types an amount or a number.
// It reads what people write (1000, 1,000, $250, 1,234.50) and nothing else: text it does not
// understand is never turned into some other number, and the reason says what to type instead.

const shown = (text) => `"${text.length > 24 ? `${text.slice(0, 24)}…` : text}"`;

/**
 * Read typed text as an amount. `money: false` reads a plain number (any decimals, no $).
 * Returns { ok: true, value, cents? } or { ok: false, why }, where `why` is a sentence for the person.
 */
export function readAmount(text, { money = true } = {}) {
  const thing = money ? 'an amount' : 'a number', like = money ? '1000 or 99.50' : '1000 or 2.5';
  const no = (why) => ({ ok: false, why });
  const t = String(text ?? '').trim();
  if (!t) return no(`Type ${thing}, like ${like}.`);
  const m = /^(-?)(\$?)(-?)([\d,]*)(?:\.(\d*))?$/.exec(t);
  if (!m || (m[1] && m[3]) || !/\d/.test(t)) return no(`Thunder can't read ${shown(t)} as ${thing}. Use digits, like ${like}.`);
  const [, minusA, dollar, minusB, whole, fraction = ''] = m;
  if (dollar && !money) return no('This is a plain number, so leave out the $.');
  if (whole.includes(',') && !/^[1-9]\d{0,2}(,\d{3})+$/.test(whole)) {
    return no(`Thunder can't read ${shown(t)} as ${thing}. Commas go between groups of three digits, like 1,000. ${money ? 'For cents use a point, like 7.31.' : 'For a decimal use a point, like 2.5.'}`);
  }
  if (money && fraction.length > 2) return no('Use at most two digits after the point, like 7.31.');
  const digits = whole.replace(/,/g, '').replace(/^0+(?=\d)/, '');
  if (digits.length + fraction.length > 15) return no('That is too long to keep exact here. Use 15 digits or fewer.');
  const sign = minusA || minusB ? -1 : 1, value = sign * Number(`${digits || '0'}.${fraction || '0'}`);
  if (!money) return { ok: true, value };
  return { ok: true, value, cents: sign * (Number(digits || '0') * 100 + Number(fraction.padEnd(2, '0'))) };
}
