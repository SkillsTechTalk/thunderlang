// The "confirm your email" link for the Thunder Challenge sign-up (backlog #6). Nothing is stored before a person
// confirms: the link itself carries the address and an expiry, signed with HMAC-SHA-256 (Web Crypto) under a
// server-only secret, so only a link we sent can confirm, and only for 48 hours. Server-side only: never import this
// into a client component (the secret must not reach the browser).

import { webcrypto } from "node:crypto";

const { subtle } = webcrypto;
const enc = new TextEncoder();
export const TOKEN_HOURS = 48;
const MAX_EMAIL = 254;

const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
const fromB64url = (s) => new Uint8Array(Buffer.from(s, "base64url"));

/** A plausible address, trimmed and with its domain in lower case; null when it isn't one. Not proof it exists. */
export function normalizeEmail(input) {
  const s = String(input ?? "").trim();
  if (!s || s.length > MAX_EMAIL || /[\s<>()[\]\\,;:"]/.test(s)) return null;
  const at = s.lastIndexOf("@");
  if (at < 1 || at === s.length - 1) return null;
  const local = s.slice(0, at), domain = s.slice(at + 1).toLowerCase();
  if (local.length > 64 || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) return null;
  return `${local}@${domain}`;
}

async function key(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("SUBSCRIBE_SECRET must be at least 32 characters.");
  return subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/** A confirm token for an address: base64url(payload) "." base64url(signature). */
export async function makeToken(email, secret, now = Date.now()) {
  const e = normalizeEmail(email);
  if (!e) throw new Error("not an email address");
  const payload = enc.encode(JSON.stringify({ e, x: now + TOKEN_HOURS * 3600_000 }));
  const sig = new Uint8Array(await subtle.sign("HMAC", await key(secret), payload));
  return `${b64url(payload)}.${b64url(sig)}`;
}

/**
 * The address a token confirms, or why it can't be used.
 * @returns {Promise<{ ok: true, email: string } | { ok: false, reason: "invalid" | "expired" }>}
 */
export async function readToken(token, secret, now = Date.now()) {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0].length > 2000) return { ok: false, reason: "invalid" };
  let payload, sig;
  try { payload = fromB64url(parts[0]); sig = fromB64url(parts[1]); } catch { return { ok: false, reason: "invalid" }; }
  // subtle.verify compares the signature itself (no string comparison of our own).
  if (!(await subtle.verify("HMAC", await key(secret), sig, payload))) return { ok: false, reason: "invalid" };
  let data;
  try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload)); } catch { return { ok: false, reason: "invalid" }; }
  const email = normalizeEmail(data?.e);
  if (!email || typeof data.x !== "number") return { ok: false, reason: "invalid" };
  if (now > data.x) return { ok: false, reason: "expired" };
  return { ok: true, email };
}
