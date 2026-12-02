// No one's personal name, personal email, or home folder in anything we publish. Run in CI: node scripts/privacy-check.mjs
// The words checked are kept as fragments so this file never spells them out.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const w = (...p) => p.join("");
const banned = [
  new RegExp(`\\b${w("mut", "aba")}\\b|\\b${w("mut", "abs")}\\b|${w("cmut", "aba")}|${w("christian", "mut")}`, "i"),
  new RegExp(w("/Users/", "chris", "tian"), "i"),
  new RegExp(w("-Users-", "chris", "tian"), "i"),
];
const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => f && !/\.(png|ico|jpg|jpeg|gif|woff2?|pdf|zip)$/i.test(f) && f !== "scripts/privacy-check.mjs");
const bad = [];
for (const f of files) {
  let text;
  try { text = readFileSync(f, "utf8"); } catch { continue; }
  text.split("\n").forEach((l, i) => { if (banned.some((b) => b.test(l))) bad.push(`${f}:${i + 1}`); });
}
// Agent instructions, design standards, plans, briefs, reviews and notes are internal: never in the public repository.
const internal = /(^|\/)(AGENTS|CLAUDE|DESIGN|WEBSITE|MAILBOX|TODO|CLASSIFICATION|ROADMAP[^/]*)\.md$|^(notes|docs\/strategy|docs\/moat|docs\/reviews|tests\/e2e\/flows)\/|^docs\/(ecosystem-brief|ecosystem-current-state|operating-checklist)\.md$|\.private\.md$|(^|\/)\.cursorrules$|copilot-instructions\.md$/i;
const leaked = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => internal.test(f));
if (leaked.length) { console.error(`privacy-check: internal files are tracked (keep them local; .gitignore lists them):\n  ${leaked.join("\n  ")}`); process.exit(1); }
if (bad.length) { console.error(`privacy-check: personal details found in ${bad.length} place(s):\n  ${bad.join("\n  ")}`); process.exit(1); }
console.log(`privacy-check: OK, ${files.length} files`);
