// A rules card: what a piece of code decides, in plain words. Used for the preview before sharing and on /rules.
// Every word comes from a link anyone could have made, so it is only ever shown as text.
import { HighlightedSentence } from "@/lib/reading";
export type Card = { v: 1; language: string; decisions: { name: string; rules: { when: string; result: string }[]; otherwise: string | null }[] };

export const LANGUAGE_NAMES: Record<string, string> = { typescript: "TypeScript", javascript: "JavaScript", python: "Python", csharp: "C#", java: "Java", rattle: "Rattle", go: "Go", rust: "Rust", kotlin: "Kotlin", php: "PHP", ruby: "Ruby", swift: "Swift", c: "C", cpp: "C++", sql: "SQL", r: "R", scala: "Scala", elixir: "Elixir" };

export function RulesCard({ card }: { card: Card }) {
  const lang = LANGUAGE_NAMES[card.language] ?? "this";
  return (
    <div className="rounded-2xl border border-gold-300/30 bg-ink-950/70 p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-gold-200">Rules read by Thunder from {lang} code</p>
      <ul className="mt-3 space-y-4">
        {card.decisions.map((d, i) => (
          <li key={i}>
            <p className="font-semibold text-white">{d.name}</p>
            <ul className="mt-1.5 space-y-1 text-sm text-haze-200">
              {d.rules.map((r, j) => (
                <li key={j}>
                  <span className="text-haze-400">{j === 0 ? "If" : "Else if"}</span> <HighlightedSentence text={r.when} />{" "}
                  <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span>{" "}
                  <strong className="font-semibold text-gold-200">{r.result}</strong>
                </li>
              ))}
              {d.otherwise != null && (
                <li><span className="text-haze-400">Otherwise</span> <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span> <strong className="font-semibold text-gold-200">{d.otherwise}</strong></li>
              )}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
