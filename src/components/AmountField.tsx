"use client";

// The one box for typing an amount or a number anywhere on the site. It tells its owner the number it
// read, or null when the text is not one, so no answer is ever shown for something else. The reason
// sits under the box and is announced; the text typed is kept for correcting.

import { useId, useState } from "react";
import { readAmount } from "@/lib/amount.mjs";

export function AmountField({ value, money, label, onRead, keeps, boxClassName = "", inputClassName = "", id, grow = false }: {
  /** The number in use. When its owner changes it, the box shows it. */
  value: number;
  /** An amount of money (two decimals, $ allowed), or a plain number. */
  money: boolean;
  /** The accessible name. Leave it out when a visible label already names the box (pass `id`). */
  label?: string;
  /** The number read, or null when the text is not one. */
  onRead: (n: number | null) => void;
  /** Said after the reason when the old number stays in use, like "The rule still uses $100." */
  keeps?: string;
  boxClassName?: string;
  inputClassName?: string;
  id?: string;
  /** Size the box to the text typed. */
  grow?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const [seen, setSeen] = useState(value);
  const whyId = `${useId()}-why`;
  const read = readAmount(text, { money });
  if (seen !== value) { setSeen(value); if (!(read.ok && read.value === value)) setText(String(value)); }
  const why = read.ok ? "" : read.why;
  return <span className="inline-flex min-w-0 max-w-full flex-col align-top">
    <span className={`inline-flex items-center gap-0.5 ${boxClassName} ${why ? "!border-red-300" : ""}`}>
      {money && !text.includes("$") && <span aria-hidden="true">$</span>}
      <input id={id} aria-label={label} inputMode="decimal" autoComplete="off" value={text} size={grow ? Math.max(2, text.length) : undefined}
        aria-invalid={!!why} aria-describedby={whyId} className={`min-w-0 bg-transparent outline-none ${inputClassName}`}
        onChange={(e) => { setText(e.target.value); const r = readAmount(e.target.value, { money }); onRead(r.ok ? r.value : null); }} />
    </span>
    <span id={whyId} aria-live="polite" className="max-w-[20rem] text-xs font-normal leading-5 text-red-200">{why && <span className="mt-1 block"><span aria-hidden="true">! </span>{why}{keeps ? ` ${keeps}` : ""}</span>}</span>
  </span>;
}
