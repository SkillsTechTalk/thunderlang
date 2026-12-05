import { track } from "@vercel/analytics";

// What a visitor who allowed counting is counted for (src/components/SiteAnalytics.tsx). Never code, names, or where a
// shared reading came from.

/** A page's address as it is counted: no `#…` (a shared reading's code), and shared readings (`/r/owner/repo/…`) are all "/r". */
export function countedUrl(href: string): string {
  const u = new URL(href);
  const path = /^\/r(?:\/|$)/.test(u.pathname) ? "/r" : u.pathname;
  return u.origin + path + (path === "/r" ? "" : u.search);
}

export type ReadKind = "own" | "example" | "folder" | "typed" | "change"; // (shared readings, /r, are not counted)
type Gtag = (command: "event", name: string, params: Record<string, string>) => void;
const counted = new Set<string>();

/** A person read code in Thunder: what kind of reading and its language, once each per visit to a page. */
export function countReading(kind: ReadKind, language: string | null | undefined) {
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  if (!gtag) return; // (not allowed, or not the real site)
  const lang = language && /^[a-z+#-]{1,24}$/i.test(language) ? language : "other";
  const key = `${window.location.pathname}|${kind}|${lang}`;
  if (counted.has(key)) return;
  counted.add(key);
  gtag("event", "thunder_reading", { reading_kind: kind, reading_language: lang, page_location: countedUrl(window.location.href) });
  // The same count in Vercel Web Analytics (loaded only after the same "yes"), so the weekly number can be read
  // without Google: the event's name and two words, never code.
  track("thunder_reading", { kind, language: lang });
}

/** A person answered a Thunder Challenge: which issue, and whether their pick was the one that differs. */
export function countChallenge(issue: number, right: boolean) {
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  if (!gtag) return;
  const key = `challenge|${issue}`;
  if (counted.has(key)) return;
  counted.add(key);
  gtag("event", "thunder_challenge", { issue: String(issue), answer: right ? "right" : "wrong" });
  track("thunder_challenge", { issue, answer: right ? "right" : "wrong" });
}

/** A person made a share link (only the kind: never what it holds). */
export function countShare(kind: "rules") {
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  if (!gtag) return;
  gtag("event", "thunder_share", { share_kind: kind });
  track("thunder_share", { kind });
}
