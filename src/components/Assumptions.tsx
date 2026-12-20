// What a conversion takes for granted, listed next to its result. Shown wherever the site converts code,
// so "converted" is never read as "gives the same answer for every input" when it does not.
// Each assumption is short: the claim on one line, what follows from it on the next, then where it applies.
export type Assumption = { fn: string; line: number; says: string; brief: string };

const sentence = (text: string) => `${text.replace(/^./, (c) => c.toUpperCase())}.`;

/** "express is read as yes/no": a claim that opens with a name from the code keeps the name as written, in code colors. */
function named(claim: string) {
  const m = claim.match(/^(\S+)((?: and \S+)? (?:is|are) .*)$/);
  if (!m) return sentence(claim);
  const second = m[2].match(/^ and (\S+)(.*)$/);
  return <><span className="tok-id font-mono">{m[1]}</span>{second ? <> and <span className="tok-id font-mono">{second[1]}</span>{second[2]}</> : m[2]}.</>;
}

export function Assumptions({ items, original = "Python", className = "" }: { items: Assumption[]; original?: string; className?: string }) {
  if (!items.length) return null;
  // The same claim in several places is said once, with every place it applies.
  const groups = new Map<string, Assumption[]>();
  for (const a of items) groups.set(a.brief, [...(groups.get(a.brief) ?? []), a]);
  const one = groups.size === 1;
  return (
    <div className={`rounded-lg border border-amber-300/30 bg-amber-300/5 p-3 text-sm text-amber-100 ${className}`}>
      <p className="font-medium">{one ? "Assumed" : `Assumed (${groups.size})`}</p>
      <ul className="mt-2 space-y-3">
        {[...groups].map(([brief, where]) => {
          // "decimal numbers are exact here, so a long decimal can differ…": the claim, then what follows from it.
          const cut = brief.indexOf(", so ");
          const claim = cut < 0 ? brief : brief.slice(0, cut), follows = cut < 0 ? "" : brief.slice(cut + 2);
          return (
            <li key={brief}>
              <span className="block">{named(claim)}</span>
              {follows && <span className="block text-haze-200">{sentence(follows)}</span>}
              <span className="block text-xs text-haze-300">In {where.map((a, i) => <span key={i}>{i > 0 && ", "}<span className="tok-fn font-mono">{a.fn}</span>, line {a.line}</span>)}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-haze-300">Thunder does not check {one ? "this" : "these"} when the program runs. Where {one ? "it does" : "one does"} not hold, the result can differ from the {original}.</p>
    </div>
  );
}
