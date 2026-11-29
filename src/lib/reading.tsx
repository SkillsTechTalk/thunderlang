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
            ? <span key={k} className={t.role === "structure" || t.role === "question" ? "font-semibold" : undefined} style={{ color: COLORS[t.role].hex }}>{t.text}</span>
            : <Fragment key={k}>{t.text}</Fragment>))}
        </Fragment>
      ))}
    </>
  );
}

/** One sentence of a reading on its own ("If the total is at least 100"), colored as it is inside a reading. */
export function HighlightedSentence({ text }: { text: string }) {
  return (
    <>
      {thunderTokens(`  - ${text}`).slice(2).map((t, k) => (t.role ? <span key={k} style={{ color: COLORS[t.role].hex }}>{t.text}</span> : <Fragment key={k}>{t.text}</Fragment>))}
    </>
  );
}
