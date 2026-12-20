// A team's claims in a review: a change that breaks one is a risk, with every input found that breaks it.
//
// The claims of the old side decide. A change cannot lower its own requirement: if it also edits or removes a claim, the
// earlier claim is still checked, and the edit is shown for someone to approve. Edge cases only, no solver: a broken claim
// is certain (its example was run), and one that holds here is Tested. Pure: files in, items out.

import { CLAIMS_FILE, readClaims, testClaims, ranFor } from './claims.mjs';

const folder = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
const MOST_EXAMPLES = 4;

/** Where a claims file's rule is, from the claims file's own folder. */
export const ruleAt = (claimsPath, set) => `${folder(claimsPath)}${set.rule.file}`.replace(/(^|\/)(\.\/)+/g, '$1');

/**
 * oldFiles, newFiles: the changed files with what is around them. touched: paths that changed, or whose meaning changed.
 * Gives { items, claims: [{ file, id, says, enforce, evidenceLevel, … }], blocked }.
 */
export function reviewClaims(oldFiles, newFiles, touched, make) {
  const was = new Map(oldFiles.map((f) => [f.path, f.source])), now = new Map(newFiles.map((f) => [f.path, f.source]));
  const items = [], claims = []; let blocked = false;
  const at = (path, set, files) => { const p = ruleAt(path, set), source = files.get(p); return { path: p, files: source == null ? [] : [{ path: p, source }], set: { ...set, rule: { ...set.rule, file: p } } }; };
  const add = (c, path, where, kind, severity, says, evidence) => { if (c?.enforce === 'block' && severity === 'risk') blocked = true; items.push(make(kind, severity, c ? `Claim ${c.id}` : `Claims about ${path}`, where, says, evidence)); };
  for (const path of [...new Set([...was.keys(), ...now.keys()])].filter((p) => CLAIMS_FILE.test(p)).sort()) {
    const before = was.has(path) ? readClaims(was.get(path)) : null, after = now.has(path) ? readClaims(now.get(path)) : null;
    const edited = was.get(path) !== now.get(path);
    const set = before?.ok ? before.claims : after?.ok ? after.claims : null;
    if (after && !after.ok && edited) add(null, path, { file: path, line: 1 }, 'claim-unchecked', 'risk', `This claims file cannot be read: ${after.problems[0]}${before?.ok ? ' The claims from before this change were checked instead.' : ''}`);
    if (!set) continue;
    const rulePath = ruleAt(path, set);
    if (!edited && !touched.has(rulePath)) continue;
    const here = { file: path, line: 1 };
    // 1. What this change does to the claims themselves.
    if (before?.ok && edited) {
      const next = new Map((after?.ok ? after.claims.claims : []).map((c) => [c.id, c]));
      const moved = after?.ok && (JSON.stringify(after.claims.inputs) !== JSON.stringify(set.inputs) || JSON.stringify(after.claims.given) !== JSON.stringify(set.given) || JSON.stringify(after.claims.assumes) !== JSON.stringify(set.assumes) || JSON.stringify(after.claims.rule) !== JSON.stringify(set.rule));
      for (const c of set.claims) {
        const n = next.get(c.id);
        if (!after) add(c, path, here, 'claim-changed', 'risk', `"${c.says}" is no longer claimed: this change removes ${path}. It was still checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: null });
        else if (after.ok && !n) add(c, path, here, 'claim-changed', 'risk', `"${c.says}" is no longer claimed. It was still checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: null });
        else if (n && (n.when !== c.when || n.then !== c.then || n.never !== c.never)) add(c, path, here, 'claim-changed', 'risk', `What this claims has changed. Someone who knows the rule should approve it. The claim from before was checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: [n.when ? `when ${n.when}` : 'always', n.then ?? `never ${n.never}`] });
        else if (n && c.enforce === 'block' && n.enforce !== 'block') add(c, path, here, 'claim-changed', 'risk', 'This change stops this claim from blocking. It still blocks here.');
      }
      if (moved) add(null, path, here, 'claim-changed', 'risk', 'What these claims are about has changed: the rule, the inputs, what is given, or what is assumed. Someone who knows the rule should approve it. The claims from before were checked here.');
    }
    // 2. Do the claims hold after the change? (And did they before: a claim broken for a while is not this change's doing.)
    const N = at(path, set, now), O = at(path, set, was);
    const check = (s) => (s.files.length ? testClaims(s.files, s.set, { examples: MOST_EXAMPLES }) : null);
    const r = check(N), old = check(O);
    const added = before?.ok && after?.ok && edited ? after.claims.claims.filter((c) => !set.claims.some((x) => x.id === c.id)) : [];
    const more = added.length ? check(at(path, { ...after.claims, claims: added }, now)) : null;
    const ranBefore = (values) => (old?.ok ? ranFor(O.files, O.set, values) : null);
    for (const [i, c] of [...(r?.claims ?? set.claims.map((x) => ({ ...x, evidenceLevel: 'unverified', reason: `${rulePath} is not there after this change.` }))), ...(more?.claims ?? [])].entries()) {
      const wasLevel = before?.ok && i < (r?.claims ?? set.claims).length ? old?.claims?.find((o) => o.id === c.id)?.evidenceLevel ?? null : null;
      claims.push({ file: path, rule: { file: rulePath, name: set.rule.name, version: set.rule.version }, id: c.id, says: c.says, hash: c.hash ?? null, enforce: c.enforce, evidenceLevel: c.evidenceLevel, before: wasLevel, reason: c.reason ?? null });
      const where = { file: rulePath, line: c.line ?? r?.line ?? 1 };
      if (c.evidenceLevel === 'violated') {
        const first = c.examples[0], ran = !first.gave && wasLevel && wasLevel !== 'violated' ? ranBefore(first.values) : null, prev = ran?.answer ?? null;
        const gives = (e) => (e.gave ? `line ${e.line} gives it ${e.gave}` : e.stops != null ? 'it stops' : e.moves ? `${wasLevel && wasLevel !== 'violated' ? 'this change' : 'it'} ${e.moves}` : `it gives ${e.answer}`);
        const says = `"${c.says}" ${wasLevel === 'violated' ? 'was already broken before this change, and still is' : wasLevel ? 'no longer holds' : 'does not hold'}: when ${first.says}, ${gives(first)}${prev != null && prev !== first.answer ? ` (${first.moves && ran.moves ? `before: ${ran.moves}` : `was ${prev}`})` : ''}.`
          + `${c.examples.length > 1 ? ` Also when ${c.examples.slice(1).map((e) => e.says).join(', or when ')}${c.broken > c.examples.length ? `, and ${c.broken - c.examples.length} more cases tried` : ''}.` : ''}`
          + ` The claim (${path}): ${c.words}.${c.fix ? ` What to do: ${c.fix}` : ''}${c.enforce === 'block' ? ' This claim blocks the change.' : ''}`;
        const already = wasLevel === 'violated';
        if (already) { items.push(make('claim-broken', 'meaning', `Claim ${c.id}`, where, says)); continue; }
        add(c, path, where, 'claim-broken', 'risk', says, { claim: { id: c.id, file: path, hash: c.hash, enforce: c.enforce }, counterexample: { facts: first.says, before: prev ?? 'not known', ...(first.moves ? { moves: { before: ran?.moves ?? null, after: first.moves } } : {}), after: first.gave ? `Gives it ${first.gave}` : first.stops != null ? 'Stops' : first.answer, values: first.values }, examples: c.examples });
      } else if (c.evidenceLevel === 'unverified' && wasLevel !== 'unverified') add(c, path, where, 'claim-unchecked', 'risk', `"${c.says}" could not be checked after this change: ${c.reason}${c.enforce === 'block' ? ' This claim blocks the change until it can be.' : ''}`, { claim: { id: c.id, file: path, hash: c.hash ?? null, enforce: c.enforce } });
    }
  }
  return { items, claims, blocked };
}

