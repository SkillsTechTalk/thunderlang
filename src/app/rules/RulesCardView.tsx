"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { parseCardFragment } from "@/lib/rules-card.mjs";
import { RulesCard, type Card } from "@/components/RulesCard";

type State = { kind: "loading" } | { kind: "none" } | { kind: "error"; reason: string } | { kind: "card"; card: Card };

export function RulesCardView() {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    const load = () => parseCardFragment(window.location.hash).then((r) =>
      setState(r == null ? { kind: "none" } : r.ok ? { kind: "card", card: r.card as Card } : { kind: "error", reason: r.reason }));
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-3xl font-semibold text-white">What this code decides</h1>
      <div aria-live="polite">
        {state.kind === "loading" && <p className="text-haze-300">Opening the rules…</p>}
        {state.kind === "none" && (
          <p className="text-haze-200">This page shows a rules card someone shared: what their code decides, in plain words. This link has no card in it. Read your own code to make one.</p>
        )}
        {state.kind === "error" && <p role="alert" className="rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-100">{state.reason}</p>}
        {state.kind === "card" && (
          <div className="space-y-3">
            <RulesCard card={state.card} />
            <p className="text-xs leading-relaxed text-haze-400">
              Shared by someone who read their code in Thunder. The code isn&apos;t in this link: only these words are. Thunder read
              them from the code by pattern, with no AI, so the same code always gives the same words. They show what the code does,
              not what it was meant to do.
            </p>
          </div>
        )}
      </div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <p className="font-semibold text-white">See what your own code decides</p>
        <p className="mt-1 text-haze-300">Paste a function and read its rules in plain words. Free, in your browser, and your code isn&apos;t sent anywhere.</p>
        <Link href="/" className="btn-primary mt-3 inline-flex">Read your code</Link>
      </div>
    </div>
  );
}
