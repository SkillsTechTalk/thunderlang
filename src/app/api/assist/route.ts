import { NextResponse } from "next/server";
// Same compiler core the CLI uses. No parsing/completions logic in the app.
import { getCompletions, getHover } from "../../../../compiler/src/intellisense.mjs";
import { readJson, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SOURCE = 20000;

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.assist);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const body = read.body;
  const source = typeof body?.source === "string" ? body.source : "";
  let position = { line: 1, column: 1 };
  if (body?.position) {
    position = {
      line: Number(body.position.line) || 1,
      column: Number(body.position.column) || 1,
    };
  }
  if (source.length > MAX_SOURCE) {
    return NextResponse.json({ error: "Source too large." }, { status: 413 });
  }

  try {
    const completions = getCompletions(source, position).items;
    const hover = getHover(source, position).hover;
    return NextResponse.json({ ok: true, source: "compiler", hover, completions });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Assist failed: ${message}` }, { status: 500 });
  }
}
