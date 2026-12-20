import { NextResponse } from "next/server";
import { buildDriftHandoff } from "../../../../compiler/src/drift.mjs";
import { readJson, handoffFields, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.handoff);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const fields = handoffFields(read.body);
  if (!fields.ok) return NextResponse.json({ error: fields.error }, { status: fields.status });
  try {
    const pack = buildDriftHandoff(fields.intentText, { generatedAt: null });
    return NextResponse.json({ ok: true, pack });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Handoff failed: ${message}` }, { status: 500 });
  }
}
