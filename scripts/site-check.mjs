#!/usr/bin/env node
// Check the built site, not a second hand-maintained route catalog. Dynamic content routes
// are checked for an existing handler; their remote content is not fetched by this check.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
const base = path.resolve(".next/server/app");
if (!existsSync(base))
  throw new Error("Build the site before running site:check.");
const walk = (p) =>
  readdirSync(p, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? walk(path.join(p, f.name)) : [path.join(p, f.name)],
  );
const files = walk(base).filter((p) => p.endsWith(".html"));
const routes = new Map(
  files.map((p) => [
    ("/" + path.relative(base, p).replace(/\.html$/, "")).replace(
      /^\/index$/,
      "/",
    ),
    p,
  ]),
);
const app = Object.keys(
  JSON.parse(readFileSync(".next/server/app-paths-manifest.json", "utf8")),
).map((p) => p.replace(/\/(page|route)$/, "") || "/");
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = app.map(
  (p) =>
    new RegExp(
      "^" +
        p
          .split("/")
          .map((part) =>
            part.startsWith("[...")
              ? ".+"
              : part.startsWith("[[")
                ? ".*"
                : part.startsWith("[")
                  ? "[^/]+"
                  : escape(part),
          )
          .join("/") +
        "$",
    ),
);
let links = 0;
const missing = new Map();
for (const [route, file] of routes) {
  const html = readFileSync(file, "utf8");
  for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
    const url = new URL(
      href.replaceAll("&amp;", "&"),
      "https://thunderlang.dev" + route,
    );
    if (url.origin !== "https://thunderlang.dev") continue;
    const p = decodeURIComponent(url.pathname).replace(/\/$/, "") || "/";
    links++;
    if (
      routes.has(p) ||
      existsSync(path.resolve("public", "." + p)) ||
      patterns.some((pattern) => pattern.test(p))
    )
      continue;
    if (!missing.has(p)) missing.set(p, new Set());
    missing.get(p).add(route);
  }
}
// These are the entry points people will share. Each must be rendered and name its own
// canonical URL rather than inheriting the home page (the old beginner route did that).
const entryPoints = [
  "/",
  "/learn",
  "/learn/start",
  "/learn/read",
  "/learn/prove",
  "/playground",
  "/playground/programs",
  "/playground/missions",
  "/examples",
  "/install",
  "/language",
  "/docs",
  "/roadmap",
];
for (const route of entryPoints) {
  const file = routes.get(route);
  if (!file) throw new Error(`Entry point was not rendered: ${route}`);
  const html = readFileSync(file, "utf8");
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/);
  if (
    !canonical ||
    (new URL(canonical[1]).pathname.replace(/\/$/, "") || "/") !== route
  )
    throw new Error(`Wrong canonical URL on ${route}`);
  if ((html.match(/<main\b/g) || []).length !== 1)
    throw new Error(`Expected one main landmark on ${route}`);
  if (route === "/") {
    // Lead with the language itself. The transfer challenge comes later.
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? "";
    const hero = main.match(/<section\b[\s\S]*?<\/section>/)?.[0] ?? "";
    if (
      !hero.includes('id="write"') ||
      !hero.includes("boxes.thunder") ||
      !hero.includes("<output") ||
      !hero.includes('href="/playground/programs#code=')
    )
      throw new Error("The homepage must open with the program, result and editable playground link.");
    if (main.indexOf('id="one-amount"') < main.indexOf(hero) + hero.length)
      throw new Error("Keep the transfer challenge after the homepage program.");
  }
}
if (missing.size) {
  console.error(
    [...missing]
      .map(([href, pages]) => `${href} linked from ${[...pages].join(", ")}`)
      .join("\n"),
  );
  process.exitCode = 1;
} else
  console.log(
    `site-check: ${routes.size} rendered pages, ${links} internal links resolve, ${entryPoints.length} entry-point canonicals and landmarks checked. Dynamic content availability is not checked.`,
  );
