// Does a changed rule now let someone in who was kept out? Said only for a rule that reads as a permission, with
// every newly allowed case shown, and always as "possible": without a team's own claim (see claims.mjs), Thunder
// cannot know whether letting them in was the point of the change. Pure and browser-safe.
import { comparePlainRules } from './same.mjs';

const split = (s) => String(s ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').toLowerCase().trim().split(' ');
const YES = /^(allow|allowed|permit|permitted|grant|granted|authorized|accept|accepted|approve|approved|yes|true|ok)$/i;
const NO = /^(deny|denied|refuse|refused|reject|rejected|forbid|forbidden|block|blocked|unauthorized|disallow|disallowed|no|false)$/i;
// Answers that only a permission gives.
const ONLY_ACCESS = /^(allow|allowed|permit|permitted|grant|granted|authorized|deny|denied|forbid|forbidden|unauthorized|disallow|disallowed)$/i;
const ASKS = new Set(['can', 'may', 'allow', 'allowed', 'allows', 'authorize', 'authorized', 'authorization', 'permit', 'permitted', 'permission', 'permissions', 'access', 'grant', 'restrict', 'entitled']);
const WHO = new Set(['admin', 'administrator', 'owner', 'role', 'roles', 'org', 'organization', 'tenant', 'member', 'staff', 'permission', 'permissions', 'scope', 'scopes', 'user', 'auth', 'authenticated', 'login', 'logged', 'signed', 'session', 'token', 'superuser', 'moderator', 'editor', 'viewer', 'public', 'private', 'verified', 'mfa']);

/** Why this rule reads as a permission, or null. Both the rule and its facts (or its answers) must say so. */
export function readsAsAccess(name, rule) {
  const answers = [...rule.rules.map((r) => r.outcome), rule.otherwise].map(String);
  if (!answers.some((a) => YES.test(a)) || !answers.some((a) => NO.test(a))) return null;
  const asks = split(name).find((w) => ASKS.has(w)), who = rule.inputs.find((i) => split(i.id).some((w) => WHO.has(w)));
  const own = answers.filter((a) => ONLY_ACCESS.test(a));
  const why = [asks ? `its name says "${asks}"` : '', who ? `it asks about "${split(who.id).join(' ')}"` : '', own.length ? `it answers ${[...new Set(own)].join(' or ')}` : ''].filter(Boolean);
  return why.length >= 2 ? why : null;
}

/**
 * The cases a change newly lets through: { cases: [{ values, before, after }], why, complete }, or null when the rule
 * does not read as a permission or lets nobody new in.
 */
export function accessWidened(name, before, after) {
  const why = readsAsAccess(name, after) ?? readsAsAccess(name, before);
  if (!why) return null;
  const r = comparePlainRules(before, after, { all: 200 });
  const cases = (r.differences ?? []).filter((d) => NO.test(String(d.old)) && YES.test(String(d.new)));
  return cases.length ? { why, cases: cases.map((d) => ({ values: d.values, before: d.old, after: d.new })), inputs: r.inputs, complete: !r.capped && (r.differences.length < 200) } : null;
}
