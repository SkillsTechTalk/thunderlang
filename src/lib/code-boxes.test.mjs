// Code boxes must not look like sign-in fields. Password managers (iCloud Passwords, 1Password, LastPass) offer to
// fill a one-time code into a text box whose name, id, or description id says "code", even with autocomplete off.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (p.endsWith(".tsx")) yield p;
  }
}

test("no text box is named or labeled by id with the word code", () => {
  const bad = [];
  for (const f of files("src")) {
    const s = fs.readFileSync(f, "utf8");
    for (const m of s.matchAll(/<(?:textarea|input)\b[^>]*>/g)) {
      for (const a of m[0].matchAll(/\b(name|id|aria-describedby)=(?:"([^"]*)"|\{`?"?([^}"`]*))/g)) {
        if (/code/i.test(a[2] ?? a[3] ?? "")) bad.push(`${f}: ${a[0]}`);
      }
    }
  }
  const paste = fs.readFileSync("src/components/paste/PasteReader.tsx", "utf8");
  if (/PasteReader\(\{ id = "[^"]*code/i.test(paste)) bad.push("PasteReader default id says code");
  assert.deepEqual(bad, []);
});
