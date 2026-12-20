import { NextResponse } from "next/server";
// The Intent Runtime runs in the deterministic compiler core (no AI). It EXECUTES intent:
// decisions evaluate against inputs, lifecycles simulate against events.
import { parseIntent } from "../../../../compiler/src/parse.mjs";
import { simulateLifecycle } from "../../../../compiler/src/runtime.mjs";
import { runDecision } from "../../../lib/run-inputs.mjs";
import { readJson, MAX_BODY } from "../../../lib/api-body.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SOURCE = 20000;

export async function POST(request: Request) {
  // An unauthenticated request cannot make the server read or parse an unbounded body: the limit covers the
  // mission and the values and events to run it with.
  const read = await readJson(request, MAX_BODY.run);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status });
  const body = read.body;
  const source: string = typeof body?.source === "string" ? body.source : "";
  const inputs: Record<string, unknown> = body?.inputs && typeof body.inputs === "object" ? body.inputs : {};
  const events: string[] = Array.isArray(body?.events) ? body.events.filter((e: unknown): e is string => typeof e === "string") : [];
  const decision: string | null = typeof body?.decision === "string" ? body.decision : null;
  const lifecycle: string | null = typeof body?.lifecycle === "string" ? body.lifecycle : null;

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
    // Deterministic, no AI, no network, no filesystem. Pure function of the intent + inputs.
    const ast = parseIntent(source) as {
      mission?: string | null;
      decisions?: Array<{ name: string; inputs: string[] }>;
      lifecycles?: Array<{ name: string; states: string[] }>;
    };
    const decisions = ast.decisions ?? [];
    const lifecycles = ast.lifecycles ?? [];

    const pickedDecisions = decision
      ? decisions.filter((d) => d.name === decision)
      : decisions;
    const pickedLifecycles = lifecycle
      ? lifecycles.filter((l) => l.name === lifecycle)
      : lifecycles;

    // Each value is read as its input's type, the way the code made from the decision takes it.
    // A number that cannot be read gets no answer: that decision is not run, and the reason is sent instead.
    const ran = pickedDecisions.map((d) => runDecision(d, inputs, ast));
    const decisionRuns = ran.flatMap((r) => ("run" in r ? [r.run] : []));
    const notRead = ran.flatMap((r) => ("notRead" in r ? [{ decision: r.decision, inputs: r.notRead }] : []));
    const lifecycleSims = pickedLifecycles.map((l) => simulateLifecycle(l, events));

    return NextResponse.json({
      ok: true,
      aiUsed: false,
      mission: ast.mission ?? null,
      // The declared shapes, so the UI can render input fields / event pickers.
      decisions: decisions.map((d) => ({ name: d.name, inputs: d.inputs ?? [] })),
      lifecycles: lifecycles.map((l) => ({ name: l.name, states: l.states ?? [] })),
      decisionRuns,
      notRead,
      lifecycleSims,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Run failed: ${message}` }, { status: 500 });
  }
}
