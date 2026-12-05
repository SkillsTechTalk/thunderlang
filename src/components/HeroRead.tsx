"use client";

// The front door (home page): paste code, see the rules it enforces in plain words, right here. The model a visitor
// should hold: "Thunder reads my code and tells me what it decides, line by line; nothing leaves my browser."
// It uses the same reader as /read, which shows the full reading with the code beside it.
import { useRef, useState } from "react";
import { readCode, type ReadItem, type Reading } from "../../compiler/src/read.mjs";
import { READ_SAMPLES } from "@/app/read/samples.mjs";
import { THUNDERED_SAMPLES } from "@/lib/thundered-samples";
import { countReading, countShare } from "@/lib/count";
import { buildCardUrl, cardFromReading, cardLeftOut } from "@/lib/rules-card.mjs";
import { RulesCard, type Card } from "@/components/RulesCard";
import { HANDOFF_KEY } from "@/lib/read-handoff";

const fromRead = (key: string) => READ_SAMPLES.find((s) => s.key === key)!;
const ts = THUNDERED_SAMPLES.find((s) => s.key === "typescript")!;
// Three everyday decisions: money, grades, and who may do what.
const EXAMPLES = [
  { key: "ts-refund", label: "TypeScript: refund rule", source: ts.source, language: "typescript" },
  { key: "py-grades", label: "Python: course grading", source: fromRead("python-grading").source, language: "python" },
  { key: "cs-access", label: "C#: who can open a document", source: fromRead("csharp-access").source, language: "csharp" },
];
const NAMES: Record<string, string> = { typescript: "TypeScript", javascript: "JavaScript", python: "Python", csharp: "C#", java: "Java", go: "Go", rust: "Rust", kotlin: "Kotlin", php: "PHP", ruby: "Ruby", swift: "Swift", c: "C", cpp: "C++", sql: "SQL", r: "R" };
const SHOWN = 3;

type Outcome = { reading: Reading; rules: ReadItem[] } | { error: string } | null;

export function HeroRead() {
  const [source, setSource] = useState("");
  const [example, setExample] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [empty, setEmpty] = useState(false);
  const [opening, setOpening] = useState(false);
  // Sharing: first a preview of exactly what the link holds, then the link (copied, or shown to copy by hand).
  const [share, setShare] = useState<null | { card: Card; leftOut: number; url?: string; copied?: boolean; problem?: string }>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  function read(code: string, from: string | null, language?: string) {
    if (!code.trim()) { setEmpty(true); setOutcome(null); box.current?.focus(); return; }
    setEmpty(false);
    setShare(null);
    try {
      const reading = readCode(code, language ? { language } : {});
      setOutcome({ reading, rules: reading.items.filter((i) => i.kind === "decision") });
      countReading(from ? "example" : "own", reading.language);
    } catch (e) {
      setOutcome({ error: e instanceof Error ? e.message : "This code could not be read." });
    }
  }

  function tryExample(key: string) {
    const ex = EXAMPLES.find((e) => e.key === key)!;
    setExample(key);
    setSource(ex.source);
    read(ex.source, key, ex.language);
  }

  // The full reader (/read) opens with this code: it is handed over in this tab's session storage, so it still
  // never leaves the browser, and is removed as soon as /read takes it.
  function openFull() {
    if (!outcome || !("reading" in outcome)) return;
    setOpening(true);
    try { sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ code: source, language: outcome.reading.language })); } catch { /* (/read opens with its own example) */ }
    window.location.href = "/read";
  }

  function previewShare() {
    if (!outcome || !("reading" in outcome)) return;
    const card = cardFromReading(outcome.reading) as Card | null;
    if (card) setShare({ card, leftOut: cardLeftOut(outcome.reading) });
  }

  async function copyShare() {
    if (!share) return;
    const link = await buildCardUrl(window.location.origin, share.card);
    if (!link.ok) { setShare({ ...share, problem: "These rules are too long for a link. Try sharing one function." }); return; }
    countShare("rules");
    let copied = false;
    try { await navigator.clipboard.writeText(link.url); copied = true; } catch { /* shown below to copy by hand */ }
    setShare({ ...share, url: link.url, copied, problem: undefined });
  }

  const language = outcome && "reading" in outcome ? NAMES[outcome.reading.language] ?? outcome.reading.language : "";

  return (
    <div className="rounded-[1.3rem] bg-ink-900/95 p-5 sm:p-7">
      <form onSubmit={(e) => { e.preventDefault(); read(source, example, EXAMPLES.find((x) => x.key === example)?.language); }}>
        <label htmlFor="hero-code" className="text-base font-semibold text-white">Paste code you want to understand</label>
        <textarea
          id="hero-code"
          ref={box}
          value={source}
          onChange={(e) => { setSource(e.target.value); setExample(null); setEmpty(false); }}
          rows={7}
          spellCheck={false}
          wrap="off"
          placeholder={"Paste a function from your project:\nPython, TypeScript, Java, C#, Go, Rust…"}
          aria-describedby="hero-code-note"
          className="mt-3 block w-full resize-y rounded-xl border border-white/15 bg-ink-950/80 p-3 font-mono text-[13px] leading-6 text-haze-100 placeholder:text-haze-400 focus:outline focus:outline-2 focus:outline-gold-300"
          style={{ colorScheme: "dark" }}
        />
        <p id="hero-code-note" className="mt-2 text-xs text-haze-400">Read in your browser, with no AI. Your code is not sent anywhere.</p>
        {empty && <p role="alert" className="mt-2 text-sm text-amber-200">Paste some code first, or try one of the examples below.</p>}
        <button type="submit" className="btn-primary mt-4 w-full active:scale-[0.99]">Read what it does</button>
      </form>

      <div className="mt-4">
        <p className="text-xs text-haze-300">Or try an example:</p>
        <div role="group" aria-label="Examples" className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex.key} type="button" aria-pressed={example === ex.key} onClick={() => tryExample(ex.key)}
              className={`rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 active:bg-white/10 ${example === ex.key ? "border-gold-300/60 bg-gold-400/10 text-white" : "border-white/15 text-haze-200 hover:text-white"}`}>
              {ex.label}
            </button>
          ))}
        </div>
      </div>

      <p className="mt-4 text-sm text-haze-300">
        Reviewing a change?{" "}
        <a href="/read?mode=change" className="tap font-medium text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">Compare the code before and after</a>
      </p>

      <div aria-live="polite" className="mt-5">
        {outcome && "error" in outcome && (
          <p role="alert" className="rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-100">
            {outcome.error} Your code is still in the box: check it is one whole file or function, or open the full reader.
          </p>
        )}
        {outcome && "reading" in outcome && (
          <div className="border-t border-white/10 pt-5">
            <p className="text-haze-100">
              {outcome.rules.length > 0
                ? <>This {language} code decides <strong className="text-white">{outcome.rules.length} thing{outcome.rules.length === 1 ? "" : "s"}</strong>. In plain words:</>
                : <>Thunder read this {language} code but found no decisions (if/else, switch, or return rules) to draw. A function that decides something reads best.</>}
            </p>
            {outcome.rules.length > 0 && (
              <ul className="mt-3 space-y-3">
                {outcome.rules.slice(0, SHOWN).map((it) => (
                  <li key={it.id} className="rounded-xl border border-white/10 bg-ink-950/50 p-3">
                    <p className="text-sm font-semibold text-white">{it.label ?? it.name} <span className="font-normal text-haze-400">· line {it.line}</span></p>
                    <ul className="mt-2 space-y-1 text-sm text-haze-200">
                      {(it.rules ?? []).map((r, i) => (
                        <li key={i}><span className="text-haze-400">{i === 0 ? "If" : "Else if"}</span> {r.says} <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span> <strong className="font-semibold text-gold-200">{r.result}</strong> <span className="text-xs text-haze-400">line {r.line}</span></li>
                      ))}
                      {it.otherwise && <li><span className="text-haze-400">Otherwise</span> <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span> <strong className="font-semibold text-gold-200">{it.otherwise.result}</strong></li>}
                      {!(it.rules ?? []).length && !it.otherwise && <li>{it.says}</li>}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            {outcome.rules.length > SHOWN && <p className="mt-2 text-sm text-haze-300">And {outcome.rules.length - SHOWN} more in the full reading.</p>}
            <button type="button" onClick={openFull} disabled={opening} className="btn-ghost mt-4 w-full">
              {opening ? "Opening the full reading…" : "See the full reading, with the code beside it →"}
            </button>
            {outcome.rules.length > 0 && !share && (
              <button type="button" onClick={previewShare} className="mt-2 w-full text-sm text-haze-300 underline decoration-white/30 underline-offset-4 hover:text-white">
                Share these rules (not your code)
              </button>
            )}
            {share && (
              <div className="mt-4 space-y-3 rounded-xl border border-white/10 p-3">
                <p className="text-sm text-haze-100">The link will hold exactly these words, and not your code. Anyone with the link can read them, so check the names and values say nothing private.</p>
                <RulesCard card={share.card} />
                {share.leftOut > 0 && <p className="text-xs text-haze-400">The card keeps the first 5 rules; {share.leftOut} more are left out.</p>}
                {!share.url && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={copyShare} className="btn-primary active:scale-[0.99]">Copy the link</button>
                    <button type="button" onClick={() => setShare(null)} className="btn-ghost">Don&apos;t share</button>
                  </div>
                )}
                {share.problem && <p role="alert" className="text-sm text-amber-200">{share.problem}</p>}
                {share.url && (
                  <div role="status" className="space-y-2 text-sm">
                    <p className="text-haze-100">{share.copied ? "Link copied. Nothing was uploaded: the rules are inside the link itself." : "Copy this link (your browser didn't allow copying automatically):"}</p>
                    <input readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} aria-label="Link to these rules" className="w-full rounded-lg border border-white/15 bg-ink-950/80 px-2 py-1.5 font-mono text-xs text-haze-200" />
                    <a href={share.url} target="_blank" rel="noopener" className="text-gold-300 underline underline-offset-4">Open it to check</a>
                  </div>
                )}
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-haze-400">Read from the code by pattern, not by running it. It shows what the code does today, not what it was meant to do; anything Thunder can&apos;t read is left for a person, not guessed.</p>
          </div>
        )}
      </div>
    </div>
  );
}
