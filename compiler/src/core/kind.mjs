// What kind of .thunder file is this: a mission (a specification the compiler checks) or a Thunder Core program
// (code that runs)? Decided by a fixed rule, never by guessing, in this order:
//   1. thunder new, a thunder.toml in the file's folder or above it, or --core: a program (src/core/cli.mjs).
//   2. Otherwise the file's first line that is not blank or a comment decides. A mission always starts with one of
//      the mission keywords, in lowercase, with at most a name after it ("mission Checkout", "service Billing",
//      "use product"). A line that cannot start a mission ("say "Hello"", "Set total to 0", "To greet:",
//      "A Trade has:", "Screen Today:", "Use csv as csv") means a program.
//      A first line that says more after the keyword ("mission Refund # v2", "title Pay once") is a mission too when the
//      file goes on as one (looseMission below): missions before 1.7 could start that way.
//   3. Anything that could be either (an empty file, or "use csv" alone) stays a mission, as before 1.7.
// Every mission written before this rule existed starts with a mission keyword, so none changes meaning.

/** The Thunder language version this compiler speaks (docs/spec-2.md). Every 2.x compiler runs every 2.x program. */
export const LANGUAGE_VERSION = '2';

/** The keywords a mission file's top-level blocks start with (the mission parser's own list, src/parse.mjs). */
export const MISSION_KEYWORDS = new Set([
  'mission', 'note', 'goal', 'why', 'requires', 'requires_skill', 'demonstrates', 'input', 'output', 'guarantees',
  'guarantee', 'never', 'constraints', 'invariant', 'assumptions', 'risks', 'target', 'style', 'verify', 'errors',
  'examples', 'service', 'api', 'event', 'database', 'architecture', 'selection', 'use', 'title', 'for', 'persona',
  'customer', 'problem', 'evidence', 'outcome', 'metric', 'scope', 'non_goal', 'owner', 'unknown', 'question',
  'assumption', 'experience', 'pattern', 'style_intent', 'decision', 'property', 'scenario', 'evaluation',
  'capability', 'interface', 'component', 'artifact', 'outcome_contract', 'release', 'result', 'learning', 'test',
  'data', 'waiver', 'command', 'on', 'lifecycle', 'always', 'eventually', 'until', 'conflict', 'implement',
  'requires_skills', 'approval', 'inferred', 'maps_to', 'needs_review', 'source', 'confidence',
]);

const bare = (line) => String(line).replace(/^﻿/, '');

/** The first line of `source` that is not blank or a comment, or null. (A byte order mark at the start is not text.) */
export function firstCodeLine(source) {
  for (const raw of bare(source).split(/\r?\n/)) {
    const line = raw.trim();
    if (line && !line.startsWith('#')) return { text: line, indented: raw.length > 0 && /^\s/.test(raw) };
  }
  return null;
}

/** A line that is a mission block's header and nothing else: a keyword in lowercase, with at most a name after it. */
const headerWord = (line) => {
  const m = /^([a-z_]+)(?:\s+([A-Za-z_][\w.-]*))?\s*$/.exec(line);
  return m && MISSION_KEYWORDS.has(m[1]) ? m[1] : null;
};

/** The functions a program defines ("To note the visit:" -> "note the visit"), in lowercase. */
const definedNames = (source) => [...source.matchAll(/^to\s+(.+?)\s*:/gim)].map((m) => m[1].toLowerCase().replace(/\s+/g, ' ').replace(/^(?:a|an|the)\s+/, ''));

/**
 * A mission whose first line says more than a header ("mission Refund # v2", "mission Café", "title Pay once",
 * "guarantee a payment is charged once"), as missions could before 1.7: its first word is a mission keyword in
 * lowercase, the line is not one Core has (Use … as, For each, Test "…", Never allow, or a call to a function this
 * file defines), and another line at the left edge is a mission block's header. No valid program has such a line.
 */
function looseMission(source, first) {
  const word = /^([a-z_]+)\b/.exec(first)?.[1];
  if (!word || !MISSION_KEYWORDS.has(word)) return null;
  if (/^(?:use\s+(?:"|.*\s(?:as|from)\s)|for\s+each\b|test\s+"|never\s+allow\b)/i.test(first)) return null;
  const names = definedNames(source);
  const calls = (line) => { const l = line.toLowerCase().replace(/\s+/g, ' '); return names.some((n) => l === n || l.startsWith(`${n} `) || l.startsWith(`${n}:`)); };
  if (calls(first)) return null;
  let seen = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!seen) { seen = true; continue; }
    const h = headerWord(line);
    if (h && h !== 'use' && !calls(line)) return word;
  }
  return null;
}

/**
 * 'mission' or 'program', from the file's text alone (rule 2 and 3 above), with the reason in words so a person
 * can see why: { kind, reason }.
 */
export function fileKind(source) {
  const text = bare(source);
  const first = firstCodeLine(text);
  if (!first) return { kind: 'mission', reason: 'the file has no lines yet' };
  const head = /^(Mission|Service|Event|API|Experience|Pattern):\s*\S/.exec(first.text);
  if (head && !first.indented) return { kind: 'mission', reason: `its first line is "${head[1]}: …"` };
  const word = headerWord(first.text) ?? looseMission(text, first.text);
  if (word) return { kind: 'mission', reason: `its first line starts with the mission keyword "${word}"` };
  return { kind: 'program', reason: `its first line ("${first.text.length > 40 ? `${first.text.slice(0, 40)}…` : first.text}") cannot start a mission` };
}

/** A Thunder Core program (not a mission) by its path and text: a .thunder file, by the rule above. */
export const isCoreProgram = (path, source) => /\.thunder$/i.test(path) && fileKind(source ?? '').kind === 'program';
