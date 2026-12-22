// JavaScript and TypeScript numbers, as JavaScript reads them.

/**
 * A JavaScript number is one double however it is spelled: 1.00 and 1 are the same number, and 1.50 prints as 1.5.
 * So a plain decimal literal is read as the number JavaScript gives (as written when that is not plain, as 1e21).
 */
export function jsNumber(text) {
  const t = String(text).trim(), plain = t.replace(/(?<=\d)_(?=\d)/g, '');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(plain) || !/[.eE]/.test(plain)) return text;
  const said = String(Number(plain));
  return /^-?\d+(?:\.\d+)?$/.test(said) ? said : text;
}
