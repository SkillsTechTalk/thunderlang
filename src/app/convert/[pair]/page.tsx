import Link from "next/link";
import { TerminalBlock } from "@/components/TerminalBlock";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageHero, Section } from "@/components/ui";
import { BetaNote } from "@/components/BetaNote";
import { Assumptions } from "@/components/Assumptions";
import { ConvertTool } from "@/components/ConvertTool";
import { JsonLd } from "@/components/JsonLd";
import { HighlightedCode, HighlightedSource } from "@/lib/highlight";
import { pageMeta } from "@/lib/seo";
import { absoluteUrl } from "@/lib/site";
import { NODE_MINIMUM, PUBLISHED_VERSION } from "@/lib/facts";
import { CONVERSIONS, LANGUAGES, conversionBySlug, convert } from "@/lib/convert.mjs";

type Lang = keyof typeof LANGUAGES;

export function generateStaticParams() {
  return CONVERSIONS.map((c) => ({ pair: c.slug }));
}

const names = (c: { from: string; to: string }) => ({ from: LANGUAGES[c.from as Lang].name, to: LANGUAGES[c.to as Lang].name });

export async function generateMetadata({ params: given }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const params = await given;
  const c = conversionBySlug(params.pair);
  if (!c) return {};
  const { from, to } = names(c);
  const description = c.to === "thunder"
    ? `Convert Python to Thunder, the human programming language: readable steps you can edit and run. Free, in your browser, with the open-source Thunder compiler.`
    : c.from === "python"
      ? `Convert Python to ${to} in your browser with the open-source Thunder compiler: Python becomes Thunder, then ${to} that runs. See what converts.`
      : `Compile Thunder, the human programming language, to ${to} in your browser: the same program gives the same output in every language. Free and open source.`;
  return pageMeta({ title: c.from === "thunder" ? `Thunder to ${to} Compiler` : `${from} to ${to} Converter`, description, path: `/convert/${c.slug}` });
}

export default async function ConvertPage({ params: given }: { params: Promise<{ pair: string }> }) {
  const params = await given;
  const c = conversionBySlug(params.pair);
  if (!c) notFound();
  const { from, to } = names(c);
  // The worked example, written by the compiler while the site builds (never by hand).
  const example = convert(c.example, c.from, c.to);
  const viaCore = c.from === "python" && c.to !== "thunder";
  const core = viaCore ? convert(c.example, "python", "thunder").output : "";
  const generated = c.to !== "thunder";
  const file = c.from === "python" ? "shipping.py" : "shipping.thunder";
  const others = CONVERSIONS.filter((o) => o.slug !== c.slug && (o.from === c.from || o.to === c.to));

  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebApplication", name: `${from} to ${to} ${c.from === "thunder" ? "compiler" : "converter"}`, url: absoluteUrl(`/convert/${c.slug}`), applicationCategory: "DeveloperApplication", operatingSystem: "Any (runs in the browser)", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, softwareVersion: PUBLISHED_VERSION },
          { "@type": "BreadcrumbList", itemListElement: [
            { "@type": "ListItem", position: 1, name: "Convert", item: absoluteUrl("/convert") },
            { "@type": "ListItem", position: 2, name: `${from} to ${to}`, item: absoluteUrl(`/convert/${c.slug}`) },
          ] },
        ],
      }} />
      <PageHero
        eyebrow={c.from === "thunder" ? "Compiler" : "Converter"}
        title={c.from === "thunder" ? `Thunder to ${to} compiler` : `${from} to ${to} converter`}
        intro={c.to === "thunder"
          ? "Paste Python and see it as Thunder: plain steps you can read, change, and run. Every line converts with the same meaning, converts with an assumption that is listed under the result, or is marked as not translated, with the reason. It never guesses."
          : viaCore
            ? `Paste Python and get ${to}. Thunder reads the Python into Thunder Core, then compiles that to ${to}, with the same compiler as the thunder command. The ${to} is built to give the same results as the Python, and where that depends on an assumption, the assumption is listed under the result. Lines Thunder can't convert with the same meaning are named, never guessed.`
            : `Write a program in Thunder, the human programming language, and get ${to}. The same program gives the same output in all six languages Thunder compiles to.`}
      >
        {c.from !== "thunder" && <BetaNote />}
      </PageHero>

      <Section>
        <ConvertTool mode="convert" from={c.from as Lang} to={c.to as Lang} example={c.example} />
      </Section>

      <Section className="border-t border-white/8">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold text-white">What you get</h2>
            <ul className="mt-4 space-y-3 text-haze-200">
              {c.to === "thunder" ? (
                <>
                  <li>Each Python function as Thunder Core, the version of Thunder you can edit, run, and compile to six languages.</li>
                  <li>A line Thunder Core can&apos;t say with the same meaning is marked <em>not translated</em> and becomes a line that stops with a clear error if it runs. Nothing is skipped quietly.</li>
                  <li>Assumptions are listed under the result, each with its function and line. For example, without a type hint, <code>if express:</code> is read as a yes or no value, where Python would accept other values. A decimal such as <code>1.5</code> is kept exact, where Python rounds it.</li>
                </>
              ) : (
                <>
                  <li>{to} that runs{viaCore ? ", built to give the same results as the Python" : " and gives the same results as every other language Thunder compiles to"}: exact decimals, the same errors, the same output. The same test programs check every target.</li>
                  <li><strong>Generated code, not hand-written style.</strong> Values are dynamic, and the code uses a small Thunder runtime file that <code>thunder build</code> writes next to it. It runs, and you can keep and edit it, but it won&apos;t read like {to} a person would write.{viaCore ? " Python type hints don't change the output yet." : ""}</li>
                  <li>Each line ends with a mark showing the Thunder line it came from, so you can trace any line back.</li>
                </>
              )}
            </ul>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-white">{c.from === "python" ? "What converts today" : "What compiles today"}</h2>
            {c.from === "python" ? (
              <ul className="mt-4 space-y-3 text-haze-200">
                <li>Functions with numbers, text, yes/no values, and lists; <code>if</code>/<code>elif</code>/<code>else</code>; <code>for</code> loops; arithmetic; <code>raise</code>; and classes (each method becomes a function that receives the object).</li>
                <li>Measured on 20 small Python functions: 19 convert exactly, and all 19 give the same results as the original Python on every sample input. <Link href="/docs/core-read-write" className="text-gold-300 hover:text-gold-200">See the measurements</Link>.</li>
                <li>Not yet: <code>try</code>/<code>except</code>, and special methods such as <code>__len__</code>. These are marked not translated, with the reason.</li>
              </ul>
            ) : (
              <ul className="mt-4 space-y-3 text-haze-200">
                <li>Thunder Core programs: functions, decisions, lists, records, either/or data, saved data, tests, and more. <Link href="/docs/core" className="text-gold-300 hover:text-gold-200">Thunder Core guide</Link>.</li>
                <li>Some features work on some targets only (for example, HTTP endpoints on Python, TypeScript, and the Thunder engine). When a program can&apos;t be written in {to}, the converter says so instead of writing something different.</li>
              </ul>
            )}
          </div>
        </div>
      </Section>

      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">The example, step by step</h2>
        <p className="mt-2 max-w-3xl text-haze-300">Written by the Thunder compiler {PUBLISHED_VERSION} while this page was built, not by hand.</p>
        <div className={`mt-6 grid gap-6 ${viaCore ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>
          <Panel title={from}>{c.from === "thunder" ? <HighlightedSource source={c.example.trimEnd()} /> : <HighlightedCode source={c.example.trimEnd()} lang={LANGUAGES[c.from as Lang].file} />}</Panel>
          {viaCore && <Panel title="Thunder Core (the middle step)"><HighlightedSource source={core.trimEnd()} /></Panel>}
          <Panel title={to}>{generated ? <HighlightedCode source={example.output.trimEnd()} lang={LANGUAGES[c.to as Lang].file} /> : <HighlightedSource source={example.output.trimEnd()} />}</Panel>
        </div>
        {c.from === "python" && <Assumptions items={example.assumptions} className="mt-6 max-w-3xl" />}
      </Section>

      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">On your computer</h2>
        <p className="mt-2 max-w-3xl text-haze-300">The same conversion with the thunder command (Node.js {NODE_MINIMUM} or newer). Nothing is sent anywhere, and no AI is involved.</p>
        <TerminalBlock className="mt-4 overflow-x-auto rounded-xl border border-white/10 bg-ink-900/80 p-4 font-mono text-[13px] leading-6 text-haze-100" text={[
          "npm install -g @skillstech/thunderlang",
          c.from === "python" ? `thunder read ${file} --as-core > shipping.thunder` : null,
          c.to !== "thunder" ? `thunder build shipping.thunder --core${c.to === "python" ? "" : ` --target ${c.to}`}   # writes generated/${c.to}/` : null,
        ].filter(Boolean).join("\n")} />
      </Section>

      <Section className="border-t border-white/8">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <p className="font-semibold text-white">Spot the bug: the Thunder Challenge</p>
          <p className="mt-1 text-haze-300">One free-shipping rule written in Python, TypeScript, Java and Go. One version is different. Find it, then see how Thunder proves which one.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link href="/challenge" className="btn-primary">Take the Challenge</Link>
            <Link href="/read?mode=change" prefetch={false} className="btn-secondary">Compare two versions of your code</Link>
          </div>
        </div>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">More converters</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {others.map((o) => (
            <li key={o.slug}><Link href={`/convert/${o.slug}`} className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-haze-200 hover:border-white/25 hover:text-white">{names(o).from} to {names(o).to}</Link></li>
          ))}
          {c.from === "python" && <li><Link href="/explain/python" className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-haze-200 hover:border-white/25 hover:text-white">Explain Python code in plain English</Link></li>}
          <li><Link href="/convert" className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-gold-300 hover:text-gold-200">All converters</Link></li>
        </ul>
      </Section>
    </>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-sm font-medium text-white">{title}</p>
      <pre className="max-h-[32rem] overflow-auto rounded-xl border border-white/10 bg-ink-900/80 p-4 font-mono text-[12.5px] leading-6"><code>{children}</code></pre>
    </div>
  );
}
