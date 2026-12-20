import { NextResponse } from "next/server";
import { approveIntent } from "../../../../compiler/src/drift.mjs";
import { readJson, approveFields, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.approve);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const fields = approveFields(read.body);
  if (!fields.ok) return NextResponse.json({ error: fields.error }, { status: fields.status });
  try {
    const res = approveIntent(fields.intentText, { approvedBy: fields.approvedBy, approvedAt: fields.approvedAt });
    return NextResponse.json({ ok: true, ...res });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Approve failed: ${message}` }, { status: 500 });
  }
}
