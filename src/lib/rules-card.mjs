// A rules card: the rules a reading found, in plain words, as a link a person chose to share. The card holds the
// rule words only (what a function decides and its answers), never the code. It travels after # in the link, so
// it is never sent to a server, and the page that opens it treats every word as untrusted text.
import { encodeCode, decodeCode, MAX_LINK_LENGTH } from "./share-link.mjs";

export const CARD_VERSION = 1;
const MAX_DECISIONS = 5, MAX_RULES = 12, MAX_TEXT = 200;
const LANGUAGE = /^[a-z][a-z0-9+#-]{0,23}$/;

const text = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_TEXT);

/**
 * The card for a reading: its decisions (at most 5), each with its rules and otherwise, and the language.
 * @returns {{ v: 1, language: string, decisions: { name: string, rules: { when: string, result: string }[], otherwise: string | null }[] } | null}
 *   null when the reading decides nothing.
 */
export function cardFromReading(reading) {
  const decisions = (reading?.items ?? []).filter((i) => i.kind === "decision").slice(0, MAX_DECISIONS).map((d) => ({
    name: text(d.label ?? d.name),
    rules: (d.rules ?? []).slice(0, MAX_RULES).map((r) => ({ when: text(r.says), result: text(r.result) })),
    otherwise: d.otherwise ? text(d.otherwise.result) : null,
  })).filter((d) => d.rules.length || d.otherwise != null);
  if (!decisions.length) return null;
  const language = LANGUAGE.test(String(reading.language ?? "")) ? reading.language : "other";
  return { v: CARD_VERSION, language, decisions };
}

/** How many decisions a reading had that the card leaves out (it keeps the first 5). */
export const cardLeftOut = (reading) => Math.max(0, (reading?.items ?? []).filter((i) => i.kind === "decision").length - MAX_DECISIONS);

/**
 * A link for a card, or why there can't be one.
 * @returns {Promise<{ ok: true, url: string } | { ok: false, reason: "empty" | "too-long" }>}
 */
export async function buildCardUrl(origin, card) {
  if (!card?.decisions?.length) return { ok: false, reason: "empty" };
  const url = `${origin}/rules#c=${await encodeCode(JSON.stringify(card))}`;
  return url.length > MAX_LINK_LENGTH ? { ok: false, reason: "too-long" } : { ok: true, url };
}

/**
 * The card in a link's fragment, checked field by field: anything not of the card's shape is refused, and every
 * string is cut to its limit. null when the fragment holds no card.
 * @returns {Promise<{ ok: true, card: object } | { ok: false, reason: string } | null>}
 */
export async function parseCardFragment(hash) {
  const raw = new URLSearchParams(String(hash ?? "").replace(/^#/, "")).get("c");
  if (!raw) return null;
  const damaged = { ok: false, reason: "This link's rules are damaged, often because the link was cut short when it was copied. Ask for the link again." };
  let data;
  try { data = JSON.parse(await decodeCode(raw)); } catch (e) {
    return e instanceof Error && /browser/.test(e.message) ? { ok: false, reason: e.message } : damaged;
  }
  const isText = (s) => typeof s === "string";
  if (!data || data.v !== CARD_VERSION || !Array.isArray(data.decisions) || !data.decisions.length || data.decisions.length > MAX_DECISIONS) return damaged;
  const decisions = [];
  for (const d of data.decisions) {
    if (!d || !isText(d.name) || !Array.isArray(d.rules) || d.rules.length > MAX_RULES || !(d.otherwise === null || isText(d.otherwise))) return damaged;
    if (!d.rules.every((r) => r && isText(r.when) && isText(r.result))) return damaged;
    decisions.push({ name: text(d.name), rules: d.rules.map((r) => ({ when: text(r.when), result: text(r.result) })), otherwise: d.otherwise === null ? null : text(d.otherwise) });
  }
  const language = isText(data.language) && LANGUAGE.test(data.language) ? data.language : "other";
  return { ok: true, card: { v: CARD_VERSION, language, decisions } };
}
