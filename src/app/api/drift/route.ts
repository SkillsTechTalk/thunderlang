import { NextResponse } from "next/server";
import { checkDrift } from "../../../../compiler/src/drift.mjs";
import { readJson, driftFields, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.drift);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const fields = driftFields(read.body);
  if (!fields.ok) return NextResponse.json({ error: fields.error }, { status: fields.status });
  try {
    const res = checkDrift(fields.intentText, fields.source, { language: fields.language });
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Drift check failed: ${message}` }, { status: 500 });
  }
}
