// Two shared controls, rendered: the amount box (never hands on a number it did not read) and the analytics
// question (both answers equally easy, first in keyboard order, never over the control in use).
// The components are TypeScript, so they are transpiled here with the repo's own `typescript`, as in theme-switch.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const React = require("react");
const TestRenderer = require("react-test-renderer");
const { act } = TestRenderer;

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const dir = mkdtempSync(join(tmpdir(), "amount-field-"));
const url = (p) => pathToFileURL(p).href;
const reactUrl = url(require.resolve("react"));
function emit(name, file, imports) {
  let code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  code = `import React from "react";\n${code}`;
  for (const [from, to] of Object.entries({ react: reactUrl, ...imports })) code = code.split(`"${from}"`).join(`"${to}"`);
  const out = join(dir, name);
  writeFileSync(out, code);
  return out;
}
const stub = (name, body) => { const out = join(dir, name); writeFileSync(out, body); return out; };
test.after(() => rmSync(dir, { recursive: true, force: true }));

const amountField = emit("AmountField.mjs", join(SRC, "components/AmountField.tsx"), { "@/lib/amount.mjs": url(join(SRC, "lib/amount.mjs")) });
const textOf = (node) => (typeof node === "string" ? node : (node.children ?? []).map(textOf).join(""));

test("the amount box hands on the number it read, or nothing, and says why at the box", async () => {
  const { AmountField } = await import(url(amountField));
  const reads = [];
  let r;
  await act(async () => { r = TestRenderer.create(React.createElement(AmountField, { value: 100, money: true, label: "Try the amount", onRead: (n) => reads.push(n) })); });
  const input = () => r.root.findByType("input");
  const why = () => r.root.find((n) => n.props.id === input().props["aria-describedby"]);
  const type = async (value) => { await act(async () => { input().props.onChange({ target: { value } }); }); };

  assert.equal(input().props.value, "100"); assert.equal(input().props["aria-invalid"], false); assert.equal(textOf(why()), "");
  assert.equal(input().props["aria-label"], "Try the amount"); assert.equal(why().props["aria-live"], "polite");

  for (const [typed, value] of [["1000", 1000], ["1,000", 1000], ["$250", 250], ["1,234.50", 1234.5]]) {
    await type(typed);
    assert.equal(reads.at(-1), value, typed); assert.equal(input().props["aria-invalid"], false, typed); assert.equal(textOf(why()), "", typed);
    assert.equal(input().props.value, typed, "what was typed stays in the box");
  }
  for (const typed of ["1,23", "two hundred", "", "1e3"]) {
    await type(typed);
    assert.equal(reads.at(-1), null, `${typed}: no number is handed on`);
    assert.equal(input().props["aria-invalid"], true, typed);
    assert.ok(textOf(why()).length > 15, `${typed}: the reason is under the box`);
    assert.equal(input().props.value, typed, "what was typed is kept for correcting");
  }
  await type("1,23");
  assert.match(textOf(why()), /groups of three/);
  // The dollar sign in front is not shown twice.
  await type("$250");
  assert.equal(r.root.findAll((n) => n.type === "span" && n.props["aria-hidden"] === "true" && textOf(n) === "$").length, 0);
});

test("when the old number stays in use, the box says so", async () => {
  const { AmountField } = await import(url(amountField));
  let r;
  await act(async () => { r = TestRenderer.create(React.createElement(AmountField, { value: 100, money: true, label: "Limit", keeps: "The rule still uses $100.", onRead: () => {} })); });
  await act(async () => { r.root.findByType("input").props.onChange({ target: { value: "1,0" } }); });
  assert.match(textOf(r.root), /The rule still uses \$100\.$/);
});

// The analytics question.
const linkStub = stub("link.mjs", `import React from ${JSON.stringify(reactUrl)}; export default (p) => React.createElement("a", p);`);
const nothing = stub("nothing.mjs", `export const Analytics = () => null; export const SpeedInsights = () => null; export default () => null; export const countedUrl = (u) => u;`);
const analytics = emit("SiteAnalytics.mjs", join(SRC, "components/SiteAnalytics.tsx"), {
  "next/link": url(linkStub), "next/script": url(nothing), "@vercel/analytics/react": url(nothing), "@vercel/speed-insights/next": url(nothing), "@/lib/count": url(nothing),
});

function fakeSite() {
  const listeners = new Map(), style = new Map(), store = new Map();
  globalThis.window = {
    location: { hostname: "thunderlang.dev", reload() {} },
    addEventListener: (t, f) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: (t, f) => listeners.set(t, (listeners.get(t) ?? []).filter((g) => g !== f)),
    dispatchEvent: (e) => { for (const f of listeners.get(e.type) ?? []) f(e); return true; },
  };
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const onDocument = new Map(), scrolled = [];
  globalThis.window.scrollBy = (to) => scrolled.push(to.top);
  globalThis.document = { cookie: "", activeElement: null,
    addEventListener: (t, f) => onDocument.set(t, f), removeEventListener: (t) => onDocument.delete(t), documentElement: { style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k) } } };
  globalThis.ResizeObserver = class { constructor(f) { this.f = f; } observe(el) { this.f([{ target: el }]); } disconnect() {} };
  return { style, store, onDocument, scrolled };
}

test("No thanks is as easy as Allow, and the page keeps room for the question", async () => {
  const { style, store, onDocument, scrolled } = fakeSite();
  const { SiteAnalytics } = await import(url(analytics));
  let r;
  const node = { offsetHeight: 120, focus() {}, contains: (el) => el === "inside", getBoundingClientRect: () => ({ top: 680 }) };
  await act(async () => { r = TestRenderer.create(React.createElement(SiteAnalytics), { createNodeMock: () => node }); });
  const buttons = r.root.findAll((n) => n.type === "button");
  assert.deepEqual(buttons.map(textOf), ["No thanks", "Allow"], "No thanks comes first");
  assert.equal(buttons[0].props.className, buttons[1].props.className, "the two answers look the same");
  // The page is told how tall the question is, so nothing in use sits under it.
  assert.equal(style.get("--consent-height"), "120px");
  // A control that takes the focus while it sits under the question is moved clear of it; one above it is left.
  const at = (bottom) => ({ getBoundingClientRect: () => ({ bottom }) });
  onDocument.get("focusin")({ target: at(600) });
  assert.deepEqual(scrolled, [], "a control above the question does not move the page");
  onDocument.get("focusin")({ target: at(760) });
  assert.deepEqual(scrolled, [96], "80 px under the question, plus a little room");
  onDocument.get("focusin")({ target: "inside" });
  assert.equal(scrolled.length, 1, "the question's own buttons do not move the page");
  await act(async () => { buttons[0].props.onClick(); });
  assert.equal(onDocument.has("focusin"), false, "the page is left alone once the question is answered");
  assert.equal(store.get("thunder-analytics"), "no");
  assert.equal(r.root.findAll((n) => n.type === "button").length, 0);
  assert.equal(style.has("--consent-height"), false, "the room is given back when the question is answered");
});

test("the question is first in keyboard order, and the page leaves room for it", () => {
  const layout = readFileSync(join(SRC, "app/layout.tsx"), "utf8");
  const at = (s) => { const i = layout.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("Skip to main content") < at("<SiteAnalytics />") && at("<SiteAnalytics />") < at("<Header />"), "the question comes right after the skip link, before the header");
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  assert.match(css, /scroll-padding-bottom:\s*var\(--consent-height/); assert.match(css, /padding-bottom:\s*var\(--consent-height/);
});
