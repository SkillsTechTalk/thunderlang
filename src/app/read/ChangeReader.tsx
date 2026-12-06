"use client";

// Read a change: the code before and after, and what the change did to what the code does, in plain sentences (the
// same review `thunder review` writes on a pull request). The model a reader should hold: "Thunder compares what the
// two versions do, not how their text differs, and says which changes need a careful look first."
import { useState } from "react";
import { thunderReview } from "../../../compiler/src/review.mjs";
import { detectLanguage } from "../../../compiler/src/read.mjs";
import type { Review } from "../../../compiler/src/review.d.mts";
import { ReviewList } from "@/components/thunder/ThunderReviewSample";
import { countReading } from "@/lib/count";
import { pastedFileName } from "@/lib/share-link.mjs";
import { field } from "./parts";

const EXAMPLES = [
  {
    key: "member",
    label: "Python: members skip the refund check",
    before: `def refund(amount, within_window, is_member):
    if amount <= 100 and within_window:
        return "Approve"
    return "Review"
`,
    after: `def refund(amount, within_window, is_member):
    if is_member:
        return "Approve"
    if amount <= 100 and within_window:
        return "Approve"
    return "Review"
`,
  },
  {
    key: "shipping",
    label: "TypeScript: free shipping moves to $75",
    before: `export function shippingFee(total: number): number {
  if (total >= 50) {
    return 0;
  }
  return 5.99;
}
`,
    after: `export function shippingFee(total: number): number {
  if (total >= 75) {
    return 0;
  }
  return 5.99;
}
`,
  },
  {
    key: "admin",
    label: "Python: an admin check disappears",
    before: `def delete_invoice(user, invoice):
    if not user.is_admin:
        raise PermissionError("Only admins can delete invoices")
    if invoice.paid:
        raise ValueError("A paid invoice cannot be deleted")
    invoice.delete()
`,
    after: `def delete_invoice(user, invoice):
    if invoice.paid:
        raise ValueError("A paid invoice cannot be deleted")
    invoice.delete()
`,
  },
];

type Outcome = { review: Review } | { error: string } | null;

export function ChangeReader() {
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [example, setExample] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [missing, setMissing] = useState<string | null>(null);

  function review(b: string, a: string, from: string | null) {
    if (!b.trim() || !a.trim()) {
      setOutcome(null);
      setMissing(!b.trim() && !a.trim() ? "Paste the code before the change and after it, or try an example." : !b.trim() ? "Paste the code from before the change too." : "Paste the code from after the change too.");
      return;
    }
    setMissing(null);
    try {
      // One name for both sides, so Thunder pairs the two versions of each function.
      const language = detectLanguage(a);
      const path = pastedFileName(language);
      const r = thunderReview([{ path, source: b }], [{ path, source: a }]);
      setOutcome({ review: r });
      countReading(from ? "example" : "change", language);
    } catch (e) {
      setOutcome({ error: e instanceof Error ? e.message : "These two versions could not be compared." });
    }
  }

  function tryExample(key: string) {
    const ex = EXAMPLES.find((e) => e.key === key)!;
    setExample(key);
    setBefore(ex.before);
    setAfter(ex.after);
    review(ex.before, ex.after, key);
  }

  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLTextAreaElement>) => { set(e.target.value); setExample(null); setMissing(null); };
  const box = `${field} block w-full resize-y font-mono text-[13px] leading-6`;
  const r = outcome && "review" in outcome ? outcome.review : null;
  const nothing = r && r.items.length === 0;

  return (
    <div className="space-y-8">
      <section aria-labelledby="change-input" className="space-y-4">
        <h2 id="change-input" className="text-xl font-semibold text-white">1. Paste the code before and after a change</h2>
        <p className="max-w-2xl text-haze-300">Thunder compares what the two versions <em>do</em>, not how their text differs: which answers moved, which checks were added or removed, and what needs a careful look first.</p>
        <div role="group" aria-label="Examples" className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex.key} type="button" aria-pressed={example === ex.key} onClick={() => tryExample(ex.key)}
              className={`rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 active:bg-white/10 ${example === ex.key ? "border-gold-300/60 bg-gold-400/10 text-white" : "border-white/15 text-haze-300 hover:text-haze-100"}`}>
              {ex.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Two versions to compare" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-haze-100">
              Before the change
              <textarea autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={before} onChange={edit(setBefore)} rows={12} spellCheck={false} wrap="off" className={box} style={{ colorScheme: "dark" }}
                placeholder="The function as it was" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-haze-100">
              After the change
              <textarea autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={after} onChange={edit(setAfter)} rows={12} spellCheck={false} wrap="off" className={box} style={{ colorScheme: "dark" }}
                placeholder="The same function, changed" />
            </label>
          </div>
          {missing && <p role="alert" className="text-sm text-amber-200">{missing}</p>}
          <button type="button" onClick={() => review(before, after, example)} className="btn-primary active:scale-[0.99]">Review the change</button>
          <p className="text-xs text-haze-400">Compared in your browser, with no AI. Your code is not sent anywhere.</p>
        </div>
      </section>

      <section aria-labelledby="change-output" aria-live="polite" className="space-y-4">
        <h2 id="change-output" className="text-xl font-semibold text-white">2. What the change does</h2>
        {!outcome && <p className="text-haze-300">Paste both versions, or try an example, to see what changed in what the code does.</p>}
        {outcome && "error" in outcome && (
          <p role="alert" className="rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-100">{outcome.error} Your code is still in the boxes.</p>
        )}
        {nothing && <p className="text-haze-100">Thunder found no change in what this code does: the two versions read the same.</p>}
        {r && !nothing && <ReviewList review={r} pasted />}
        {r && (
          <p className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-xs leading-relaxed text-haze-400">
            Read from the code by pattern, with no AI. Where Thunder says answers changed or stayed the same, it ran both
            versions of the rule on the edge cases (not on every input). Code it can&apos;t read is marked for a person, not
            guessed. On a pull request, <code className="font-mono text-haze-200">thunder review</code> writes the same review.
          </p>
        )}
      </section>
    </div>
  );
}
