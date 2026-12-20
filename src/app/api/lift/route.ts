import { NextResponse } from "next/server";
// IntentLift runs in the compiler core (the backbone). The app only renders it.
import { liftSource } from "../../../../compiler/src/lift.mjs";
import { readJson, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SOURCE = 40000;

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.lift);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const source = typeof read.body?.source === "string" ? read.body.source : "";
  const language = typeof read.body?.language === "string" ? read.body.language : "typescript";
  if (!source.trim()) {
    return NextResponse.json({ error: "Paste some source code first." }, { status: 422 });
  }
  if (source.length > MAX_SOURCE) {
    return NextResponse.json({ error: "Source too large." }, { status: 413 });
  }

  try {
    const result = liftSource(source, { language });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 200 });
    }
    return NextResponse.json({
      ok: true,
      aiUsed: false,
      intentText: result.intentText,
      summary: result.summary,
      diagnostics: result.diagnostics,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Lift failed: ${message}` }, { status: 500 });
  }
}
