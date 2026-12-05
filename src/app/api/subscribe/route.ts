import { NextResponse } from "next/server";
import { makeToken, normalizeEmail, TOKEN_HOURS } from "@/lib/subscribe-token.mjs";

/**
 * Thunder Challenge sign-up, step 1 of 2 (backlog #6): send a "confirm your email" message. Nothing is stored here;
 * the address is added to the list only when the person opens the link (step 2, /subscribe/confirm). The link's
 * token travels after # so it never reaches server logs. Needs RESEND_API_KEY, SUBSCRIBE_SECRET and SUBSCRIBE_FROM;
 * without them it honestly answers "unconfigured" (the offer isn't shown then anyway).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A light brake against a script hammering the form: per server instance, so it is a speed bump, not a guarantee.
const recent = new Map<string, number[]>();
const LIMIT = 5, WINDOW = 3600_000;
function tooMany(who: string, now: number) {
  const times = (recent.get(who) ?? []).filter((t) => now - t < WINDOW);
  times.push(now);
  recent.set(who, times);
  if (recent.size > 5000) recent.clear();
  return times.length > LIMIT;
}

export async function POST(request: Request) {
  const { RESEND_API_KEY: key, SUBSCRIBE_SECRET: secret, SUBSCRIBE_FROM: from } = process.env;
  if (!key || !secret || !from) return NextResponse.json({ status: "unconfigured" }, { status: 503 });

  let email: string | null = null, trap = "";
  try {
    const body = await request.json();
    email = normalizeEmail(body?.email);
    trap = typeof body?.website === "string" ? body.website : ""; // hidden field: only bots fill it in
  } catch {
    return NextResponse.json({ status: "error", message: "Invalid request." }, { status: 400 });
  }
  if (!email) return NextResponse.json({ status: "error", message: "That doesn't look like an email address. Check it and try again." }, { status: 422 });
  // A bot gets the same answer as a person, and nothing is sent.
  if (trap) return NextResponse.json({ status: "sent" });
  const who = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (tooMany(who, Date.now())) return NextResponse.json({ status: "error", message: "Too many tries. Please wait an hour and try again." }, { status: 429 });

  const origin = new URL(request.url).origin;
  const link = `${origin}/subscribe/confirm#t=${await makeToken(email, secret)}`;
  const text = [
    "Someone (we hope you) asked for the next Thunder Challenge at thunderlang.dev.",
    "",
    `To confirm, open this link within ${TOKEN_HOURS} hours:`,
    link,
    "",
    "If it wasn't you, ignore this email: you won't hear from us again, and nothing was saved.",
  ].join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject: "Confirm: the next Thunder Challenge", text }),
  }).catch(() => null);
  if (!res || !res.ok) {
    // (Never logs the address or the key.)
    console.error("subscribe: the confirm email could not be sent", res?.status ?? "network");
    return NextResponse.json({ status: "error", message: "The email couldn't be sent just now. Please try again later." }, { status: 502 });
  }
  return NextResponse.json({ status: "sent" });
}
