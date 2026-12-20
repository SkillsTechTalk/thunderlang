import { NextResponse } from "next/server";
// The deterministic ThunderLang compiler is a plain-ESM sibling package.
// It runs server-side with no AI. See src/compiler.d.ts for the type shape.
import { compileSource } from "../../../../compiler/src/compile.mjs";
import { parseIntent } from "../../../../compiler/src/parse.mjs";
import { generateWithDiagnostics } from "../../../../compiler/src/codegen.mjs";
import { readJson, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SOURCE = 20000;

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body.
  const read = await readJson(request, MAX_BODY.compile);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const source = typeof read.body?.source === "string" ? read.body.source : "";

  if (!source.trim()) {
    return NextResponse.json({ error: "Write some intent first." }, { status: 422 });
  }
  if (source.length > MAX_SOURCE) {
    return NextResponse.json(
      { error: `Source too large (max ${MAX_SOURCE} characters).` },
      { status: 413 },
    );
  }

  try {
    // Deterministic, no AI. Fixed timestamp so repeat compiles are identical.
    const result = compileSource(source, {
      sourceFile: "playground.thunder",
      generatedAt: "1970-01-01T00:00:00.000Z",
    });
    // Deterministic code generation (no AI): the typed contract + decision logic, TODO stubs.
    // A rule condition TypeScript cannot express is reported (IL-GEN-001) and throws in the code,
    // never silently becomes `false`.
    let generatedCode = "";
    let generationDiagnostics: Array<{ code: string; message: string; decision: string | null; rule: string | null }> = [];
    try {
      const gen = generateWithDiagnostics(parseIntent(source), "typescript");
      generatedCode = gen.code;
      generationDiagnostics = gen.diagnostics;
    } catch {
      generatedCode = "// Code generation unavailable for this source.";
    }
    return NextResponse.json({ ok: true, aiUsed: false, generatedCode, generationDiagnostics, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json(
      { error: `Compile failed: ${message}` },
      { status: 500 },
    );
  }
}
