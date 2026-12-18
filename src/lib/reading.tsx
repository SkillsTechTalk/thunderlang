import { Fragment } from "react";
import { COLORS, thunderTokens } from "../../compiler/src/visual.mjs";

/** Thunder Text (a reading of code, in words), each word colored by the role the compiler gives it, like an IDE. */
export function HighlightedReading({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && "\n"}
          {thunderTokens(line).map((t, k) => (t.role
            ? <span key={k} className={t.role === "structure" || t.role === "question" ? "font-semibold" : undefined} style={{ color: `var(--tl-c-${t.role}, ${COLORS[t.role].hex})` }}>{t.text}</span>
            : <Fragment key={k}>{t.text}</Fragment>))}
        </Fragment>
      ))}
    </>
  );
}

type Tok = ReturnType<typeof thunderTokens>;
const spans = (toks: Tok) => toks.map((t, k) => (t.role ? <span key={k} style={{ color: `var(--tl-c-${t.role}, ${COLORS[t.role].hex})` }}>{t.text}</span> : <Fragment key={k}>{t.text}</Fragment>));

/** One sentence of a reading on its own ("If the total is at least 100"), colored as it is inside a reading. */
export function HighlightedSentence({ text }: { text: string }) {
  return <>{spans(thunderTokens(`  - ${text}`).slice(2))}</>;
}

/** A question Thunder asks ("Is days late more than 0?"), colored as it is after "Ask:" in a reading. */
export function HighlightedQuestion({ text }: { text: string }) {
  return <>{spans(thunderTokens(`  - Ask: ${text}`).slice(4))}</>;
}

/** Text that may or may not be a Thunder sentence (a quiz choice): colored only when it starts like one. */
export function HighlightedIfThunder({ text }: { text: string }) {
  const toks = thunderTokens(`  - ${text}`).slice(2);
  const first = toks.find((t) => t.text.trim());
  return <>{toks.length > 1 && first?.role && first.role !== "amount" ? spans(toks) : text}</>;
}
