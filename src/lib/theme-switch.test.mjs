// The appearance switch in the top bar: the header shows it at every width (not only inside the phone menu), and
// pressing Light applies it at once, saves it, and moves the footer control too (one stored choice).
// The components are TypeScript, so they are transpiled here with the repo's own `typescript`; Next's modules and
// the header's menus are stubbed, since only the switch is under test.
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

// A small browser: <html> attributes, localStorage, matchMedia (device set to dark), window events.
function fakeBrowser() {
  const attrs = {};
  const store = new Map();
  const listeners = new Map();
  const metas = [{ content: "", setAttribute(k, v) { this[k] = v; } }];
  globalThis.window = {
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener: (t, f) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: (t, f) => listeners.set(t, (listeners.get(t) ?? []).filter((g) => g !== f)),
    dispatchEvent: (e) => { for (const f of listeners.get(e.type) ?? []) f(e); return true; },
  };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  globalThis.document = {
    documentElement: { setAttribute: (k, v) => (attrs[k] = v), getAttribute: (k) => attrs[k] ?? null, style: {} },
    querySelectorAll: () => metas,
  };
  return { attrs, store, metas };
}

// Transpile the components to plain modules in a temp folder, pointing their imports at stubs or real files.
const dir = mkdtempSync(join(tmpdir(), "theme-switch-"));
const url = (p) => pathToFileURL(p).href;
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
const reactUrl = url(require.resolve("react"));
const linkStub = stub("link.mjs", `import React from ${JSON.stringify(reactUrl)}; export default (p) => React.createElement("a", p);`);
const navStub = stub("navigation.mjs", `export const usePathname = () => "/";`);
const menuStub = stub("menus.mjs", `export const Logo = () => null; export const EcosystemMenu = () => null; export const NavMenu = () => null; export const MenuLink = () => null;`);
const siteNav = emit("site-navigation.mjs", join(SRC, "lib/navigation.ts"), {});
const themeChoice = emit("ThemeChoice.mjs", join(SRC, "components/ThemeChoice.tsx"), {
  react: reactUrl, "@/lib/theme.mjs": url(join(SRC, "lib/theme.mjs")),
});
const header = emit("Header.mjs", join(SRC, "components/Header.tsx"), {
  react: reactUrl, "next/link": url(linkStub), "next/navigation": url(navStub),
  "./Logo": url(menuStub), "./EcosystemMenu": url(menuStub), "./NavMenu": url(menuStub),
  "./ThemeChoice": url(themeChoice), "@/lib/navigation": url(siteNav),
});
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("the home page header shows the appearance switch at every width", async () => {
  fakeBrowser();
  const { Header } = await import(url(header));
  let r;
  await act(async () => { r = TestRenderer.create(React.createElement(Header)); });
  const group = r.root.find((n) => n.props.role === "radiogroup" && n.props["aria-label"] === "Appearance");
  const options = group.findAll((n) => n.type === "button" && n.props.role === "radio");
  assert.deepEqual(options.map((o) => [o.props["aria-label"], o.props.title]), [
    ["Match my device", "Match my device"], ["Light", "Light"], ["Dark", "Dark"],
  ]);
  // Not inside the desktop-only cluster or the collapsed phone menu: no ancestor is hidden at any width.
  for (let n = group.parent; n; n = n.parent) {
    const cls = typeof n.props?.className === "string" ? n.props.className.split(/\s+/) : [];
    assert.ok(!cls.includes("hidden"), `switch sits inside a hidden container: ${n.props.className}`);
    assert.notEqual(n.props?.id, "mobile-menu");
  }
  // Default: Match my device.
  assert.deepEqual(options.map((o) => o.props["aria-checked"]), [true, false, false]);
});

test("pressing Light in the header applies it, saves it, and moves the footer control too", async () => {
  const { attrs, store, metas } = fakeBrowser();
  const { ThemeSwitch, ThemeChoice } = await import(url(themeChoice));
  let r;
  await act(async () => {
    r = TestRenderer.create(React.createElement("div", null, React.createElement(ThemeSwitch), React.createElement(ThemeChoice)));
  });
  const radios = () => r.root.findAll((n) => n.type === "button" && n.props.role === "radio");
  const light = radios().find((b) => b.props["aria-label"] === "Light");
  await act(async () => { light.props.onClick(); });
  assert.equal(attrs["data-theme"], "light");
  assert.equal(attrs["data-theme-choice"], "light");
  assert.equal(store.get("thunderlang-theme"), "light");
  assert.equal(metas[0].content, "#F7F7FA");
  // Both controls now show Light as the chosen one (header by label, footer by its visible words).
  const checked = radios().filter((b) => b.props["aria-checked"]).map((b) => b.props["aria-label"] ?? "footer");
  assert.deepEqual(checked, ["Light", "footer"]);
  const footerLight = radios().filter((b) => !b.props["aria-label"])[1];
  assert.equal(footerLight.props["aria-checked"], true);
});
