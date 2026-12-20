// What the site's sign-up forms share: a brake against a script hammering a form, the hidden field only bots fill
// in, and a waitlist signup that is stored once. No storage or email code is here, so tests run it against a Map.
import { createHash } from "node:crypto";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * A light brake: `limit` posts per `windowMs` from one place. It lives in one server instance's memory, so it is
 * a speed bump, not a guarantee (instances do not share it). Returns (who, now) => true when this post is too many.
 */
export function rateLimiter({ limit = 5, windowMs = 3600_000, most = 5000 } = {}) {
  const recent = new Map();
  return (who, now) => {
    const times = (recent.get(who) ?? []).filter((t) => now - t < windowMs);
    times.push(now);
    recent.set(who, times);
    if (recent.size > most) recent.clear();
    return times.length > limit;
  };
}

/** Where a request came from, for the brake: the first forwarded address, or "unknown". */
export const whoSent = (request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

const short = (value, most = 200) => (typeof value === "string" && value.trim() ? value.trim().slice(0, most) : undefined);

/**
 * One waitlist signup. `store.save(key, record)` answers "saved", or "kept" when that key already holds a record
 * (which stays as it was); `store` is null when no storage is connected.
 * Returns { status, body } for the route to send. A bot that fills in the hidden field, and a person who posts
 * twice, both get the ordinary answer, so neither learns anything from it.
 */
export async function takeSignup(body, { who, now, tooMany, store }) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) return { status: 422, body: { status: "error", message: "Please enter a valid email address." } };
  if (typeof body?.website === "string" && body.website) return { status: 200, body: { status: "subscribed" } };
  if (tooMany(who, now)) return { status: 429, body: { status: "error", message: "Too many tries. Please wait an hour and try again." } };
  if (!store) return { status: 200, body: { status: "unconfigured", message: "Waitlist storage is not configured yet, so we did not save your address." } };
  const record = { email, ts: new Date(now).toISOString(), source: "web" };
  for (const field of ["teamSize", "languages", "aiTooling"]) { const v = short(body?.[field]); if (v) record[field] = v; }
  try {
    await store.save(createHash("sha256").update(email).digest("hex").slice(0, 32), record);
  } catch {
    return { status: 502, body: { status: "error", message: "We couldn't save your signup right now." } };
  }
  return { status: 200, body: { status: "subscribed" } };
}
