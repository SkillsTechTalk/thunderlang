"use client";

// The converter (/convert/<from>-to-<to>) and the explainer (/explain/<language>), in the browser: the same
// convert() and explain() the page's worked example and the tests use (src/lib/convert.mjs), so what you see is
// the compiler's own output. Nothing is sent anywhere.
import { HighlightedReading } from "@/lib/reading";
import { useDeferredValue, useMemo, useState } from "react";
import { ThunderEditor } from "@/components/ThunderEditor";
import { HighlightedCode, HighlightedSource } from "@/lib/highlight";
import { LANGUAGES, convert, conversionSays, explain } from "@/lib/convert.mjs";
import { Assumptions, type Assumption } from "@/components/Assumptions";

type Lang = keyof typeof LANGUAGES;
const panel = "rounded-xl border border-white/10 bg-ink-900/80 [scrollbar-color:var(--scrollbar)_rgb(var(--c-ink-900))] [scrollbar-width:thin]";

export function ConvertTool({ mode, from, to, example }: { mode: "convert" | "explain"; from: Lang; to?: Lang; example: string }) {
  const [code, setCode] = useState(example);
  const deferred = useDeferredValue(code);
  const [copied, setCopied] = useState(false);
  const fromName = LANGUAGES[from].name;
  const toName = to ? LANGUAGES[to].name : "plain English";

  const result = useMemo(() => {
    if (mode === "explain") {
      const r = explain(deferred, from);
      return { ok: r.ok, output: r.text, status: r.ok ? "" : r.problem, warnings: [] as string[], partial: false, rest: "", assumptions: [] as Assumption[] };
    }
    const r = convert(deferred, from, to!);
    const warnings = r.notTranslated.map((n: { fn: string; line: number; why: string }) => `${n.fn ? `${n.fn}, ` : ""}line ${n.line}: not translated. ${n.why}`);
    // "Exactly" is said only when nothing is assumed; each assumption is listed under the sentence.
    const says = conversionSays(r, fromName);
    const status = !r.ok ? r.problems.slice(0, 4).join("\n") : from === "python" ? says.text : "Thunder understands this program.";
    const unfinished = r.exact < r.total || warnings.length > 0;
    return { ok: r.ok, output: r.output, status, warnings, partial: r.ok && (unfinished || !says.exactly), assumptions: (r.ok ? says.assumptions : []) as Assumption[],
      rest: r.exact < r.total ? "The rest stop with a clear error if they run:" : warnings.length ? "Code outside the functions was not all converted:" : "" };
  }, [deferred, mode, from, to, fromName]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(result.output); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the browser refused: the text stays selectable */ }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor="convert-input" className="text-sm font-medium text-white">Your {fromName}</label>
          {code !== example && (
            <button type="button" onClick={() => setCode(example)} className="text-xs font-medium text-haze-300 hover:text-white">Back to the example</button>
          )}
        </div>
        <div className={panel}>
          <ThunderEditor id="convert-input" value={code} onChange={setCode} minRows={16} invalid={!result.ok} describedBy="convert-status"
            highlight={from === "thunder" ? undefined : (s: string) => <HighlightedCode source={s} lang={LANGUAGES[from].file} />} />
        </div>
        <div id="convert-status" aria-live="polite" className="mt-3 text-sm">
          {result.ok && !result.partial && result.status && <p className="text-emerald-300">✓ {result.status}</p>}
          {result.ok && result.partial && <p className="text-amber-200">{result.status} {result.rest}</p>}
          {!result.ok && <div className="whitespace-pre-line rounded-lg border border-amber-300/30 bg-amber-300/5 p-3 text-amber-100">{result.status || "Nothing to show yet."}</div>}
          {result.warnings.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-100">{result.warnings.slice(0, 6).map((w: string, i: number) => <li key={i}>{w}</li>)}</ul>}
          <Assumptions items={result.assumptions} original={fromName} className="mt-3" />
        </div>
        <p className="mt-2 text-xs text-haze-400">Type or paste your own. It {mode === "explain" ? "explains" : "converts"} as you type, in your browser: nothing is sent anywhere.</p>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-white">{mode === "explain" ? "In plain English" : `In ${toName}`}</p>
          <button type="button" onClick={copy} disabled={!result.ok} className="rounded-md border border-white/12 px-2.5 py-1 text-xs font-medium text-haze-200 hover:text-white active:scale-95 disabled:opacity-40">
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre className={`${panel} min-h-[20rem] overflow-x-auto p-4 font-mono text-[13px] leading-6 ${result.ok ? "" : "opacity-50"}`}><code>
          {!result.output ? <span className="text-haze-400">The {mode === "explain" ? "explanation" : "conversion"} shows here.</span>
            : mode === "explain" ? <HighlightedReading text={result.output.trimEnd()} />
            : to === "thunder" ? <HighlightedSource source={result.output.trimEnd()} />
            : <HighlightedCode source={result.output.trimEnd()} lang={LANGUAGES[to!].file} />}
        </code></pre>
      </div>
    </div>
  );
}
