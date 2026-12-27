// One reading of "Expect … to be …" for the engine and all six code generators.
// The caller binds the subject once. Each step checks one bound and can stop the
// test before the next bound (which can itself call a function) is evaluated.
const OPS = { '==': 'is', '!=': 'is not', '>=': 'at least', '<=': 'at most', '>': 'more than', '<': 'less than' };
const LIMIT = {
  '>': 'excludes the lower limit', '>=': 'includes the lower limit',
  '<': 'excludes the upper limit', '<=': 'includes the upper limit',
};

export function valueChecks(s) {
  const raw = (s.raw ?? 'Expect').trim();
  if (s.mode === 'cmp') return [{ op: 'contains', full: 'contains', want: s.want, text: raw }];
  const parts = [];
  let first = s.check;
  while (first.k === 'bin' && first.op === 'and') {
    parts.push(first.r);
    first = first.l;
  }
  parts.push(first);
  return parts.reverse().map((part, i) => {
    const neg = part.k === 'not';
    const c = neg ? part.e : part;
    let op, want = null;
    if (c.k === 'cmp') { op = OPS[c.op]; want = c.r; }
    else if (c.k === 'adj') op = c.adj;
    else if (c.k === 'isNothing') op = c.neg ? 'not nothing' : 'nothing';
    else if (c.k === 'between') op = 'between';
    else if (c.k === 'contains') { op = 'in'; want = c.l; }
    if (!op) throw new Error(`Unsupported Expect condition: ${c.k}`);
    const limit = LIMIT[c.op];
    const text = parts.length === 1 ? raw : `${raw} (check ${i + 1} of ${parts.length}${limit ? ' ' + limit : ''})`;
    return { op, full: neg ? `not ${op}` : op, want, lo: c.lo, hi: c.hi, text };
  });
}
