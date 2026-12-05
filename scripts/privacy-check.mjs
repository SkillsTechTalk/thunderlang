// No one's personal name, personal email, or home folder in anything we publish. Run in CI: node scripts/privacy-check.mjs
// The words checked are kept only as SHA-256 hashes (first 16 hex digits), so this file never says what they are.
// Each line is split into lowercase words; a word, or two words in a row ("a b"), whose hash is listed is a problem.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const BANNED = new Set(["733649f4b0633915", "5e73ed428f31332d", "ebf386f8239dc23a", "7a4f5ad5560d7809", "7879d59fd63376f2"]);
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const leaks = (line) => {
  const words = line.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.some((w, i) => BANNED.has(hash(w)) || (i > 0 && BANNED.has(hash(`${words[i - 1]} ${w}`))));
};
const files = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => f && !/\.(png|ico|jpg|jpeg|gif|woff2?|pdf|zip)$/i.test(f) && f !== "scripts/privacy-check.mjs");
const bad = [];
for (const f of files) {
  let text;
  try { text = readFileSync(f, "utf8"); } catch { continue; }
  text.split("\n").forEach((l, i) => { if (leaks(l)) bad.push(`${f}:${i + 1}`); });
}
// Agent instructions, design standards, plans, briefs, reviews and notes are internal: never in the public repository.
const internal = /(^|\/)(AGENTS|CLAUDE|DESIGN|WEBSITE|MAILBOX|TODO|CLASSIFICATION|ROADMAP[^/]*)\.md$|^(notes|docs\/strategy|docs\/moat|docs\/reviews|tests\/e2e\/flows)\/|^docs\/(ecosystem-brief|ecosystem-current-state|operating-checklist)\.md$|\.private\.md$|(^|\/)\.cursorrules$|copilot-instructions\.md$/i;
const leaked = execSync("git ls-files", { encoding: "utf8" }).split("\n").filter((f) => internal.test(f));
if (leaked.length) { console.error(`privacy-check: internal files are tracked (keep them local; .gitignore lists them):\n  ${leaked.join("\n  ")}`); process.exit(1); }
if (bad.length) { console.error(`privacy-check: personal details found in ${bad.length} place(s):\n  ${bad.join("\n  ")}`); process.exit(1); }
console.log(`privacy-check: OK, ${files.length} files`);
