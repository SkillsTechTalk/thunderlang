"use client";

// "Break my rule": edit a refund decision (or make one of three common mistakes), press Check, and Thunder tries every
// case that can change the answer, then shows the case that goes wrong. Runs in the browser with the compiler's own
// case check (compiler/src/decision-cases.mjs), the same one `thunder check` uses. Nothing is sent anywhere.

import { useState } from "react";
import { ThunderEditor } from "@/components/ThunderEditor";
import { inlineCodeHtml } from "@/lib/doc-code";
import { parseIntent } from "../../../compiler/src/parse.mjs";
import { findDecisionCases } from "../../../compiler/src/decision-cases.mjs";

type Gtag = (command: "event", name: string, params: Record<string, string | number | boolean>) => void;
/** Measured in the product only: a check, a break found, and a break fixed (a clean check after one was found). */
function track(name: string, params: Record<string, string | number | boolean>) {
  (window as unknown as { gtag?: Gtag }).gtag?.("event", name, params);
}

type Finding = { code: string; message: string; example?: Record<string, unknown> };
type Result =
  | { kind: "problem"; message: string }
  | { kind: "checked"; decision: string; tried: number; complete: boolean; breaks: Finding[]; notes: Finding[] };

const HEADLINE: Record<string, string> = {
  "IL-DEC-005": "A refusal is skipped",
  "IL-DEC-006": "A rule that never applies",
  "IL-DEC-007": "A case with no answer",
  "IL-DEC-008": "Not every case could be tried",
};
const BREAKS = new Set(["IL-DEC-005", "IL-DEC-006", "IL-DEC-007"]);

/** Three mistakes people (and AI assistants) really make when they tidy a rule. */
const MISTAKES: Array<{ id: string; label: string; apply: (s: string) => string }> = [
  {
    id: "move-members",
    label: "Move the member rule to the top",
    apply: (s) => {
      const line = s.split("\n").find((l) => /\(members\)\s*$/.test(l));
      if (!line) return s;
      const rest = s.split("\n").filter((l) => l !== line);
      const at = rest.findIndex((l) => /^\s*Give .+ when /.test(l));
      return at < 0 ? s : [...rest.slice(0, at), line, ...rest.slice(at)].join("\n");
    },
  },
  {
    id: "drop-default",
    label: "Delete the last line",
    apply: (s) => s.replace(/\n\s*Give \w+\s*\n?$/, "\n"),
  },
  {
    id: "add-tiny",
    label: "Add a rule for tiny refunds",
    apply: (s) => s.replace(/(\(small\)\n)/, "$1  Give Approve when amount is at most 20 (tiny)\n"),
  },
];

const words = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const shown = (v: unknown) => (v === null ? "anything no rule names" : String(v));
const withoutDecision = (m: string) => m.replace(/^Decision "[^"]+": /, "").replace(/^./, (c) => c.toUpperCase());

// The parts of a parsed mission this card reads.
type Parsed = {
  diagnostics?: Array<{ level: string; message: string }>;
  decisions?: Array<Parameters<typeof findDecisionCases>[0] & { name: string }>;
  tests?: Array<{ name: string; cases: Array<{ name?: string; given?: object; expect?: unknown }> }>;
  writtenInSentences?: boolean;
};

function check(source: string): Result {
  let ast: Parsed;
  try { ast = parseIntent(source) as unknown as Parsed; } catch (e) { return { kind: "problem", message: e instanceof Error ? e.message : "Thunder could not read this rule." }; }
  const problem = (ast.diagnostics ?? []).find((d) => d.level === "error");
  if (problem) return { kind: "problem", message: problem.message };
  const dec = ast.decisions?.[0];
  if (!dec) return { kind: "problem", message: "There is no decision to check. Start a block with “To decide refund:” and give answers with “Give … when …”." };
  const cases = (ast.tests ?? []).find((t) => t.name === dec.name)?.cases ?? [];
  const r = findDecisionCases(dec, { tests: cases, words: !!ast.writtenInSentences });
  const findings = r.findings as Finding[];
  if (r.skipped && !findings.length) return { kind: "problem", message: `Thunder could not try the cases: ${r.skipped}. Each “when” should compare an input with a value, like “amount is at most 100”.` };
  return {
    kind: "checked", decision: dec.name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(), tried: r.tried, complete: r.complete,
    breaks: findings.filter((f) => BREAKS.has(f.code)),
    notes: findings.filter((f) => !BREAKS.has(f.code)),
  };
}

const shape = "rounded-lg border px-4 py-3 text-sm font-semibold transition active:translate-y-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold-300";
const button = `${shape} border-white/20 hover:bg-white/10`;
// Its own hover color: sharing the plain button's hover would turn the main action dark and its text unreadable.
const primary = `${shape} border-gold-400 bg-gold-400 text-ink-950 hover:bg-gold-300`;

function Example({ example }: { example?: Record<string, unknown> }) {
  if (!example || !Object.keys(example).length) return null;
  return <dl className="mt-3 flex flex-wrap gap-2 text-sm">
    {Object.entries(example).map(([k, v]) => <div key={k} className="rounded-md border border-white/15 bg-black/20 px-2 py-1">
      <dt className="inline text-haze-300">{words(k)}: </dt><dd className="inline font-mono text-white">{shown(v)}</dd>
    </div>)}
  </dl>;
}

export function BreakMyRule({ initialSource }: { initialSource: string }) {
  const [source, setSource] = useState(initialSource);
  const [checkedSource, setCheckedSource] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [foundBreak, setFoundBreak] = useState(false);
  const [fixed, setFixed] = useState(false);
  const dirty = checkedSource !== null && source !== checkedSource;

  function run(next = source, how = "check", hadBreak = foundBreak) {
    const r = check(next);
    setResult(r); setCheckedSource(next);
    const breaks = r.kind === "checked" ? r.breaks.length : 0;
    const nowFixed = r.kind === "checked" && r.complete && breaks === 0 && hadBreak;
    setFixed(nowFixed);
    setFoundBreak(breaks > 0 || (hadBreak && !nowFixed));
    track("break_rule_check", { how, breaks, problem: r.kind === "problem", edited: next !== initialSource });
    if (nowFixed) track("break_rule_fixed", { how });
  }

  return <div className="min-w-0 rounded-2xl border border-white/10 bg-ink-850/60 p-5 sm:p-7">
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-gold-300">1 · The rule</p>
        <p className="mt-2 text-haze-300">Large refunds go to review, late ones are denied, small ones and members are approved, and anything else is reviewed. The first matching line wins.</p>
        <div className="mt-4 overflow-hidden rounded-xl border border-white/20 bg-black/30">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
            <label htmlFor="break-rule-source" className="text-sm font-medium text-haze-100">Edit the rule</label>
            <span className="font-mono text-xs text-haze-300">RefundDesk.thunder</span>
          </div>
          <ThunderEditor id="break-rule-source" value={source} onChange={setSource} describedBy="break-rule-help" minRows={9} />
        </div>
        <p id="break-rule-help" className="mt-2 text-xs text-haze-300">Change a number, reorder the lines, or try one of the mistakes below. <span className="sm:hidden">Swipe sideways to read long lines.</span></p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" className={primary} onClick={() => run()}>Check this rule</button>
          <button type="button" className={button} onClick={() => { setSource(initialSource); run(initialSource, "reset", false); }}>Reset</button>
        </div>
        <fieldset className="mt-5">
          <legend className="text-sm font-medium text-haze-100">Or make a common mistake and check it</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {MISTAKES.map((m) => <button key={m.id} type="button" className={`${button} px-3 py-2`}
              onClick={() => { const next = m.apply(initialSource); setSource(next); run(next, m.id, false); }}>{m.label}</button>)}
          </div>
        </fieldset>
        <p className="mt-4 text-xs text-haze-400">Runs in your browser. No account, and nothing you type leaves the page.</p>
      </div>

      <div className="min-w-0" data-placement="try:break-my-rule-result">
        <p className="text-sm font-semibold text-gold-300">2 · What Thunder found</p>
        <div role="status" aria-live="polite" className="mt-2">
          {!result && <p className="text-haze-300">Press <strong className="text-white">Check this rule</strong>. Thunder tries every case that can change the answer, with no examples to write, and shows you any case that goes wrong.</p>}
          {result && dirty && <p className="mb-3 text-sm text-haze-300">Edited since the last check. Check again to update.</p>}
          {result?.kind === "problem" && <p role="alert" className="rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-red-200">{result.message}</p>}
          {result?.kind === "checked" && <>
            {result.breaks.length > 0
              ? <p className="text-lg font-semibold text-white">Thunder found {result.breaks.length === 1 ? "a case" : `${result.breaks.length} cases`} that break{result.breaks.length === 1 ? "s" : ""} this rule.</p>
              : result.complete
                ? <p className="text-lg font-semibold text-emerald-300">{fixed ? "Fixed. " : ""}No case breaks this rule.</p>
                : <p className="text-lg font-semibold text-white">No break found in the cases Thunder could try.</p>}
            <p className="mt-1 text-sm text-haze-300">Thunder tried {result.tried} {result.tried === 1 ? "case" : "cases"}: each value the rule names, one just above and below it, and one in between. {result.complete ? "That covers every case that can change the answer." : "Some lines could not be checked in every case (see below)."}</p>
            {result.breaks.length === 0 && result.complete && <p className="mt-3 text-sm text-haze-200">Every request gets an answer, no refusal is skipped by an earlier line, and every line decides something.</p>}
          </>}
        </div>
        {result?.kind === "checked" && <div className="mt-4 space-y-3">
          {result.breaks.map((f, i) => <div key={i} className="rounded-lg border border-red-400/30 bg-red-400/[0.06] p-4">
            <p className="font-semibold text-red-200">{HEADLINE[f.code]}</p>
            <p className="mt-1 text-sm text-haze-100">{withoutDecision(f.message)}</p>
            <Example example={f.example} />
          </div>)}
          {result.notes.filter((f) => f.code === "IL-DEC-008").map((f, i) => <div key={`n${i}`} className="rounded-lg border border-amber-300/30 bg-amber-300/5 p-4 text-sm">
            <p className="font-semibold text-amber-200">{HEADLINE[f.code]}</p>
            <p className="mt-1 text-haze-200">{withoutDecision(f.message)}</p>
          </div>)}
          {result.notes.filter((f) => f.code === "IL-DEC-009").map((f, i) => <details key={`o${i}`} className="rounded-lg border border-white/10 p-4 text-sm">
            <summary className="cursor-pointer font-medium text-white">Line order decides some answers (that is fine)</summary>
            <p className="mt-2 text-haze-200">{withoutDecision(f.message)}</p>
            <p className="mt-2 text-haze-300">Refusals listed first on purpose are normal. Moving a line changes these answers, so Thunder points them out.</p>
          </details>)}
        </div>}
        <p className="mt-5 text-xs text-haze-400">This checks the rule itself, not the code that runs it. Same check on your machine: <code className="inline-code" dangerouslySetInnerHTML={{ __html: inlineCodeHtml("thunder check") }} />.</p>
      </div>
    </div>
  </div>;
}
