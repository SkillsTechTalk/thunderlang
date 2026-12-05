// Pages that moved: each old address keeps working forever and lands on the page that now does its job (backlog #8,
// "prune the doors"). next.config.mjs serves these; the sitemap and site map leave the old address out. A page's code
// stays in src/app for a month after its redirect goes live, then is removed; the redirect stays.
export const PAGE_REDIRECTS = [
  // 2026-12: the whole-app map prototype. Reading a whole folder is the folder reader; a whole repository, OpenThunder.
  { source: "/map", destination: "/read?mode=folder", permanent: true },
];
