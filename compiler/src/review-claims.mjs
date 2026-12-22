// A team's claims in a review: a change that breaks one is a risk, with every input found that breaks it.
//
// The claims of the old side decide. A change cannot lower its own requirement: if it also edits or removes a claim, the
// earlier claim is still checked, and the edit is shown for someone to approve. Edge cases only, no solver: a broken claim
// is certain (its example was run), and one that holds here is Tested. Pure: files in, items out.

import { CLAIMS_FILE, readClaims, testClaims, ranFor, claimModel, claimRunner, edgeCases, valuesFor, varsFor, shownExample, inlineClaims } from './claims.mjs';
import { mayHaveClaims } from './core/inline-claims.mjs';

const key = (s) => String(s).replace(/[_\s-]/g, '').toLowerCase();
import { valueOf } from './verify-model.mjs';

const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const folder = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
const MOST_EXAMPLES = 4;

/** Where a claims file's rule is, from the claims file's own folder. */
export const ruleAt = (claimsPath, set) => `${folder(claimsPath)}${set.rule.file}`.replace(/(^|\/)(\.\/)+/g, '$1');

// A claim that was broken before the change and is broken after it. Which cases are this change's doing?
//
//   before: approve up to 101     101 breaks "at most 100"          already broken, still is
//   after:  approve up to 1000    101, 999, 1000 break it           999 and 1000 are new: this change broke them
//
// Every edge case of either version (the limits of both) is tried on both versions, under the claim from before.
// The answer is about the cases tried, never about every input.

/**
 * before, after: { files, set } for the two versions, with the same claims. Gives { fresh: examples this change newly
 * breaks (each with `before`, what the rule gave before), newly, still, fixed, unknown: how many cases tried are newly
 * broken, broken on both sides, no longer broken, or could not be tried on the version from before }, or
 * { disagreement } when Thunder's model and its engine differ, or null when a version has no model.
 */
export function brokenOnBothSides(before, after, id, { most = 20000, examples = MOST_EXAMPLES } = {}) {
  const mO = claimModel(before.files, before.set), mN = claimModel(after.files, after.set);
  const cO = mO.ok && mO.claims.find((c) => c.id === id), cN = mN.ok && mN.claims.find((c) => c.id === id);
  if (!cO || !cN || cO.problem || cN.problem) return null;
  const inside = (m, v) => m.domain.every((t) => valueOf(t, v)) && m.given.every((g) => valueOf(g.term, v));
  const breaks = (m, c, v) => inside(m, v) && valueOf(c.reached, v) && valueOf(c.breaks, v);
  const seen = new Set(), found = [], count = { newly: 0, still: 0, fixed: 0, unknown: 0, tried: 0 };
  for (const m of [mN, mO]) for (const v of edgeCases(m, { most }).cases) {
    const values = valuesFor(m, v), k = JSON.stringify(values); if (seen.has(k)) continue; seen.add(k);
    // The same inputs for the other version: null when its inputs are not the same ones (then nothing is assumed).
    const vN = m === mN ? v : varsFor(mN, values), vO = m === mO ? v : varsFor(mO, values);
    count.tried++;
    const now = vN ? breaks(mN, cN, vN) : null, was = vO ? breaks(mO, cO, vO) : null;
    if (now && was === false) { count.newly++; found.push({ vN, vO }); } else if (now && was) count.still++; else if (now) count.unknown++; else if (was && now === false) count.fixed++;
  }
  // The examples shown are run in the engine on both versions: broken now, and not broken before.
  const runN = claimRunner(mN), runO = claimRunner(mO), fresh = [];
  for (const { vN, vO } of found.slice(0, examples)) {
    const r = runN(vN); if (r.failed || !r.agrees || !r.breaks(cN)) return { disagreement: r.values };
    const ran = inside(mO, vO) ? runO(vO) : null; if (ran && (ran.failed || !ran.agrees || ran.breaks(cO))) return { disagreement: r.values };
    fresh.push({ ...shownExample(mN, r), before: !ran ? 'not an input before' : ran.stops != null ? 'Stops' : ran.answer });
  }
  return { fresh, ...count };
}

/**
 * A promise callers keep, broken before and after: the examples that were not among those broken before. (A caller's
 * cases are its own; they are told apart by what was given, not replayed.)
 */
function callerCases(c, old) {
  const before = old?.claims?.find((o) => o.id === c.id && o.caller === c.caller); if (!before) return null;
  const key = (e) => `${e.says}|${e.gave ?? ''}`, had = new Set(before.examples.map(key)), fresh = c.examples.filter((e) => !had.has(key(e)));
  // (Only the examples kept are compared: when either side has more than were kept, the rest is not known.)
  const cut = c.broken > c.examples.length || before.broken > before.examples.length;
  return { fresh, newly: fresh.length, still: c.examples.length - fresh.length, fixed: 0, unknown: cut && !fresh.length ? 1 : 0, tried: c.tried };
}

/**
 * oldFiles, newFiles: the changed files with what is around them. touched: paths that changed, or whose meaning changed.
 * Gives { items, claims: [{ file, id, says, enforce, evidenceLevel, … }], blocked }.
 */
export function reviewClaims(oldFiles, newFiles, touched, make) {
  const was = new Map(oldFiles.map((f) => [f.path, f.source])), now = new Map(newFiles.map((f) => [f.path, f.source]));
  const items = [], claims = []; let blocked = false;
  const at = (path, set, files) => { const p = ruleAt(path, set), source = files.get(p); return { path: p, files: source == null ? [] : [{ path: p, source }], set: { ...set, rule: { ...set.rule, file: p } } }; };
  // One decision for each thing said: a claim that says "block" blocks when what is said is a risk. The words, the
  // item (`blocks`), and what is given back (`blocked`) all come from it.
  const add = (c, path, where, kind, severity, says, evidence, whenBlocking = '') => {
    const blocks = c?.enforce === 'block' && severity === 'risk'; if (blocks) blocked = true;
    items.push({ ...make(kind, severity, c ? `Claim ${c.id}` : `Claims about ${path}`, where, `${says}${blocks ? whenBlocking : ''}`, evidence), ...(blocks ? { blocks: true } : {}) });
    return blocks;
  };
  // One set of claims, on both sides of the change. `path` is the claims file, or for Needs and Promise lines the
  // Thunder file they are written in (`inline`: the function's name, and how a person finds each line).
  const one = (path, before, after, edited, inline = null) => {
    const set = before?.ok ? before.claims : after?.ok ? after.claims : null;
    if (after && !after.ok && edited) add(null, path, { file: path, line: 1 }, 'claim-unchecked', 'risk', inline ? `${path} cannot be read after this change, so the Needs and Promises of ${inline.name} cannot be either: ${after.problems[0]}${before?.ok ? ' The ones from before this change were checked instead.' : ''}` : `This claims file cannot be read: ${after.problems[0]}${before?.ok ? ' The claims from before this change were checked instead.' : ''}`);
    if (!set) return;
    const rulePath = inline ? path : ruleAt(path, set);
    if (!edited && !touched.has(rulePath)) return;
    const here = { file: path, line: inline ? set.inline?.line ?? 1 : 1 };
    const lineOf = (c) => (inline ? set.claims.find((x) => x.id === c.id)?.line ?? after?.claims?.claims?.find((x) => x.id === c.id)?.line ?? null : null);
    const named = (c) => (inline ? `${path}, line ${lineOf(c) ?? here.line}` : path);
    // 1. What this change does to the claims themselves.
    if (before?.ok && edited) {
      const next = new Map((after?.ok ? after.claims.claims : []).map((c) => [c.id, c]));
      const moved = after?.ok && (JSON.stringify(after.claims.inputs) !== JSON.stringify(set.inputs) || JSON.stringify(after.claims.given) !== JSON.stringify(set.given) || JSON.stringify(after.claims.assumes) !== JSON.stringify(set.assumes) || JSON.stringify(after.claims.rule) !== JSON.stringify(set.rule));
      for (const c of set.claims) {
        const n = next.get(c.id);
        if (!after) add(c, path, here, 'claim-changed', 'risk', inline ? `"${c.says}" is no longer promised: this change takes away the Needs and Promise lines of ${inline.name}. It was still checked here.` : `"${c.says}" is no longer claimed: this change removes ${path}. It was still checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: null });
        else if (after.ok && !n) add(c, path, here, 'claim-changed', 'risk', inline ? `The promise "${c.says}" was taken away (or renamed). It was still checked here.` : `"${c.says}" is no longer claimed. It was still checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: null });
        else if (n && (n.when !== c.when || n.then !== c.then || n.never !== c.never)) add(c, path, here, 'claim-changed', 'risk', `What this claims has changed. Someone who knows the rule should approve it. The claim from before was checked here.`, { before: [c.when ? `when ${c.when}` : 'always', c.then ?? `never ${c.never}`], after: [n.when ? `when ${n.when}` : 'always', n.then ?? `never ${n.never}`] });
        else if (n && c.enforce === 'block' && n.enforce !== 'block') add(c, path, here, 'claim-changed', 'risk', 'This change stops this claim from blocking. It still blocks here.');
      }
      if (moved) add(null, path, here, 'claim-changed', 'risk', inline ? `What ${inline.name} needs (its Needs lines) has changed. Someone who knows the rule should approve it. Its promises were checked with what it needed before.` : 'What these claims are about has changed: the rule, the inputs, what is given, or what is assumed. Someone who knows the rule should approve it. The claims from before were checked here.');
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
      const entry = { file: path, rule: { file: rulePath, name: set.rule.name, version: set.rule.version }, id: c.id, says: c.says, hash: c.hash ?? null, enforce: c.enforce, evidenceLevel: c.evidenceLevel, before: wasLevel, reason: c.reason ?? null, ...(inline ? { inline: true, line: lineOf(c) } : {}) };
      claims.push(entry);
      const where = { file: rulePath, line: c.line ?? lineOf(c) ?? r?.line ?? 1 }, about = { id: c.id, file: path, hash: c.hash ?? null, enforce: c.enforce, ...(inline ? { inline: true } : {}) };
      if (c.evidenceLevel === 'violated') {
        const already = wasLevel === 'violated';
        const gives = (e, mine) => (e.gave ? `line ${e.line} gives it ${e.gave}` : e.stops != null ? 'it stops' : e.moves ? `${mine ? 'this change' : 'it'} ${e.moves}` : `it gives ${e.answer}`);
        const also = (list, total) => (list.length > 1 ? ` Also when ${list.slice(1).map((e) => e.says).join(', or when ')}${total > list.length ? `, and ${total - list.length} more cases tried` : ''}.` : total > list.length ? ` And ${total - list.length} more cases tried.` : '');
        const end = ` The claim (${named(c)}): ${c.words}.${c.fix ? ` What to do: ${c.fix}` : ''}`;
        if (!already) {
          const first = c.examples[0], ran = !first.gave && wasLevel ? ranBefore(first.values) : null, prev = ran?.answer ?? null;
          entry.change = 'broken';
          entry.blocks = add(c, path, where, 'claim-broken', 'risk', `"${c.says}" ${wasLevel ? 'no longer holds' : 'does not hold'}: when ${first.says}, ${gives(first, !!wasLevel)}${prev != null && prev !== first.answer ? ` (${first.moves && ran.moves ? `before: ${ran.moves}` : `was ${prev}`})` : ''}.${also(c.examples, c.broken)}${end}`,
            { claim: about, counterexample: { facts: first.says, before: prev ?? 'not known', ...(first.moves ? { moves: { before: ran?.moves ?? null, after: first.moves } } : {}), after: first.gave ? `Gives it ${first.gave}` : first.stops != null ? 'Stops' : first.answer, values: first.values }, examples: c.examples }, ' This claim blocks the change.');
          continue;
        }
        // Broken before and after. The cases this change newly breaks are its doing; the ones from before are not.
        const split = c.caller ? callerCases(c, old) : brokenOnBothSides(O, N, c.id);
        const counts = split && !split.disagreement ? { newlyBroken: split.newly, stillBroken: split.still, noLongerBroken: split.fixed, notCompared: split.unknown, tried: split.tried } : null;
        if (split?.newly) {
          const first = split.fresh[0], was = first.before != null && first.before !== first.answer ? ` (was ${first.before})` : '';
          entry.change = 'worse';
          entry.blocks = add(c, path, where, 'claim-broken', 'risk', `"${c.says}" was already broken before this change, and this change breaks it in more cases: when ${first.says}, ${gives(first, true)}${was}.${also(split.fresh, split.newly)}${split.still ? ` ${plural(split.still, 'case')} tried ${split.still === 1 ? 'was' : 'were'} already broken before, and still ${split.still === 1 ? 'is' : 'are'}.` : ''}${end}`,
            { claim: about, counterexample: { facts: first.says, before: first.before ?? 'not known', ...(first.moves ? { moves: { before: null, after: first.moves } } : {}), after: first.gave ? `Gives it ${first.gave}` : first.stops != null ? 'Stops' : first.answer, values: first.values }, examples: split.fresh, ...counts }, ' This claim blocks the change.');
        } else if (!split || split.disagreement || split.unknown) {
          // Nothing shows this change made it worse, and nothing shows it did not: said as it is, not as "the same".
          const why = split?.disagreement ? "Thunder's model and its engine disagree here. This is a problem in Thunder, not in your rule." : 'the cases that break it now could not be tried on the rule from before (its inputs are not the same).';
          entry.change = 'unknown';
          entry.blocks = add(c, path, where, 'claim-unchecked', 'risk', `"${c.says}" was already broken before this change, and still is: when ${c.examples[0].says}, ${gives(c.examples[0], false)}. Whether this change breaks it in more cases could not be checked: ${why}${end}`, { claim: about, examples: c.examples, ...counts }, ' This claim blocks the change until it can be.');
        } else {
          const first = c.examples[0];
          entry.change = split.fixed ? 'better' : 'still-broken'; entry.blocks = false;
          items.push(make('claim-broken', 'meaning', `Claim ${c.id}`, where, `"${c.says}" was already broken before this change, and still is: when ${first.says}, ${gives(first, false)}.${also(c.examples, c.broken)} This change breaks it in no more of the ${plural(split.tried, 'case')} tried${split.fixed ? `, and it now holds in ${split.fixed} where it was broken before` : ''}. Other inputs were not tried.${end}`,
            { claim: about, examples: c.examples, ...counts }));
        }
      } else if (c.evidenceLevel === 'unverified' && wasLevel !== 'unverified') { entry.change = 'unknown'; entry.blocks = add(c, path, where, 'claim-unchecked', 'risk', `"${c.says}" could not be checked after this change: ${c.reason}`, { claim: about }, ' This claim blocks the change until it can be.'); }
      else if (c.evidenceLevel === 'tested' && wasLevel === 'violated') {
        // The change mends it. Tested, as always here: the cases tried, not every input.
        entry.change = 'repaired'; entry.blocks = false;
        items.push(make('claim-repaired', 'meaning', `Claim ${c.id}`, where, `"${c.says}" was broken before this change, and holds now on ${c.all ? 'every case there is' : `all ${plural(c.tried, 'edge case')} tried (other inputs were not tried)`}. The claim (${named(c)}): ${c.words}.`, { claim: about }));
      }
    }
  };
  for (const path of [...new Set([...was.keys(), ...now.keys()])].filter((p) => CLAIMS_FILE.test(p)).sort()) {
    const before = was.has(path) ? readClaims(was.get(path)) : null, after = now.has(path) ? readClaims(now.get(path)) : null;
    one(path, before, after, was.get(path) !== now.get(path));
  }
  // Needs and Promise lines, function by function. A promise is matched by its name, so moving it changes nothing.
  for (const path of [...new Set([...was.keys(), ...now.keys()])].filter((p) => /\.thunder$/i.test(p) && (mayHaveClaims(was.get(p)) || mayHaveClaims(now.get(p)))).sort()) {
    if (!touched.has(path) && was.get(path) === now.get(path)) continue;
    const read = (source) => (source == null ? { ok: true, sets: [] } : inlineClaims(path, source, { rule: path.split('/').pop() }));
    const old = read(was.get(path)), fresh = read(now.get(path));
    const name = (x) => key(x.rule.name), names = [...new Set([...old.sets, ...fresh.sets].map(name))];
    for (const n of names) {
      const b = old.sets.find((x) => name(x) === n) ?? null; let a = fresh.sets.find((x) => name(x) === n) ?? null;
      if (b && a) {
        // The same promise keeps the id it had: found by its quoted name.
        const prior = new Map(b.claims.map((c) => [c.says.toLowerCase(), c.id])); let k = 0;
        a = { ...a, claims: a.claims.map((c) => ({ ...c, id: prior.get(c.says.toLowerCase()) ?? `${c.id.replace(/-\d+$/, '')}-NEW-${++k}` })) };
      }
      const strip = (x) => (x ? JSON.stringify({ given: x.given, claims: x.claims.map((c) => [c.id, c.says, c.when, c.then]) }) : null);
      const before = b ? { ok: true, claims: b } : null;
      const after = a ? { ok: true, claims: a } : fresh.ok ? null : { ok: false, problems: fresh.problems };
      one(path, before, after, strip(b) !== strip(a) || !fresh.ok, { name: (b ?? a).rule.name });
    }
    if (!fresh.ok && !names.length && mayHaveClaims(now.get(path))) one(path, null, { ok: false, problems: fresh.problems }, true, { name: path });
  }
  return { items, claims, blocked };
}

