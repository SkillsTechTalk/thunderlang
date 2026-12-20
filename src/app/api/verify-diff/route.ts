import { NextResponse } from "next/server";
import { verifyDiff } from "../../../../compiler/src/verify-diff.mjs";
import { readJson, verifyDiffFields, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.verifyDiff);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const fields = verifyDiffFields(read.body);
  if (!fields.ok) return NextResponse.json({ error: fields.error }, { status: fields.status });
  try {
    const res = verifyDiff(fields.intentText, { before: fields.before, after: fields.after, language: fields.language });
    // verifyDiff returns its own `ok` (no blocking findings); here `ok: true`
    // means the request succeeded. The gate signal lives in verdict/blocking.
    return NextResponse.json({ ...res, ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Verify-diff failed: ${message}` }, { status: 500 });
  }
}
