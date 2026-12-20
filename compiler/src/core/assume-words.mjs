// What a Core program assumes, said short enough to read next to the program. The full reason (why the original
// language could differ) stays in --json; the program itself carries only the claim: "items is a list".

/** One assumption's claim, without the reason: parentheses and a "; …" explanation are left out. */
export function briefAssumption(says) {
  let s = String(says);
  // ("score and 90 are numbers when compared with >=": a written number is one; only the other side is assumed.)
  const cmp = /^(.+?) and (.+?) are numbers when compared with \S+$/.exec(s);
  if (cmp) {
    const lit = (t) => /^-?\d[\d_.]*$/.test(t);
    if (lit(cmp[2]) && !lit(cmp[1])) return `${cmp[1]} is a number`;
    if (lit(cmp[1]) && !lit(cmp[2])) return `${cmp[2]} is a number`;
    return `${cmp[1]} and ${cmp[2]} are numbers`;
  }
  for (let i = 0; i < 3; i++) s = s.replace(/\s*\([^()]*\)/g, '');
  return s.replace(/;\s.*$/, '').trim();
}

/**
 * Each function with `conditional` said: it is printed exactly, and only while what it assumes holds (true for the
 * inputs it assumes, not checked for any other). A function with nothing assumed, or one not exact, is not conditional.
 */
export const withConditions = (functions) => functions.map((f) => ({ ...f, conditional: !!f.exact && (f.assumptions?.length ?? 0) > 0 }));

/** A function's assumptions as one Core comment line: `# assumes: items is a list; score is a number`. */
export function assumesLine(assumptions, indent = '  ') {
  const said = [...new Set(assumptions.map((a) => briefAssumption(a.says)))];
  return said.length ? [`${indent}# assumes: ${said.join('; ')}`] : [];
}
