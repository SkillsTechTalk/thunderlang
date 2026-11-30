// Links between the docs are written for GitHub ("./meaning.md"); on the site each doc is a page ("/docs/meaning").
const REPO = "https://github.com/SkillsTechTalk/thunderlang/blob/main/";

/** Where a link in docs/<name>.md goes on the site: another doc's page, a file of the repository on GitHub, or as written. */
export function docHref(href) {
  const s = String(href ?? "");
  if (!s || /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(s)) return s;
  const doc = /^(?:\.\/)?([\w-]+)\.md(#.*)?$/.exec(s);
  if (doc) return `/docs/${doc[1]}${doc[2] ?? ""}`;
  return new URL(s, `${REPO}docs/`).href;
}
