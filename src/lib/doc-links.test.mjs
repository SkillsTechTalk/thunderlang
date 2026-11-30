import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { docHref } from "./doc-links.mjs";

const DOCS = new URL("../../docs/", import.meta.url);

test("S2-30: a link between docs opens the other doc's page, and other files open on GitHub", () => {
  assert.equal(docHref("./meaning.md"), "/docs/meaning");
  assert.equal(docHref("spec-2.md#1-files"), "/docs/spec-2#1-files");
  assert.equal(docHref("../demo/checkout/README.md#x"), "https://github.com/SkillsTechTalk/thunderlang/blob/main/demo/checkout/README.md#x");
  for (const same of ["/docs/core", "#top", "https://example.com/a.md", "mailto:a@example.com"]) assert.equal(docHref(same), same);
});

test("S2-30: no link in the docs goes to a doc that is not there", () => {
  for (const f of readdirSync(DOCS).filter((x) => x.endsWith(".md"))) {
    const text = readFileSync(new URL(f, DOCS), "utf8").replace(/```[\s\S]*?```/g, "");
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const to = docHref(m[1]);
      const doc = /^\/docs\/([\w-]+)(?:#.*)?$/.exec(to);
      if (doc) assert.ok(existsSync(new URL(`${doc[1]}.md`, DOCS)), `${f}: ${m[1]}`);
      assert.ok(!/^\.{0,2}\/?[^/]*\.md/.test(to) || to.startsWith("https:"), `${f}: ${m[1]}`);
    }
  }
});
