// Printed Core, written the short way a person would: the inputs on the "To" line (`To grade with score:`), and a
// "When" that holds one line as that line (`Give "A" when score is at least 90`). Same program, fewer lines.

import { marked, unmarked } from './comments.mjs';

const ONE = /^(?:Give|Stop with|Set|Say|Add|Remove|Increase|Decrease|Skip to the next one$|Leave the loop$)\b/;
const indentOf = (l) => l.length - l.trimStart().length;
// (" when " outside quotes: a line that already has one keeps its block, so a condition is never read twice.)
const hasWhen = (l) => / when /.test(l.replace(/"(?:\\.|[^"\\])*"/g, '""'));

export function beautifyCore(lines) {
  // `5 + (weight * 2)`: a product beside a plus or minus needs no brackets (text in quotes is left alone).
  const ATOM = '[A-Za-z_][\\w]*|\\d+(?:\\.\\d+)?';
  const product = new RegExp(`([+-] )\\(((?:${ATOM}) [*/] (?:${ATOM}))\\)(?=$| [+\\-]| when |,)|^(.*?\\bto |.*?\\bGive |.*?\\bby )\\(((?:${ATOM}) [*/] (?:${ATOM}))\\)(?= [+-] )`, 'g');
  const rows = lines.map(unmarked), from = rows.map((r) => r[1]); lines = rows.map((r) => r[0]); // (which source line each is from)
  const out = lines.map((l) => (/"/.test(l) ? l : l.replace(product, (m, op, a, lead, b) => (op ? `${op}${a}` : `${lead}${b}`))));
  // To grade:            ->  To grade with score:
  //   Receive score
  if (/^To .+:$/.test(out[0] ?? '') && /^ {2}Receive .+$/.test(out[1] ?? '') && !/^ {2}Receive /.test(out[2] ?? '') && !/:$/.test(out[1])) {
    out.splice(0, 2, `${out[0].slice(0, -1)} with ${out[1].trim().slice('Receive '.length)}:`);
    from.splice(1, 1);
  }
  // When score is at least 90:          ->  Give "A" when score is at least 90
  //   Give "A"                               Give "B" when score is at least 80
  // Otherwise when score is at least 80:     Give "C"
  //   Give "B"
  // Otherwise:
  //   Give "C"
  // (Only when every branch is one Give or Stop: each ends the function, so the order alone says "otherwise".)
  for (let i = 0; i < out.length; i++) {
    const m = /^(\s*)When (.+):$/.exec(out[i]);
    if (!m) continue;
    const ind = m[1], branches = [];
    let j = i, ok = true;
    while (j < out.length) {
      const head = out[j];
      const c = j === i ? m[2] : (/^Otherwise when (.+):$/.exec(head.slice(ind.length)) ?? [])[1] ?? (head === `${ind}Otherwise:` ? null : undefined);
      if (c === undefined || !head.startsWith(ind) || indentOf(head) !== ind.length) break;
      const body = out[j + 1];
      if (!body || indentOf(body) !== ind.length + 2 || !/^(?:Give|Stop with)\b/.test(body.trim()) || hasWhen(body) || (c && hasWhen(` ${c} `))) { ok = false; break; }
      const next = out[j + 2];
      if (next !== undefined && next.trim() && indentOf(next) > ind.length) { ok = false; break; }
      branches.push({ c, body: body.trim(), from: from[j + 1] });
      j += 2;
      if (c === null) break;
    }
    if (!ok || branches.length < 2) continue;
    from.splice(i, j - i, ...branches.map((b) => b.from));
    out.splice(i, j - i, ...branches.map((b) => `${ind}${b.body}${b.c ? ` when ${b.c}` : ''}`));
  }
  for (let i = 0; i < out.length - 1; i++) {
    const m = /^(\s*)When (.+):$/.exec(out[i]);
    if (!m) continue;
    const ind = m[1].length, body = out[i + 1], after = out[i + 2];
    if (indentOf(body) !== ind + 2 || !ONE.test(body.trim()) || /:$/.test(body) || hasWhen(body) || hasWhen(` ${m[2]} `)) continue;
    if (after !== undefined && after.trim() && (indentOf(after) > ind || (indentOf(after) === ind && /^Otherwise\b/.test(after.trim())))) continue;
    if (/^\s*#/.test(body)) continue;
    from.splice(i, 2, from[i + 1] ?? from[i]);
    out.splice(i, 2, `${m[1]}${body.trim()} when ${m[2]}`);
  }
  return out.map((l, i) => marked(l, from[i]));
}
