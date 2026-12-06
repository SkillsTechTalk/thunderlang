"use client";

// Try it: paste code in any language and see what it does, in plain words. The model a visitor should hold:
// "Thunder tells me which language this is, what is wrong with it, what it decides, and what it does step by step,
// each tied to its line; nothing leaves my browser."
//
// Everything is read in a worker (snippet.worker.ts) with a time limit, so no paste can freeze the page. Code is shown
// in editor colors as it is typed (the language is guessed as you type, and can be changed).
import { useEffect, useRef, useState } from "react";
import { HighlightedCode } from "@/lib/highlight";
import { HighlightedSentence } from "@/lib/reading";
import { StepsView, type Step } from "@/app/try/StepsView";
import { HANDOFF_KEY } from "@/lib/read-handoff";
import { countReading } from "@/lib/count";

const LANGS: [string, string][] = [
  ["python", "Python"], ["javascript", "JavaScript"], ["typescript", "TypeScript"], ["java", "Java"], ["csharp", "C#"], ["go", "Go"],
  ["rust", "Rust"], ["ruby", "Ruby"], ["php", "PHP"], ["kotlin", "Kotlin"], ["swift", "Swift"], ["c", "C"], ["cpp", "C++"], ["sql", "SQL"], ["shell", "Shell"],
];
const NAME = Object.fromEntries(LANGS) as Record<string, string>;
const TIME_LIMIT = 4000;

const EXAMPLES: { label: string; language: string; source: string }[] = [
  { label: "Python script", language: "python", source: 'name = input("Enter your name: ")\nage = int(input("Enter your age: "))\n\nprint(f"Hello, {name}!")\n\nif age >= 18:\n    print("You are an adult.")\nelse:\n    print("You are a minor.")\n' },
  { label: "TypeScript refund rule", language: "typescript", source: 'export function refund(amount: number, withinWindow: boolean): string {\n  if (amount <= 0) return "Reject";\n  if (amount <= 100 && withinWindow) return "Approve";\n  return "Review";\n}\n' },
  { label: "Java switch", language: "java", source: 'String shipping(double weight, boolean express) {\n    if (express) {\n        return "Courier";\n    }\n    switch ((int) weight / 10) {\n        case 0: return "Letter";\n        case 1: return "Parcel";\n        default: return "Freight";\n    }\n}\n' },
  { label: "SQL query", language: "sql", source: "SELECT name, email\nFROM customers\nWHERE country = 'CA' AND orders > 3\nORDER BY orders DESC\nLIMIT 10;\n" },
];

type Problem = { line: number; message: string; severity: "error" | "warning" };
type Rule = { says: string; result: string; line?: number };
type Decision = { id: string; name: string; label?: string; line: number; rules?: Rule[]; otherwise?: { result: string }; says?: string };
type RawStep = { kind: string; says: string; code?: string; line?: number; children?: RawStep[]; otherwise?: RawStep[]; elseIf?: boolean; explained?: boolean };
type Fn = { id: string; name: string; label?: string; line: number; steps?: RawStep[]; stepsMore?: number; top?: boolean };
type Declared = { name: string; line: number; kind: "record" | "choices"; fields?: { name: string; type: string }[]; choices?: string[] };
type Result = {
  kind: string; code: string; language: string | null; sure: boolean; how: string | null; alternatives: string[]; fromMarkdown: number; tooLong: boolean;
  problems: Problem[]; decisions: Decision[]; functions: Fn[]; declares: Declared[]; statements: { line: number; says: string }[]; failed?: string; crashed?: string;
};

// The reader's steps as the Steps card shows them: an `otherwise` becomes its own "Otherwise" step (or "Otherwise, if").
function toSteps(steps: RawStep[] = []): Step[] {
  const out: Step[] = [];
  for (const s of steps) {
    out.push({ kind: s.explained === false ? "other" : s.kind, says: s.says, code: s.code, line: s.line, children: s.children ? toSteps(s.children) : undefined });
    if (s.otherwise?.length) {
      const only = s.otherwise.length === 1 && s.otherwise[0].kind === "branch" && s.otherwise[0].elseIf ? s.otherwise[0] : null;
      if (only) out.push(...toSteps([{ ...only, says: only.says.replace(/^If /, "Otherwise, if ") }]));
      else out.push({ kind: "branch", says: "Otherwise", children: toSteps(s.otherwise) });
    }
  }
  return out;
}

// One worker for the page; a job past the time limit stops it, and the next job starts a new one.
let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;
const waiting = new Map<number, (r: unknown) => void>();
function getWorker() {
  if (worker && ready) return { worker, ready };
  worker = new Worker(new URL("./snippet.worker.ts", import.meta.url));
  let mark: () => void = () => {};
  ready = new Promise<void>((r) => { mark = r; });
  worker.onmessage = (e) => {
    if (e.data?.ready) { mark(); return; }
    const done = waiting.get(e.data.id);
    if (done) { waiting.delete(e.data.id); done(e.data.result); }
  };
  return { worker, ready };
}
function ask<T>(job: Record<string, unknown>, ms = TIME_LIMIT): Promise<T | "timeout"> {
  const id = ++seq;
  const w = getWorker();
  return new Promise((resolve) => {
    w.ready.then(() => {
      const timer = setTimeout(() => {
        if (!waiting.has(id)) return;
        waiting.delete(id);
        worker?.terminate(); worker = null; ready = null;
        for (const [, done] of waiting) done("timeout");
        waiting.clear();
        resolve("timeout");
      }, ms);
      waiting.set(id, (r) => { clearTimeout(timer); resolve(r as T); });
      w.worker.postMessage({ ...job, id });
    });
  });
}

const NOT_CODE: Record<string, string> = {
  empty: "Paste some code first, or try one of the examples.",
  prose: "This reads like sentences, not code. Thunder reads code: paste a function, a script, or a query.",
  json: "This is JSON: data that stores values but decides nothing. Paste the code that reads it to see what it does with them.",
  html: "This is an HTML page: it lays out content but decides nothing. Paste its JavaScript, or the code that serves it, to see what it does.",
  yaml: "This is YAML settings: values, not steps. Paste the code that reads them, or open the full reader for CI and Kubernetes files.",
  binary: "This looks like the contents of a binary file (an image, archive, or compiled program), not text code.",
};

export function PasteReader({ id = "try-code" }: { id?: string }) {
  const [source, setSource] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [guess, setGuess] = useState<{ language: string | null; sure: boolean } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState<"idle" | "reading" | "timeout">("idle");
  const layer = useRef<HTMLPreElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  // Guess the language as the code is typed (a moment after typing stops), for the colors and the label.
  useEffect(() => {
    if (!source.trim()) { setGuess(null); return; }
    let live = true;
    const t = setTimeout(() => {
      ask<{ language: string | null; sure: boolean }>({ op: "guess", source: source.slice(0, 20000) }, 1500).then((g) => { if (live && g !== "timeout") setGuess(g); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [source]);

  const language = chosen ?? result?.language ?? guess?.language ?? null;

  async function read(code = source, lang = chosen) {
    if (!code.trim()) { setResult({ kind: "empty" } as Result); box.current?.focus(); return; }
    setStatus("reading");
    const r = await ask<Result>({ op: "read", source: code, language: lang });
    if (r === "timeout") { setStatus("timeout"); setResult(null); return; }
    setStatus("idle");
    setResult(r);
    if (r.kind === "code" && r.language) countReading("own", r.language);
  }

  function tryExample(ex: (typeof EXAMPLES)[number]) {
    setSource(ex.source); setChosen(null); read(ex.source, null);
  }

  function openFull() {
    try { sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ code: result?.code ?? source, language: language ?? "auto" })); } catch { /* /read opens with its own example */ }
    window.location.href = "/read";
  }

  const rows = Math.max(7, Math.min(18, source.split("\n").length + 1));
  const text = "p-3 font-mono text-[13px] leading-6";
  const found = result && result.kind === "code" ? result.decisions.length + result.functions.length + result.declares.length + result.statements.length : 0;

  return (
    <div className="rounded-[1.3rem] bg-ink-900/95 p-5 sm:p-7">
      <div role="group" aria-label="Paste code to read">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor={id} className="text-base font-semibold text-white">Paste code in any language</label>
          <span className="flex items-center gap-2 text-xs text-haze-300">
            <span aria-live="polite">
              {chosen ? <>Reading as <strong className="text-white">{NAME[chosen]}</strong></>
                : language && source.trim() ? <>{guess?.sure === false && !result?.sure ? "Looks like" : "Detected:"} <strong className="text-white">{NAME[language] ?? language}</strong>{guess?.sure === false && !result?.sure ? " (a guess)" : ""}</>
                : "The language is detected as you paste"}
            </span>
            <label className="sr-only" htmlFor={`${id}-lang`}>Language</label>
            <select id={`${id}-lang`} value={chosen ?? ""} onChange={(e) => { const v = e.target.value || null; setChosen(v); if (result) read(source, v); }}
              className="rounded-md border border-white/15 bg-ink-950 px-1.5 py-1 text-xs text-haze-100 focus:outline focus:outline-2 focus:outline-gold-300">
              <option value="">Detect</option>
              {LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </span>
        </div>
        <div className="relative mt-3 overflow-hidden rounded-xl border border-white/15 bg-ink-950/80">
          <pre ref={layer} aria-hidden="true" className={`pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre text-haze-200 ${text}`}>
            {source ? <HighlightedCode source={source + "\n"} lang={language ?? ""} /> : null}
          </pre>
          <textarea
            id={id} ref={box} name="thunder-code" value={source} rows={rows} wrap="off" spellCheck={false}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other"
            placeholder={"total = 0\nfor price in prices:\n    total += price"}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); read(); } }}
            onChange={(e) => { setSource(e.target.value); setResult(null); setStatus("idle"); }}
            onScroll={(e) => { if (layer.current) { layer.current.scrollTop = e.currentTarget.scrollTop; layer.current.scrollLeft = e.currentTarget.scrollLeft; } }}
            aria-describedby={`${id}-note`}
            style={{ colorScheme: "dark" }}
            className={`relative block w-full resize-y bg-transparent text-transparent caret-haze-100 placeholder:text-haze-500 selection:bg-gold-400/35 selection:text-transparent focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-gold-300 ${text}`}
          />
        </div>
        <p id={`${id}-note`} className="mt-2 text-xs text-haze-400">Read in your browser, with no AI. Your code is not sent anywhere.</p>
        <button type="button" onClick={() => read()} disabled={status === "reading"} className="btn-primary mt-4 w-full active:scale-[0.99]">
          {status === "reading" ? "Reading…" : "Read what it does"}
        </button>
      </div>

      <div className="mt-4">
        <p className="text-xs text-haze-300">Or try one:</p>
        <div role="group" aria-label="Examples" className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex.label} type="button" onClick={() => tryExample(ex)}
              className="rounded-full border border-white/15 px-3 py-1.5 text-sm text-haze-200 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 active:bg-white/10">
              {ex.label}
            </button>
          ))}
        </div>
      </div>

      <div aria-live="polite" className="mt-5">
        {status === "timeout" && (
          <p role="alert" className="rounded-lg border border-amber-300/40 bg-amber-300/10 p-3 text-sm text-amber-100">
            This paste took too long to read here, so Thunder stopped rather than freeze your page. Try one function or a smaller piece, or{" "}
            <button type="button" onClick={openFull} className="underline underline-offset-4">open it in the full reader</button>.
          </p>
        )}
        {result && result.kind !== "code" && <p role="status" className="rounded-lg border border-white/15 bg-white/5 p-3 text-sm text-haze-100">{NOT_CODE[result.kind] ?? NOT_CODE.prose}</p>}
        {result && result.kind === "code" && (
          <div className="space-y-4 border-t border-white/10 pt-5">
            <p className="text-haze-100">
              Read as <strong className="text-white">{NAME[result.language ?? ""] ?? result.language}</strong>
              {result.how === "fence" ? " (the code fence said so)" : result.how === "chosen" ? " (your choice)" : !result.sure ? " (a guess)" : ""}
              {result.fromMarkdown ? `, from the code inside ${result.fromMarkdown === 1 ? "its ``` fence" : `its ${result.fromMarkdown} \`\`\` fences`}` : ""}.
              {!result.sure && result.how === "guessed" && result.alternatives.length > 0 && (
                <> Not right? Read it as{" "}
                  {result.alternatives.map((a, i) => (
                    <span key={a}>{i > 0 && (i === result.alternatives.length - 1 ? " or " : ", ")}<button type="button" onClick={() => { setChosen(a); read(source, a); }} className="text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">{NAME[a] ?? a}</button></span>
                  ))}.
                </>
              )}
            </p>
            {result.tooLong && <p className="text-sm text-amber-200">This paste is long, so only its first 30,000 characters were read here. The full reader takes whole files.</p>}

            {result.problems.length > 0 && (
              <div className="rounded-xl border border-red-400/30 bg-red-400/5 p-3">
                <p className="text-sm font-semibold text-red-100">{result.problems.length === 1 ? "One thing to check" : `${result.problems.length} things to check`}</p>
                <ul className="mt-2 space-y-1.5 text-sm text-haze-100">
                  {result.problems.map((p, i) => (
                    <li key={i} className="flex gap-2">
                      <span className={`shrink-0 font-mono text-xs leading-5 ${p.severity === "error" ? "text-red-300" : "text-amber-300"}`}>line {p.line}</span>
                      <span><CodeWords text={p.message} lang={result.language ?? ""} /></span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-haze-400">Thunder still reads what it can below.</p>
              </div>
            )}

            {result.failed && <p className="text-sm text-amber-200">Thunder could not read this code: {result.failed}</p>}

            {result.decisions.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-white">What it decides</p>
                <ul className="mt-2 space-y-3">
                  {result.decisions.slice(0, 3).map((d) => (
                    <li key={d.id} className="rounded-xl border border-white/10 bg-ink-950/50 p-3">
                      <p className="text-sm font-semibold text-white">{d.label ?? d.name} <span className="font-normal text-haze-400">· line {d.line}</span></p>
                      <ul className="mt-2 space-y-1 text-sm text-haze-200">
                        {(d.rules ?? []).map((r, i) => (
                          <li key={i}><span className="text-haze-400">{i === 0 ? "If" : "Else if"}</span> <HighlightedSentence text={r.says} /> <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span> <strong className="font-semibold text-gold-200">{r.result}</strong>{r.line ? <span className="text-xs text-haze-400"> line {r.line}</span> : null}</li>
                        ))}
                        {d.otherwise && <li><span className="text-haze-400">Otherwise</span> <span aria-hidden className="text-haze-400">→</span><span className="sr-only">, the answer is</span> <strong className="font-semibold text-gold-200">{d.otherwise.result}</strong></li>}
                        {!(d.rules ?? []).length && !d.otherwise && d.says && <li><HighlightedSentence text={d.says} /></li>}
                      </ul>
                    </li>
                  ))}
                </ul>
                {result.decisions.length > 3 && <p className="mt-2 text-sm text-haze-300">And {result.decisions.length - 3} more in the full reading.</p>}
              </div>
            )}

            {result.functions.slice(0, 2).map((f) => (
              <div key={f.id}>
                <p className="text-sm font-semibold text-white">{f.top ? "What it does, step by step" : <>What <code className="font-mono text-[#67E8F9]">{f.name}</code> does, step by step</>} <span className="font-normal text-haze-400">· line {f.line}</span></p>
                <div className="mt-2 rounded-xl border border-white/10 bg-ink-950/50 p-3">
                  <StepsView steps={toSteps(f.steps).slice(0, 14)} more={Math.max(0, (f.steps?.length ?? 0) - 14) + (f.stepsMore ?? 0)} lang={result.language ?? ""} />
                </div>
              </div>
            ))}

            {result.declares.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-white">What it declares</p>
                <ul className="mt-2 space-y-1.5 text-sm text-haze-200">
                  {result.declares.map((d) => (
                    <li key={d.name + d.line}>
                      <code className="font-mono text-[#C4B5FD]">{d.name}</code>{" "}
                      {d.kind === "choices"
                        ? <>is one of: {d.choices!.map((c, i) => <span key={i}>{i > 0 && ", "}<span className="text-gold-200">{c}</span></span>)}</>
                        : <>holds {d.fields!.map((f, i) => <span key={i}>{i > 0 && (i === d.fields!.length - 1 ? " and " : ", ")}<span className="text-[#67E8F9]">{f.name}</span> <span className="text-haze-400">({f.type})</span></span>)}</>}
                      <span className="text-xs text-haze-400"> line {d.line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.statements.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-white">What each statement does</p>
                <ul className="mt-2 space-y-1.5 text-sm text-haze-200">
                  {result.statements.map((s, i) => <li key={i}>{s.says}<span className="text-xs text-haze-400"> line {s.line}</span></li>)}
                </ul>
              </div>
            )}

            {found === 0 && !result.failed && (
              <p className="text-sm text-haze-200">
                Thunder found nothing here it can put into words yet{result.problems.length ? ": fix the lines above and read it again" : ""}. A function or script that decides or changes something reads best.
              </p>
            )}

            <button type="button" onClick={openFull} className="btn-ghost w-full">See the full reading, with the code beside it →</button>
            <p className="text-xs leading-relaxed text-haze-400">Read from the code by pattern, not by running it. It shows what the code does today, not what it was meant to do; anything Thunder can&apos;t read is shown as code, not guessed.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** A message with `code` in backticks: the code parts in editor colors. */
function CodeWords({ text, lang }: { text: string; lang: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return <>{parts.map((p, i) => (p.startsWith("`") && p.endsWith("`") && p.length > 2 ? <code key={i} className="rounded bg-white/5 px-1 font-mono text-[12.5px]"><HighlightedCode source={p.slice(1, -1)} lang={lang} /></code> : <span key={i}>{p}</span>))}</>;
}
