"use client";

// Guess first, then the answer with its reasons. The model a visitor should hold: "Thunder reads each version into
// the same plain words and runs them on the same cases, so a difference shows up as a different answer, not an opinion."
import { HighlightedCode } from "@/lib/highlight";
import { HighlightedSentence } from "@/lib/reading";
import { useState } from "react";
import { countChallenge } from "@/lib/count";
import { SubscribeOffer } from "@/components/SubscribeOffer";

export type Version = {
  key: string; label: string; path: string; source: string;
  rules: { when: string | null; result: string }[];
  verdict: { same: boolean; says: string };
};

export function ChallengeClient({ offer = false, issue, why, title, rule, versions, referenceLabel }: { offer?: boolean; issue: number; why: string; title: string; rule: string; versions: Version[]; referenceLabel: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const odd = versions.find((v) => !v.verdict.same)!;

  function pick(key: string) {
    setPicked(key);
    setShown(true);
    countChallenge(issue, key === odd.key);
  }

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-gold-300/30 bg-gold-400/[0.06] p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-gold-200">The rule: {title}</p>
        <p className="mt-2 text-lg text-white">{rule}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {versions.map((v) => {
          const mine = picked === v.key;
          return (
            <div key={v.key} className={`flex flex-col rounded-2xl border p-4 ${shown && v === odd ? "border-[#FCA5A5]/50" : "border-white/10"}`}>
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-white">{v.label}</p>
                {!shown && (
                  <button type="button" onClick={() => pick(v.key)} className="btn-ghost px-3 py-1.5 text-sm active:scale-[0.99]">This one is different</button>
                )}
                {shown && mine && <span className="text-xs text-haze-300">Your pick</span>}
              </div>
              <pre className="mt-3 flex-1 overflow-x-auto rounded-xl bg-white/[0.04] px-3 py-2 font-mono text-[13px] leading-6 text-haze-100" style={{ colorScheme: "dark" }}><HighlightedCode source={v.source} lang={v.path} /></pre>
              {shown && (
                <div className="mt-3 space-y-2 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wider text-haze-400">Read in Thunder</p>
                  <ul className="space-y-1 text-haze-200">
                    {v.rules.map((r, i) => (
                      <li key={i}>
                        <span className="text-haze-400">{r.when == null ? "Otherwise" : i === 0 ? "If" : "Else if"}</span> {r.when != null && <HighlightedSentence text={r.when} />}{" "}
                        <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the fee is</span>{" "}
                        <strong className="font-semibold text-gold-200">{r.result}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className={v.verdict.same ? "text-haze-300" : "font-medium text-[#FCA5A5]"}>
                    <span aria-hidden>{v.verdict.same ? "= " : "≠ "}</span>{v.verdict.same ? "" : "Different: "}{v.verdict.says}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div aria-live="polite">
        {!shown && (
          <button type="button" onClick={() => setShown(true)} className="text-sm text-haze-300 underline decoration-white/30 underline-offset-4 hover:text-white">
            Show the answer without guessing
          </button>
        )}
        {shown && (
          <div className="rounded-2xl border border-white/10 p-5">
            <p className="text-lg font-semibold text-white">
              {picked == null ? `The different one is ${odd.label}.` : picked === odd.key ? `Right: it's ${odd.label}.` : `Not quite: it's ${odd.label}.`}
            </p>
            <p className="mt-2 text-haze-200">
              In {odd.label}: {odd.verdict.says.charAt(0).toLowerCase() + odd.verdict.says.slice(1)} {why}
            </p>
            <p className="mt-3 text-sm text-haze-400">
              How Thunder knows: it read each version into the same plain rules, then ran every version and the {referenceLabel} one on
              the same edge cases (the limit, either side of it, member or not). The versions that look different but give the same
              answers are marked the same. This is a check on those cases, not a proof for every possible input.
            </p>
          </div>
        )}
        {shown && offer && <div className="mt-5"><SubscribeOffer /></div>}
      </div>
    </div>
  );
}
