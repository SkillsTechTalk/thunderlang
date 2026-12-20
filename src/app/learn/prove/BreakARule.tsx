"use client";
// "Break a rule": one short path down the page, the same for both rules. Each step shows its result where it happens.
import { useCallback, useEffect, useRef, useState } from "react";
import { HighlightedCode, HighlightedSource } from "@/lib/highlight";
import { TerminalBlock } from "@/components/TerminalBlock";
import { CodeEditor, Problem } from "../../../../compiler/src/react/workshop-code.mjs";
import { RULES, PAYMENT, changed } from "./lesson.mjs";

type Claim = { id: string; says: string; words: string; level: string; broken: number; example: { says: string; answer?: string } | null; test: string | null; testBites: boolean | null };
type Result = { ok: true; tried: number; all: boolean; claims: Claim[] } | { ok: false; problem: string };
type Rule = (typeof RULES)[number];
type Payment = { ok: boolean; ways: { name: string; gives: string | null }[]; problem: { line: number; message: string; hint?: string; code?: string } | null; pending: boolean; code: string | null };

const engine = () => import("./check.mjs");
const COULD_NOT = "The checks could not load. Your choices are kept: reload the page to try again.";
const step = "border-t border-white/10 pt-7";
const option = (on: boolean) => `tap rounded-xl border px-4 py-3 text-left text-sm transition active:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 ${on ? "border-gold-300/60 bg-gold-300/10 text-gold-100" : "border-white/15 text-haze-100 hover:border-white/35"}`;
const block = "overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-white/15 bg-ink-900/80 p-4 sm:whitespace-pre font-mono text-[13px] leading-6 text-haze-100";

function StepTitle({ n, children }: { n: number; children: React.ReactNode }) {
  return <h2 className="text-lg font-semibold text-white"><span className="mr-2 font-mono text-gold-200">{n}</span>{children}</h2>;
}

function CopyButton({ text, what }: { text: string; what: string }) {
  const [said, setSaid] = useState("");
  return (
    <button type="button" className="btn-ghost" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setSaid("Copied"); } catch { setSaid("Not copied: select the text instead"); }
      setTimeout(() => setSaid(""), 2500);
    }}><span aria-live="polite">{said || `Copy ${what}`}</span></button>
  );
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" })), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Promises({ result }: { result: Extract<Result, { ok: true }> }) {
  const broken = result.claims.filter((c) => c.level === "violated");
  return (
    <div>
      <p className="font-semibold text-white">
        {broken.length ? `${broken.length} of ${result.claims.length} promises broken` : `All ${result.claims.length} promises held`}
      </p>
      <ul className="mt-3 space-y-3">
        {result.claims.map((c) => (
          <li key={c.id} className="flex gap-3 text-sm">
            <span className={`w-20 shrink-0 font-semibold ${c.level === "violated" ? "text-red-200" : "text-emerald-200"}`}>{c.level === "violated" ? "✘ Broken" : "✔ Held"}</span>
            <div className="min-w-0">
              <p className="text-haze-100">{c.says}</p>
              {c.example && <p className="mt-1 text-haze-200">When <strong className="text-white">{c.example.says}</strong>, the rule now gives <strong className="text-white">{c.example.answer}</strong>.</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-haze-300">
        <strong className="text-haze-100">Tested.</strong>{" "}
        {result.all ? `This rule has only ${result.tried} possible inputs, and your browser just tried them all.` : `Your browser just tried ${result.tried} inputs at the edges of the rule. That is not every input.`}
      </p>
    </div>
  );
}

function RuleLesson({ rule, onNext }: { rule: Rule; onNext: () => void }) {
  const [guess, setGuess] = useState<string | null>(null);
  const [changeId, setChangeId] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [wasBroken, setWasBroken] = useState(false);
  const request = useRef(0);
  const change = rule.changes.find((c) => c.id === changeId) ?? null, source = changed(rule, change);

  const check = useCallback(async (id: string | null) => {
    const mine = ++request.current; setChangeId(id); setBusy(true); setResult(null);
    let r: Result;
    try { const { checkRule } = await engine(); r = checkRule(rule, changed(rule, rule.changes.find((c) => c.id === id) ?? null)) as Result; } catch { r = { ok: false, problem: COULD_NOT }; }
    if (mine !== request.current) return;
    setResult(r); setBusy(false); if (id && r.ok) setWasBroken(true);
  }, [rule]);
  useEffect(() => () => { request.current++; }, []);

  const test = result?.ok ? result.claims.find((c) => c.test && c.testBites) ?? null : null;
  const command = `thunder prove ${rule.file.replace(".thunder", ".claims.json")}`;
  return (
    <div className="space-y-8">
      <section>
        <StepTitle n={1}>Read it</StepTitle>
        <p className="mt-2 text-haze-200">{rule.story}</p>
        <pre className={`${block} mt-4`} tabIndex={0} aria-label="The rule"><HighlightedSource source={rule.source.trimEnd()} /></pre>
      </section>

      <section className={step}>
        <StepTitle n={2}>Say what it gives</StepTitle>
        <p className="mt-2 text-haze-200">{rule.ask.question}</p>
        <div className="mt-4 flex flex-wrap gap-3" role="group" aria-label="Your answer">
          {rule.ask.choices.map((c) => <button key={c} type="button" aria-pressed={guess === c} className={option(guess === c)} onClick={() => setGuess(c)}>{c}</button>)}
        </div>
        <p aria-live="polite" className="mt-3 min-h-6 text-sm">
          {guess && <><strong className={guess === rule.ask.right ? "text-emerald-200" : "text-red-200"}>{guess === rule.ask.right ? "✔ Correct." : `✘ Incorrect: it gives ${rule.ask.right}.`}</strong> <span className="text-haze-200">{rule.ask.why}</span></>}
        </p>
      </section>

      <section className={step}>
        <StepTitle n={3}>Break it</StepTitle>
        <p className="mt-2 text-haze-200">Make one small mistake, the kind that is easy to miss in a review. Thunder checks what the team promised about this rule.</p>
        <div className="mt-4 flex flex-wrap gap-3" role="group" aria-label="The change">
          {rule.changes.map((c) => <button key={c.id} type="button" aria-pressed={changeId === c.id} className={option(changeId === c.id)} onClick={() => check(c.id)}>{c.label}</button>)}
          <button type="button" className={option(!changeId && !!result)} aria-pressed={!changeId && !!result} onClick={() => check(null)}>{wasBroken ? "Put it back and check again" : "Check it as it is"}</button>
        </div>
        {change && <pre className={`${block} mt-5 border-amber-300/40`} tabIndex={0} aria-label="The changed rule"><HighlightedSource source={source.trimEnd()} /></pre>}
        <div aria-live="polite" aria-busy={busy} className="mt-5 min-h-24">
          {busy && <p className="text-sm text-haze-300">Trying inputs…</p>}
          {result && !result.ok && <p role="alert" className="text-sm text-red-200">{result.problem}</p>}
          {result?.ok && <Promises result={result} />}
          {result?.ok && change && <p className="mt-4 text-haze-100">{change.means}</p>}
        </div>
      </section>

      <section className={step}>
        <StepTitle n={4}>Keep it from happening again</StepTitle>
        {test?.test ? (
          <>
            <p className="mt-2 text-haze-200">This test is made from the input above. Both were just run: it fails on the changed rule, and passes when the rule is put back.</p>
            <pre className={`${block} mt-4`} tabIndex={0} aria-label="The test"><HighlightedSource source={test.test.trimEnd()} /></pre>
            <div className="mt-3 flex flex-wrap gap-3">
              <CopyButton text={test.test} what="the test" />
              <button type="button" className="btn-ghost" onClick={() => save(rule.file, `${rule.source}\n${test.test}`)}>Save {rule.file} with the test</button>
            </div>
          </>
        ) : <p className="mt-2 text-sm text-haze-300">Break the rule in step 3, and the input that shows it becomes a test here.</p>}
      </section>

      <section className={step}>
        <StepTitle n={5}>Prove it</StepTitle>
        <p className="mt-2 text-haze-200">Trying inputs can miss one. A solver looks at every input at once, and then Thunder says <strong className="text-white">Proven</strong>. That runs on your computer, not on this page:</p>
        <div className="mt-4"><TerminalBlock text={`npm install -g @skillstech/thunderlang\n${command} --solver z3`} /></div>
        <p className="mt-2 text-sm text-haze-300">It needs <a className="text-gold-200 underline underline-offset-4" href="https://github.com/Z3Prover/z3">Z3</a>, which is free. Without <code>--solver z3</code> it tries inputs, as this page does.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="btn-ghost" onClick={() => save(rule.file, rule.source)}>Save {rule.file}</button>
          <button type="button" className="btn-ghost" onClick={() => save(rule.file.replace(".thunder", ".claims.json"), `${JSON.stringify(rule.claims, null, 2)}\n`)}>Save the promises</button>
        </div>
        <details className="mt-5 text-sm text-haze-200">
          <summary className="tap cursor-pointer text-haze-100">How the promises are written</summary>
          <ul className="mt-3 space-y-2">{(rule.claims.claims as unknown[]).map((c) => {
            const x = c as { id: string; says: string; when?: string; then?: string; never?: string };
            return <li key={x.id}><p>{x.says}</p><p className="font-mono text-[13px]"><HighlightedSource source={x.never ? `never ${x.never}` : `when ${x.when}, ${x.then}`} /></p></li>;
          })}</ul>
        </details>
        <button type="button" className="btn-primary mt-6" onClick={onNext}>{rule.id === RULES[0].id ? "Next: who may export data →" : "Next: add a new outcome →"}</button>
      </section>
    </div>
  );
}

function PaymentLesson() {
  const [source, setSource] = useState(PAYMENT.source);
  const [result, setResult] = useState<Payment | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => { try { const { checkPayment } = await engine(); if (live) { setResult(checkPayment(source) as Payment); setFailed(false); } } catch { if (live) setFailed(true); } }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [source]);
  const can = (edit: { find: string; replace: string }) => source.includes(edit.find) && !source.includes(edit.replace);
  const apply = (edit: { find: string; replace: string }) => setSource((s) => s.replace(edit.find, edit.replace));
  const missed = !!result?.problem && result.problem.code === "TC215";
  return (
    <div className="space-y-8">
      <section>
        <StepTitle n={1}>Read it</StepTitle>
        <p className="mt-2 text-haze-200">A payment ends one of two ways, and <code>describe</code> has a line for each.</p>
        <div className="tws mt-4"><CodeEditor value={source} onChange={setSource} label="The program (you can edit it)" rows={14} /></div>
        {!!result?.ways.length && <figure className="mt-5">
          <figcaption className="text-sm text-haze-300">The same program as a picture</figcaption>
          <p className="mt-2 font-mono text-[13px]"><HighlightedSource source="Depending on payment:" /></p>
          <ul className="ml-2 border-l border-white/20">
            {result.ways.map((w) => <li key={w.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-5 font-mono text-[13px]">
              <span className="rounded-lg border border-white/20 px-3 py-1.5"><span className="tok-type">{w.name}</span></span>
              <span aria-hidden="true" className="text-haze-400">→</span><span className="sr-only">gives</span>
              {w.gives ? <span><HighlightedSource source={w.gives} /></span> : <span className="rounded-lg border border-dashed border-red-300/70 px-3 py-1.5 font-sans text-red-200">No answer yet</span>}
            </li>)}
          </ul>
        </figure>}
        {source !== PAYMENT.source && <button type="button" className="btn-ghost mt-3" onClick={() => setSource(PAYMENT.source)}>Start again</button>}
      </section>
      <section className={step}>
        <StepTitle n={2}>Add a new way it can end</StepTitle>
        <p className="mt-2 text-haze-200">Some payments wait for the bank. Type <code>Pending</code> under <code>Declined with reason as text</code>, or let the button do it.</p>
        {can(PAYMENT.outcome) && <button type="button" className="btn-primary mt-4" onClick={() => apply(PAYMENT.outcome)}>Add “Pending”</button>}
        <div aria-live="polite" className="tws mt-4">
          {failed && <p className="text-sm text-red-200">{COULD_NOT}</p>}
          {result?.problem && <Problem problem={result.problem} source={source} role="status" />}
          {missed && <p className="mt-3 text-haze-100">Nobody had to remember this place. Thunder found it because every way a payment can end needs an answer.</p>}
          {result?.ok && <p className="text-sm text-emerald-200">✔ {result.pending ? "Every way a payment can end has an answer, the new one too." : "Every way a payment can end has an answer."}</p>}
        </div>
      </section>
      <section className={step}>
        <StepTitle n={3}>Answer it</StepTitle>
        <p className="mt-2 text-haze-200">Add <code>Pending:</code> under <code>Declined:</code>, with what to say.</p>
        {missed && can(PAYMENT.answer) && <button type="button" className="btn-primary mt-4" onClick={() => apply(PAYMENT.answer)}>Add an answer for “Pending”</button>}
        {result?.ok && result.pending && <details className="mt-4 text-sm text-haze-200"><summary className="tap cursor-pointer text-haze-100">See the same change in Python</summary><pre className={`${block} mt-3`} tabIndex={0}><HighlightedCode source={result.code ?? ""} lang="python" /></pre></details>}
      </section>
    </div>
  );
}

const TABS = [...RULES.map((r) => ({ id: r.id, label: r.title })), { id: "payment", label: "A new outcome" }];

export function BreakARule() {
  const [tab, setTab] = useState(TABS[0].id);
  const top = useRef<HTMLDivElement>(null);
  const open = (id: string) => { setTab(id); top.current?.scrollIntoView({ block: "start" }); top.current?.focus({ preventScroll: true }); };
  const rule = RULES.find((r) => r.id === tab);
  return (
    <div ref={top} tabIndex={-1} className="max-w-4xl scroll-mt-24 outline-none">
      <nav aria-label="Lessons on this page" className="mb-8 flex flex-wrap gap-2">
        {TABS.map((t, i) => <button key={t.id} type="button" aria-current={tab === t.id ? "step" : undefined} className={option(tab === t.id)} onClick={() => setTab(t.id)}>{i + 1}. {t.label}</button>)}
      </nav>
      {rule ? <RuleLesson key={rule.id} rule={rule} onNext={() => open(TABS[TABS.findIndex((t) => t.id === rule.id) + 1].id)} /> : <PaymentLesson />}
    </div>
  );
}
