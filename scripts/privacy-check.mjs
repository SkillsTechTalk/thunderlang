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
if (bad.length) { console.error(`privacy-check: personal details found in ${bad.length} place(s):\n  ${bad.join("\n  ")}`); process.exit(1); }
console.log(`privacy-check: OK, ${files.length} files`);
