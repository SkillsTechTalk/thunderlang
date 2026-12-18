// Pages too heavy to download in the background. A link to one of them does not prefetch: /read carries Thunder's
// reader for every language (about 1.3 MB unpacked), which a visitor to another page may never open.
const HEAVY = ["/read"];

/** `false` for a link to a heavy page (no background download); `undefined` keeps Next.js's default for the rest. */
export function prefetchOf(href: string): false | undefined {
  const path = href.split(/[?#]/)[0];
  return HEAVY.includes(path) ? false : undefined;
}
