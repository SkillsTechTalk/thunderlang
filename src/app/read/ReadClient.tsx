"use client";

import { TerminalBlock } from "@/components/TerminalBlock";
import { useEffect, useMemo, useRef, useState } from "react";
import { HighlightedCode } from "@/lib/highlight";
import { countReading } from "@/lib/count";
import { takeHandoff } from "@/lib/read-handoff";
import Link from "next/link";
import { readCode, searchReading, type ReadItem, type Reading } from "../../../compiler/src/read.mjs";
import { textKind } from "../../../compiler/src/guess-language.mjs";
import { codeProblems } from "../../../compiler/src/code-problems.mjs";
import { READ_SAMPLES } from "./samples.mjs";
import type { CodeLang } from "@/lib/code-tokens";
import { KNOW, ReadCard, SourceView, field, linesOf, isDrawable, hasSteps, needsPerson, type ReadFacet } from "./parts";
import { FolderReader } from "./FolderReader";
import { ChangeReader } from "./ChangeReader";
import { ShareLink } from "@/components/thunder/ShareLink";
import { makePastedLink, shareRef } from "@/lib/share-messages";
import { pastedFileName } from "@/lib/share-link.mjs";

const LANGS: { key: string; label: string }[] = [
  { key: "auto", label: "Detect automatically" },
  { key: "typescript", label: "TypeScript" },
  { key: "javascript", label: "JavaScript" },
  { key: "python", label: "Python" },
  { key: "go", label: "Go" },
  { key: "rust", label: "Rust" },
  { key: "csharp", label: "C#" },
  { key: "java", label: "Java" },
  { key: "kotlin", label: "Kotlin" },
  { key: "php", label: "PHP" },
  { key: "ruby", label: "Ruby" },
  { key: "sql", label: "SQL" },
  { key: "c", label: "C" },
  { key: "cpp", label: "C++" },
  { key: "swift", label: "Swift" },
  { key: "r", label: "R" },
  { key: "shell", label: "Shell (Bash)" },
  { key: "powershell", label: "PowerShell" },
  { key: "dockerfile", label: "Dockerfile" },
  { key: "github-actions", label: "GitHub Actions workflow" },
  { key: "terraform", label: "Terraform" },
  { key: "bicep", label: "Bicep" },
  { key: "kubernetes", label: "Kubernetes YAML" },
  { key: "docker-compose", label: "Docker Compose" },
];
const KNOW_KEY = "thunderlang-read-language";
const NOT_CODE: Record<string, string> = {
  prose: "This reads like sentences, not code. Thunder reads code: paste a function, a file, or a script.",
  json: "This is JSON: data that stores values but decides nothing. Paste the code that reads it to see what it does with them.",
  html: "This is an HTML page: it lays out content but decides nothing. Paste its JavaScript, or the code that serves it.",
  yaml: "This is YAML settings. For a CI workflow, Kubernetes, or Docker Compose file, choose that language above; for other settings, paste the code that reads them.",
  binary: "This looks like the contents of a binary file (an image, archive, or compiled program), not text code.",
};
const labelOf = (key: string) => LANGS.find((l) => l.key === key)?.label ?? key;

export function ReadClient() {
  const [mode, setMode] = useState<"file" | "folder" | "change">("file");
  // /read?mode=change opens "A change" (the home page links there).
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("mode");
    if (m === "change" || m === "folder") setMode(m);
  }, []);
  const [know, setKnow] = useState<CodeLang>("python");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KNOW_KEY) as CodeLang | null;
      if (saved && KNOW.some((k) => k.key === saved)) setKnow(saved);
    } catch {}
  }, []);
  function chooseKnow(next: CodeLang) {
    setKnow(next);
    try { localStorage.setItem(KNOW_KEY, next); } catch {}
  }
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div role="group" aria-label="What to read" className="inline-flex rounded-xl border border-white/15 p-1">
          {([["file", "One file"], ["folder", "A whole folder"], ["change", "A change"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={mode === k}
              onClick={() => setMode(k)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 ${mode === k ? "bg-white/10 text-white" : "text-haze-300 hover:text-haze-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {mode !== "change" && (
          <label className="flex flex-col gap-1 text-sm text-haze-300">
            A language you know
            <select className={field} value={know} onChange={(e) => chooseKnow(e.target.value as CodeLang)}>
              {KNOW.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {mode === "file" ? <FileReader know={know} /> : mode === "folder" ? <FolderReader know={know} /> : <ChangeReader />}
    </div>
  );
}

function FileReader({ know }: { know: CodeLang }) {
  const [sample, setSample] = useState(READ_SAMPLES[0].key);
  const [source, setSource] = useState(READ_SAMPLES[0].source);
  const [file, setFile] = useState(READ_SAMPLES[0].file);
  const [language, setLanguage] = useState("auto");
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<ReadFacet[]>([]);
  const [partialOnly, setPartialOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Thunder write: the last applied change, so it can be undone and shown in the code.
  const [written, setWritten] = useState<{ prev: string; lines: number[]; summary: string } | null>(null);

  const { reading, error } = useMemo((): { reading: Reading | null; error: string } => {
    if (!source.trim()) return { reading: null, error: "" };
    try {
      return { reading: readCode(source, { language: language === "auto" ? undefined : language, file: language === "auto" ? file : "" }), error: "" };
    } catch (e) {
      return { reading: null, error: e instanceof Error ? e.message : "This code could not be read." };
    }
  }, [source, language, file]);
  // Text that is not code (prose, JSON, a binary file) is named, never "read" as code with 0 rules; code gets the
  // lines worth checking (unclosed brackets, `if (x = 1)`, …).
  const notCode = useMemo(() => { const k = source.trim() && language === "auto" && !file ? textKind(source) : "code"; return k === "code" || k === "empty" ? null : k; }, [source, language, file]);
  const problems = useMemo(() => (reading && !notCode ? codeProblems(source, reading.language) : []), [reading, notCode, source]);
  const editLayer = useRef<HTMLPreElement>(null);

  // (The example shown first is not something a person chose to read.)
  const [chose, setChose] = useState(false);
  // Code a person read on the home page opens here, in the same reading (the home page already counted it).
  useEffect(() => {
    const given = takeHandoff();
    if (!given) return;
    setSource(given.code); setSample("own-from-home"); setFile(""); setLanguage(LANGS.some((l) => l.key === given.language) ? given.language : "auto");
  }, []);
  useEffect(() => {
    if (!reading || sample === "own-from-home" || !(sample === "" || chose)) return;
    const t = setTimeout(() => countReading(sample === "" ? "own" : "example", reading.language), 1500);
    return () => clearTimeout(t);
  }, [reading, sample, chose]);

  const items = useMemo(
    () => (reading ? searchReading(reading, { query, kinds, status: partialOnly ? ["partial", "signature-only"] : [] }) : []),
    [reading, query, kinds, partialOnly],
  );
  const selectedItem = reading?.items.find((i) => i.id === selected && (i.kind === "decision" || i.kind === "function")) ?? null;
  const highlighted = useMemo(() => {
    if (written) return new Set(written.lines);
    const it = reading?.items.find((i) => i.id === selected);
    return new Set(it ? linesOf(it) : []);
  }, [reading, selected, written]);
  const writeTarget = reading ? {
    source,
    language: reading.language,
    file,
    apply: (next: string, info: { lines: number[]; summary: string }) => { setWritten({ prev: source, ...info }); setSource(next); setEditing(false); },
    undo: written ? () => { setSource(written.prev); setWritten(null); } : null,
    download: () => {
      const url = URL.createObjectURL(new Blob([source], { type: "text/plain" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file || `changed-code.${reading.language === "python" ? "py" : "txt"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  } : undefined;

  function pickSample(key: string) {
    const s = READ_SAMPLES.find((x) => x.key === key)!;
    setSample(key);
    setChose(true);
    setSource(s.source);
    setFile(s.file);
    setLanguage("auto");
    setQuery("");
    setKinds([]);
    setPartialOnly(false);
    setSelected(null);
    setWritten(null);
  }
  function showInCode(item: ReadItem) {
    setEditing(false);
    setWritten(null);
    setSelected(item.id);
  }
  // One simple choice instead of many chips: everything, the rules Thunder drew, or what a person must read.
  const [view, setView] = useState<"all" | "rules" | "steps" | "person">("all");
  const main = items.filter((it) => it.kind === "decision" || it.kind === "function");
  const extras = items.filter((it) => it.kind === "error" || it.kind === "test");
  const rulesDrawn = main.filter(isDrawable);
  const asSteps = main.filter(hasSteps);
  const forPerson = main.filter(needsPerson);
  const shown = view === "rules" ? rulesDrawn : view === "steps" ? asSteps : view === "person" ? forPerson : main;
  void kinds; void setKinds; void partialOnly; void setPartialOnly;

  return (
    <div className="space-y-8">
      {/* 1. The code. */}
      <section aria-labelledby="read-input" className="space-y-4">
        <h2 id="read-input" className="text-xl font-semibold text-white">1. Paste code, or start from a sample</h2>
        <div role="group" aria-label="Samples" className="flex flex-wrap gap-2">
          {READ_SAMPLES.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={sample === s.key}
              onClick={() => pickSample(s.key)}
              className={`rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 ${
                sample === s.key ? "border-gold-300/60 bg-gold-400/10 text-white" : "border-white/15 text-haze-300 hover:text-haze-100"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1 text-sm text-haze-300">
              Code language
              <select className={field} value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
              </select>
            </label>
          </div>
          {reading && (
            <p className="text-sm text-haze-400">
              Thundered <span className="font-medium text-haze-100">{labelOf(reading.language)}</span>
              {reading.detected ? " (detected)" : ""}
            </p>
          )}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        {/* Source, with the lines behind the selected reading highlighted. */}
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-xl border border-white/15 bg-ink-900/80">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
              {editing ? (
                <label htmlFor="read-source" className="text-sm font-medium text-haze-100">Edit the code</label>
              ) : (
                <span className="text-sm font-medium text-haze-100">The code</span>
              )}
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="rounded-md border border-white/15 px-2.5 py-1 text-xs font-medium text-haze-200 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300"
              >
                {editing ? "Done editing" : "Edit or paste code"}
              </button>
            </div>
            {editing ? (
              // Editor colors behind a transparent textarea (typing, selection and undo stay native), scrolled in step.
              <div className="relative">
                <pre ref={editLayer} aria-hidden="true" className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-4 font-mono text-[13px] leading-6 text-haze-200">
                  <HighlightedCode source={source + "\n"} lang={reading?.language ?? ""} />
                </pre>
                <textarea autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other"
                  id="read-source"
                  value={source}
                  onChange={(e) => { setSource(e.target.value); setSample(""); setFile(""); setSelected(null); setWritten(null); }}
                  onScroll={(e) => { if (editLayer.current) { editLayer.current.scrollTop = e.currentTarget.scrollTop; editLayer.current.scrollLeft = e.currentTarget.scrollLeft; } }}
                  spellCheck={false}
                  wrap="off"
                  rows={22}
                  autoFocus
                  aria-describedby="read-summary"
                  className="relative block max-h-[560px] w-full resize-y bg-transparent p-4 font-mono text-[13px] leading-6 text-transparent caret-haze-100 selection:bg-gold-400/35 selection:text-transparent focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-gold-300"
                  style={{ colorScheme: "dark" }}
                />
              </div>
            ) : (
              <SourceView source={source} highlighted={highlighted} label="Code with line numbers" language={reading?.language} />
            )}
            {written && !editing ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-emerald-300/20 bg-emerald-300/[0.05] px-4 py-2 text-xs text-emerald-100">
                <span>Changed by Thunder write: {written.summary}</span>
                <button type="button" onClick={() => { setSource(written.prev); setWritten(null); }} className="ml-auto rounded-md border border-white/20 px-2 py-0.5 font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300">Undo</button>
              </div>
            ) : highlighted.size > 0 && !editing && (
              <p className="border-t border-white/10 px-4 py-2 text-xs text-haze-400">Highlighted: the lines behind your selection.</p>
            )}
          </div>
        </div>

        {/* 2. The reading. */}
        <section aria-labelledby="read-output" className="min-w-0 space-y-4">
          <h2 id="read-output" className="text-xl font-semibold text-white">2. Read it in Thunder</h2>
          {error && <p role="alert" className="rounded-lg border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
          {!error && !reading && <p className="text-haze-300">Paste some code to read it.</p>}
          {reading && notCode && (
            <p id="read-summary" role="status" aria-live="polite" className="rounded-lg border border-white/15 bg-white/5 p-3 text-sm text-haze-100">{NOT_CODE[notCode]}</p>
          )}
          {reading && !notCode && problems.length > 0 && (
            <div className="rounded-xl border border-red-400/30 bg-red-400/5 p-3">
              <p className="text-sm font-semibold text-red-100">{problems.length === 1 ? "One line to check" : `${problems.length} lines to check`}</p>
              <ul className="mt-2 space-y-1.5 text-sm text-haze-100">
                {problems.map((p, i) => <li key={i} className="flex gap-2"><span className={`shrink-0 font-mono text-xs leading-5 ${p.severity === "error" ? "text-red-300" : "text-amber-300"}`}>line {p.line}</span><span>{p.message}</span></li>)}
              </ul>
              <p className="mt-2 text-xs text-haze-400">Thunder still reads what it can below.</p>
            </div>
          )}
          {reading && !notCode && (
            <>
              <p id="read-summary" role="status" aria-live="polite" className="text-haze-100">
                Thunder drew <strong className="text-white">{rulesDrawn.length} rule{rulesDrawn.length === 1 ? "" : "s"}</strong>
                {asSteps.length > 0 && <> and read <strong className="text-white">{asSteps.length} function{asSteps.length === 1 ? "" : "s"}</strong> as steps</>}.{" "}
                {forPerson.length > 0 ? <><strong className="text-white">{forPerson.length}</strong> {forPerson.length === 1 ? "function needs" : "functions need"} a person to read.</> : "Nothing else needs a person."}
              </p>
              <div className="rounded-xl border border-white/10 p-3">
                <ShareLink resetKey={`${selected}|${source.length}|${sample}`}
                  label={selectedItem ? `Copy link to ${selectedItem.name}` : "Copy link to this reading"}
                  make={async () => {
                    // The link needs a name Thunder can tell the language from, and the exact function (two can share a name).
                    const name = language === "auto" && file ? file : pastedFileName(reading.language);
                    const fn = selectedItem ? await shareRef(source, name, selectedItem.name, selectedItem.line) : null;
                    return makePastedLink({ code: source, file: name, fn, level: selectedItem ? "flow" : "big-picture" });
                  }} />
                <p className="mt-1 text-xs text-haze-400">{selectedItem ? "The link opens this function in Thunder's reading levels." : "Select a card’s title to link to that one function."} Reading a public GitHub file? <Link href="/r" className="text-gold-300 hover:text-gold-200">Open it by its GitHub address</Link> for a shorter link.</p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div role="radiogroup" aria-label="Show" className="flex flex-wrap rounded-lg sm:inline-flex border border-white/12 p-0.5">
                  {([["all", "Everything", main.length], ["rules", "Rules", rulesDrawn.length], ["steps", "Steps", asSteps.length], ["person", "Needs a person", forPerson.length]] as const).map(([k, label, n]) => (
                    <button key={k} type="button" role="radio" aria-checked={view === k} onClick={() => setView(k)}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-300 ${view === k ? "bg-white/12 font-medium text-white" : "text-haze-300 hover:text-white"}`}>{label} <span className="text-haze-400">{n}</span></button>
                  ))}
                </div>
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search names, inputs, conditions, and answers"
                  placeholder="Search, e.g. amount" className={`${field} sm:ml-auto sm:w-56`} />
              </div>
              {shown.length === 0 && <p className="text-sm text-haze-300">Nothing here. {query ? "Try fewer words." : "Choose Everything."}</p>}
              <ul className="space-y-4">
                {shown.map((it) => (
                  <ReadCard key={it.id} item={it} know={know} selected={selected === it.id} onShow={() => showInCode(it)} write={writeTarget} lang={reading.language} />
                ))}
              </ul>
              {extras.length > 0 && (
                <div className="rounded-xl border border-white/10 p-4">
                  <p className="text-sm font-medium text-haze-200">Also found</p>
                  <ul className="mt-2 space-y-1 text-sm text-haze-300">
                    {extras.map((e) => (
                      <li key={e.id}><button type="button" onClick={() => showInCode(e)} className="text-left hover:text-white"><span className="text-haze-400">{e.kind === "error" ? "Error" : "Test"} · line {e.line}:</span> {e.says}</button></li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-xs leading-relaxed text-haze-400">
                Read from the code by pattern, not by running it, and with no AI. It shows what the code does today, not what it
                was meant to do. Anything Thunder can&apos;t read is marked for a person instead of guessed.
              </p>
            </>
          )}
        </section>
      </div>

      <section aria-labelledby="read-more" className="border-t border-white/10 pt-8">
        <h2 id="read-more" className="text-xl font-semibold text-white">In your terminal and your coding agent</h2>
        <p className="mt-2 max-w-2xl text-haze-300">The same reader runs on a file or a whole repository, with the same filters:</p>
        <TerminalBlock className="mt-4 max-w-2xl overflow-x-auto rounded-lg bg-black/40 p-3 font-mono text-xs leading-6 text-haze-200" text={"thunder read . --kind route --answer 401\nthunder read services --answer Decline --in python\nthunder read LoanPolicy.java --json"} />
        <p className="mt-3 text-sm text-haze-400">
          In Claude Code or Codex, <code className="font-mono text-haze-200">intent_read_repo</code> reads your repository and{" "}
          <code className="font-mono text-haze-200">intent_read</code> reads one file; ChatGPT can use <code className="font-mono text-haze-200">intent_read</code>.{" "}
          <Link href="/docs/reading-code" className="tap font-medium text-gold-300 hover:text-gold-200">How reading works →</Link>{" "}
          <Link href="/docs/mcp" className="tap font-medium text-gold-300 hover:text-gold-200">Connect your agent →</Link>
        </p>
      </section>
    </div>
  );
}
