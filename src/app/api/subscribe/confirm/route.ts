import { NextResponse } from "next/server";
import { readToken } from "@/lib/subscribe-token.mjs";

/**
 * Thunder Challenge sign-up, step 2 of 2: the person opened the link we emailed. Only now is the address added, to the
 * Challenge segment in Resend (POST /contacts with `segments`, per resend.com/docs/api-reference/contacts/create-contact).
 * Resend doesn't document what creating an existing contact does, so if that fails the contact is added to the
 * segment by email instead (POST /contacts/{email}/segments/{id}). Never logs the address or the key.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { RESEND_API_KEY: key, SUBSCRIBE_SECRET: secret, RESEND_SEGMENT_ID: segment } = process.env;
  if (!key || !secret || !segment) return NextResponse.json({ status: "unconfigured" }, { status: 503 });
  let token = "";
  try { const body = await request.json(); token = typeof body?.token === "string" ? body.token : ""; } catch { /* below */ }
  const read = await readToken(token, secret);
  if (!read.ok) return NextResponse.json({ status: read.reason }, { status: 400 });

  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const created = await fetch("https://api.resend.com/contacts", {
    method: "POST", headers,
    body: JSON.stringify({ email: read.email, unsubscribed: false, segments: [{ id: segment }] }),
  }).catch(() => null);
  if (created?.ok) return NextResponse.json({ status: "confirmed" });
  const added = await fetch(`https://api.resend.com/contacts/${encodeURIComponent(read.email)}/segments/${encodeURIComponent(segment)}`, {
    method: "POST", headers,
  }).catch(() => null);
  if (added?.ok) return NextResponse.json({ status: "confirmed" });
  console.error("subscribe/confirm: could not add the contact", created?.status ?? "network", added?.status ?? "network");
  return NextResponse.json({ status: "error" }, { status: 502 });
}
