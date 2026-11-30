// The status tables (a "| Capability | Status |" table in README.md and in docs/manifesto.md) take every label from
// the capability manifest: each row's status cell carries its key, "| Available <!-- capability:thunderCore --> |".

const MARK = /\|\s*([A-Z][A-Za-z ]*?)\s*<!--\s*capability:(\w+)\s*-->\s*\|/g;

/**
 * Problems in one file's status labels, as [line number, words]. `required`: the file must have a status table, and
 * every row in it must carry a mark (each file on its own, so one file's marks never cover for another's).
 */
export function statusMarkProblems(text, { status, label, required = false }) {
  const problems = [];
  const lines = text.split('\n');
  let rows = 0;
  lines.forEach((line, i) => {
    for (const m of line.matchAll(MARK)) {
      const s = status.get(m[2]);
      if (!s) problems.push([i + 1, `capability:${m[2]} is not in src/lib/capabilities.ts`]);
      else if (label[s] !== m[1]) problems.push([i + 1, `says "${m[1]}" but src/lib/capabilities.ts marks ${m[2]} as "${label[s]}"`]);
    }
    if (!required || !/^\|\s*Capability\s*\|\s*Status\s*\|\s*$/.test(line)) return;
    for (let k = i + 2; k < lines.length && /^\s*\|/.test(lines[k]); k++) {
      rows++;
      if (!/<!--\s*capability:\w+\s*-->\s*\|\s*$/.test(lines[k])) problems.push([k + 1, 'this status has no <!-- capability:key --> mark, so it can drift from src/lib/capabilities.ts']);
    }
  });
  if (required && !rows) problems.push([1, 'the "| Capability | Status |" table is missing']);
  return problems;
}
