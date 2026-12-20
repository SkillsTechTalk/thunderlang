import { NextResponse } from "next/server";
import { put, head, BlobNotFoundError } from "@vercel/blob";
import { readJson, MAX_BODY } from "@/lib/api-body.mjs";
import { rateLimiter, takeSignup, whoSent, type SignupStore } from "@/lib/signup.mjs";

/**
 * Waitlist intake endpoint. This performs a REAL signup capture, in priority
 * order:
 *
 *  1. If a Vercel Blob store is connected (BLOB_READ_WRITE_TOKEN present), each
 *     signup is stored as a private JSON object keyed by a hash of the email.
 *     The first signup for an address is the one kept: posting the same address
 *     again changes nothing, so nobody can replace another person's details.
 *  2. Else if WAITLIST_WEBHOOK_URL is set, the email is forwarded there.
 *  3. Else we honestly report "unconfigured" so the UI can ask the visitor to
 *     email us directly. We never pretend an address was stored.
 *
 * Like the Challenge sign-up (/api/subscribe) it has a hidden field only bots
 * fill in and a brake of five posts an hour from one place; the rules are in
 * src/lib/signup.mjs, where tests run them against a store in memory.
 *
 * The Blob store is provisioned and linked to the Vercel project, so signups
 * persist in production automatically. To read them: `vercel blob list`.
 */

export const runtime = "nodejs";

const tooMany = rateLimiter();

const exists = async (path: string) => {
  try { await head(path); return true; } catch (error) { if (error instanceof BlobNotFoundError) return false; throw error; }
};

/** Private Blob storage: one object per address, written once and never replaced. */
const blobStore: SignupStore = {
  async save(key, record) {
    const path = `waitlist/${key}.json`;
    if (await exists(path)) return "kept";
    try {
      await put(path, JSON.stringify(record), {
        access: "private", // store is private; emails are never publicly readable
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: false, // the store itself refuses to replace a record
      });
      return "saved";
    } catch (error) {
      // Two posts at once: the other one stored it first, and that record stays.
      if (await exists(path)) return "kept";
      throw error;
    }
  },
};

/** A configured webhook, when there is no Blob store. It has no record to protect, so every accepted post is forwarded. */
const webhookStore = (url: string): SignupStore => ({
  async save(_key, record) {
    const { ts: _ts, source: _source, ...fields } = record;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...fields, source: "thunderlang.dev/waitlist" }),
    });
    if (!res.ok) throw new Error("webhook refused");
    return "saved";
  },
});

export async function POST(request: Request) {
  const read = await readJson(request, MAX_BODY.form);
  if (!read.ok) {
    return NextResponse.json({ status: "error", message: read.error }, { status: read.status });
  }
  const webhook = process.env.WAITLIST_WEBHOOK_URL;
  const store = process.env.BLOB_READ_WRITE_TOKEN ? blobStore : webhook ? webhookStore(webhook) : null;
  const answer = await takeSignup(read.body, { who: whoSent(request), now: Date.now(), tooMany, store });
  return NextResponse.json(answer.body, { status: answer.status });
}
