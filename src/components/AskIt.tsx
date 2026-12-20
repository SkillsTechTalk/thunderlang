"use client";

import { useMemo, useState } from "react";
import type { PlainModel } from "../../compiler/src/plain-contract.d.mts";
import { explainPlain, formatValue } from "../../compiler/src/plain-contract.mjs";
import { AnswerView } from "@/app/try/RuleVisual";
import { ExampleGlyph } from "@/app/try/Glyphs";
import { AmountField } from "@/components/AmountField";

const ring = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300";
const within = "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-gold-300";

/** Ask a Thunder card about one case: set each fact, see the answer and the reason for every condition. */
export function AskIt({ model }: { model: PlainModel }) {
  const initial = useMemo(() => Object.fromEntries(model.inputs.map((i) => {
    const lits = model.rules.flatMap((r) => r.conditions).filter((c) => c.input === i.id);
    if (i.kind === "yesno") return [i.id, true];
    if (i.kind === "number" || i.kind === "dollars") { const n = lits.map((c) => c.value).filter((v): v is number => typeof v === "number"); return [i.id, n.length ? Math.max(...n) : 0]; }
    const t = lits.map((c) => c.value).find((v) => typeof v === "string");
    return [i.id, typeof t === "string" ? t : ""];
  })), [model]);
  const [values, setValues] = useState<Record<string, number | boolean | string>>(initial);
  // Inputs whose typed text is not a number: no answer is shown until each one is.
  const [unread, setUnread] = useState<string[]>([]);
  const askable = model.inputs.filter((i) => i.kind !== "other");
  let explanation: ReturnType<typeof explainPlain> | null = null;
  try { explanation = explainPlain(model, values); } catch { explanation = null; }
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-sm text-haze-300"><ExampleGlyph />Ask it:</p>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {askable.map((i) => i.kind === "yesno"
          ? <button key={i.id} type="button" aria-pressed={values[i.id] === true} onClick={() => setValues({ ...values, [i.id]: !values[i.id] })}
              className={`rounded-lg border border-white/15 px-3 py-1 text-sm tok-id ${ring}`}>{formatValue(i, values[i.id] as boolean)}</button>
          : <label key={i.id} className="flex items-start gap-1.5 text-sm"><span className="tok-id py-1">{i.label.replace(/^the /, "")}</span>
              {i.kind === "text"
                ? <input value={String(values[i.id])} onChange={(e) => setValues({ ...values, [i.id]: e.target.value })}
                    className={`w-24 rounded-md border border-white/25 bg-white/[0.06] px-2 py-1 tok-str ${ring}`} />
                : <AmountField value={values[i.id] as number} money={i.kind === "dollars"} boxClassName={`w-24 rounded-md border border-white/25 bg-white/[0.06] px-2 py-1 tok-num ${within}`} inputClassName="w-full"
                    onRead={(n) => { setUnread((u) => u.filter((id) => id !== i.id).concat(n == null ? [i.id] : [])); if (n != null) setValues({ ...values, [i.id]: n }); }} />}</label>)}
      </div>
      {unread.length ? <p className="text-sm text-haze-200">No answer yet. The rule is asked once every value above can be read.</p>
        : explanation ? <AnswerView model={model} values={values} explanation={explanation} context="" />
        : <p className="text-sm text-haze-400">Thunder can draw this rule but can&apos;t run it with these values.</p>}
    </div>
  );
}
