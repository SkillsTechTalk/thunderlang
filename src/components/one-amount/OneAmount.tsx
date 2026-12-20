"use client";
// The first thing on the home page: every test passed, one amount is still wrong. Look for it yourself, then see what found it.
import Link from "next/link";
import { useState } from "react";
import { HighlightedCode } from "@/lib/highlight";
import FOUND from "@/lib/one-amount.json";
import { centsOf, dollars, RECIPIENT, SENDER, whyNot } from "./amounts.mjs";

type Try = { cents: number; sender: string; recipient: string; right: boolean };
const IDEAS = [1000, 4999, 1];

export function OneAmount() {
  const [text, setText] = useState("");
  const [tries, setTries] = useState<Try[]>([]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const last = tries[0] ?? null, found = tries.some((t) => !t.right);

  async function run(cents: number | null, why = "") {
    if (busy) return;
    if (cents == null) { setProblem(why || `Type an amount from $0.01 to $${SENDER}.00.`); return; }
    setProblem(""); setBusy(true); setText(dollars(cents).slice(1));
    try { const { transfer } = await import("./rule.mjs"); const r = transfer(cents); setTries((was) => [{ cents, ...r }, ...was.filter((t) => t.cents !== cents)]); }
    catch { setProblem("The transfer could not run here. Reload the page to try again."); }
    setBusy(false);
  }

  return (
    <div className="rounded-[1.35rem] bg-gradient-to-b from-gold-300/50 via-white/10 to-white/5 p-px shadow-[0_30px_120px_-40px_rgba(167,139,250,0.55)]">
      <div className="rounded-[1.3rem] bg-ink-900/95 p-5 sm:p-7">
        <h2 className="text-2xl font-semibold text-white">All {FOUND.tests} tests pass. One amount is still wrong.</h2>
        <p className="mt-2 text-haze-200">A transfer takes an amount from the sender and gives it to the recipient. Someone hid one wrong line in its code. Can you find the amount that goes wrong?</p>

        <form className="mt-5" onSubmit={(e) => { e.preventDefault(); run(centsOf(text), whyNot(text)); }} noValidate>
          <label htmlFor="one-amount" className="text-sm text-haze-100">The sender has ${SENDER}, the recipient ${RECIPIENT}. Send:</label>
          <div className="mt-2 flex gap-2">
            <span className="flex min-w-0 flex-1 items-center rounded-xl border border-white/25 bg-ink-950 px-3 focus-within:outline focus-within:outline-2 focus-within:outline-gold-300">
              <span aria-hidden="true" className="text-haze-300">$</span>
              <input id="one-amount" inputMode="decimal" autoComplete="off" placeholder="10.00" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!problem} aria-describedby="one-amount-says" className="w-full min-w-0 bg-transparent px-2 py-3 font-mono text-base text-white outline-none placeholder:text-haze-400" />
            </span>
            <button type="submit" className="btn-primary shrink-0" disabled={busy}>{busy ? "Sending…" : "Send it"}</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {IDEAS.map((c) => <button key={c} type="button" onClick={() => run(c)} className="tap rounded-full border border-white/15 px-3 py-1 font-mono text-sm text-haze-200 hover:border-gold-300/50 active:bg-white/10">{dollars(c)}</button>)}
          </div>
        </form>
        <div id="one-amount-says" aria-live="polite" className="mt-3 min-h-[3.25rem] text-sm">
          {problem ? <p className="text-red-200">{problem}</p>
            : last && <>
              <p className={last.right ? "text-emerald-200" : "text-red-200"}><strong>{last.right ? "✔ Right." : "✘ Wrong."}</strong> <span className="text-haze-100">After {dollars(last.cents)}, the sender has {last.sender} and the recipient {last.recipient}.{!last.right && " It said the transfer went through, and no money moved."}</span></p>
              <p className="mt-1 text-haze-300">{found ? "You found it: $7.31 is the only one." : `${tries.length} of 5,000 amounts tried, ${tries.length === 1 ? "and it is" : "all"} right.`}</p>
            </> || <p className="text-haze-300">You can send 5,000 different amounts. Only one goes wrong.</p>}
        </div>

        <details className="mt-3 rounded-xl border border-white/15 px-4 py-3">
          <summary className="tap cursor-pointer font-medium text-gold-200">Show me what Thunder found</summary>
          <p className="mt-3 text-haze-100">Exactly <strong className="text-white">$7.31</strong>. No test tried it. Thunder compared the code with the rule for <strong className="text-white">every amount at once</strong>, then named the line:</p>
          <p className="mt-3 text-sm text-haze-300">{FOUND.file}, line {FOUND.line}</p>
          <pre className="mt-1 whitespace-pre-wrap break-words rounded-xl border border-red-300/40 bg-ink-950/80 p-4 font-mono text-[13px] leading-6" aria-label="The changed line"><code><HighlightedCode source={FOUND.added.join("\n")} lang="python" /></code></pre>
          <p className="mt-3 text-sm text-haze-200">Run it yourself, in any of six languages: <Link href="/docs/claims#the-code-proved-for-every-input" className="text-gold-200 underline underline-offset-4">how it works, and what it does not cover</Link>. It uses Z3, a free solver you install.</p>
        </details>
        <p className="mt-4 text-xs text-haze-300">Your browser runs the changed rule here. The {FOUND.tests} tests and the line come from a real run on {FOUND.language} code.</p>
      </div>
    </div>
  );
}
