// Run with: npm run site:test
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeToken, readToken, normalizeEmail, TOKEN_HOURS } from "./subscribe-token.mjs";

const SECRET = "a-test-secret-that-is-long-enough-0123456789";
const NOW = Date.UTC(2026, 11, 5, 9, 0);

test("an address is normalized, and non-addresses are refused", () => {
  assert.equal(normalizeEmail("  Reader@Example.COM "), "Reader@example.com");
  for (const bad of ["", "no-at", "@example.com", "a@", "a@b", "a b@example.com", "a@exa mple.com", "<a@example.com>", `${"x".repeat(65)}@example.com`]) {
    assert.equal(normalizeEmail(bad), null, bad);
  }
});

test("a token confirms its address within 48 hours, and not after", async () => {
  const t = await makeToken("reader@example.com", SECRET, NOW);
  assert.deepEqual(await readToken(t, SECRET, NOW + 3600_000), { ok: true, email: "reader@example.com" });
  assert.deepEqual(await readToken(t, SECRET, NOW + TOKEN_HOURS * 3600_000 + 1), { ok: false, reason: "expired" });
});

test("a changed, forged, or foreign token is refused", async () => {
  const t = await makeToken("reader@example.com", SECRET, NOW);
  const [p, s] = t.split(".");
  const other = Buffer.from(JSON.stringify({ e: "attacker@example.com", x: NOW + 1e9 })).toString("base64url");
  assert.equal((await readToken(`${other}.${s}`, SECRET, NOW)).reason, "invalid");
  assert.equal((await readToken(`${p}.${s.slice(0, -2)}AA`, SECRET, NOW)).reason, "invalid");
  assert.equal((await readToken(t, SECRET + "x", NOW)).reason, "invalid");
  for (const junk of ["", "x", "a.b.c", ".", "%%%.%%%"]) assert.equal((await readToken(junk, SECRET, NOW)).ok, false, junk);
});

test("a short secret is refused rather than used", async () => {
  await assert.rejects(makeToken("reader@example.com", "short"), /at least 32/);
});
