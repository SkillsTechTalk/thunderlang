import test from "node:test";
import assert from "node:assert/strict";
import { normalizeChoice, resolveTheme, THEME_SCRIPT, THEME_STORAGE_KEY } from "./theme.mjs";

test("nothing saved means Match my device", () => {
  assert.equal(normalizeChoice(null), "system");
  assert.equal(normalizeChoice("purple"), "system");
  assert.equal(normalizeChoice("light"), "light");
  assert.equal(normalizeChoice("dark"), "dark");
});

test("Match my device follows the device; Light and Dark ignore it", () => {
  assert.equal(resolveTheme("system", true), "light");
  assert.equal(resolveTheme("system", false), "dark");
  assert.equal(resolveTheme(undefined, true), "light");
  assert.equal(resolveTheme("light", false), "light");
  assert.equal(resolveTheme("dark", true), "dark");
});

test("the head script reads the saved choice and sets the resolved appearance", () => {
  const attrs = {};
  const metas = [{ setAttribute: (k, val) => (metas[0][k] = val) }];
  const saved = { [THEME_STORAGE_KEY]: "light" };
  const run = new Function("window", "document", "localStorage", THEME_SCRIPT);
  run(
    { matchMedia: () => ({ matches: false }) },
    { documentElement: { setAttribute: (k, val) => (attrs[k] = val), style: {} }, querySelectorAll: () => metas },
    { getItem: (k) => saved[k] ?? null },
  );
  assert.equal(attrs["data-theme"], "light");
  assert.equal(attrs["data-theme-choice"], "light");
  assert.equal(metas[0].content, "#F7F7FA");
});
