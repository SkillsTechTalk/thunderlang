import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageHero, Section } from "@/components/ui";
import { ConvertTool } from "@/components/ConvertTool";
import { JsonLd } from "@/components/JsonLd";
import { HighlightedCode } from "@/lib/highlight";
import { HighlightedReading } from "@/lib/reading";
import { pageMeta } from "@/lib/seo";
import { absoluteUrl } from "@/lib/site";
import { PUBLISHED_VERSION } from "@/lib/facts";
import { EXPLAINERS, LANGUAGES, explainerByLang, explain } from "@/lib/convert.mjs";

type Lang = keyof typeof LANGUAGES;

export function generateStaticParams() {
  return EXPLAINERS.map((e) => ({ lang: e.lang }));
}

export async function generateMetadata({ params: given }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const params = await given;
  const e = explainerByLang(params.lang);
  if (!e) return {};
  const name = LANGUAGES[e.lang as Lang].name;
  return pageMeta({
    title: `Explain ${name} Code in Plain English`,
    description: `Paste ${name} and see what it does, step by step, in plain English: each check, each answer, and the line it comes from. Free, in your browser, no AI.`,
    path: `/explain/${e.lang}`,
  });
}

export default async function ExplainPage({ params: given }: { params: Promise<{ lang: string }> }) {
  const params = await given;
  const e = explainerByLang(params.lang);
  if (!e) notFound();
  const name = LANGUAGES[e.lang as Lang].name;
  const reading = explain(e.example, e.lang); // written by the compiler while the site builds
  const others = EXPLAINERS.filter((o) => o.lang !== e.lang);
  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebApplication", name: `${name} code explainer`, url: absoluteUrl(`/explain/${e.lang}`), applicationCategory: "DeveloperApplication", operatingSystem: "Any (runs in the browser)", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, softwareVersion: PUBLISHED_VERSION },
          { "@type": "BreadcrumbList", itemListElement: [
            { "@type": "ListItem", position: 1, name: "Convert", item: absoluteUrl("/convert") },
            { "@type": "ListItem", position: 2, name: `Explain ${name}`, item: absoluteUrl(`/explain/${e.lang}`) },
          ] },
        ],
      }} />
      <PageHero
        eyebrow="Explainer"
        title={`Explain ${name} code in plain English`}
        intro={`Paste ${name} and read what it does: what it takes in, each check it makes, each answer it gives, and the line each one comes from. Thunder reads the code itself, with no AI, so the same code always gets the same explanation.`}
      />
      <Section>
        <ConvertTool mode="explain" from={e.lang as Lang} example={e.example} />
        <p className="mt-4 text-sm text-haze-300">
          Need more than one function? <Link href="/read" prefetch={false} className="font-medium text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">Open the full reader</Link> to read a whole file or folder, or to compare two versions of a change.
        </p>
      </Section>
      <Section className="border-t border-white/8">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold text-white">How to read it</h2>
            <ul className="mt-4 space-y-3 text-haze-200">
              <li><strong>You give it</strong>: the inputs. <strong>Ask</strong>: a check, with what happens on <strong>Yes</strong> and <strong>No</strong>. <strong>Answer</strong> or <strong>Gives back</strong>: what comes out.</li>
              <li>Every step names its line, so you can check it against the code.</li>
              <li>A line Thunder can&apos;t say in words yet is shown as code and marked <em>code, not explained</em>. It is never guessed.</li>
            </ul>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-white">More than an explanation</h2>
            <ul className="mt-4 space-y-3 text-haze-200">
              <li>Read a file or a whole repository this way in <Link href="/read" prefetch={false} className="text-gold-300 hover:text-gold-200">Thunder Code</Link>, and at five levels of detail, from the big picture to the original code, in <Link href="/zoom" className="text-gold-300 hover:text-gold-200">Semantic Zoom</Link>.</li>
              {e.lang === "python" && <li>Python can also be converted: <Link href="/convert/python-to-thunder" className="text-gold-300 hover:text-gold-200">Python to Thunder</Link>, and from there to Java, C#, TypeScript, Go, or Rust.</li>}
            </ul>
          </div>
        </div>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">The example</h2>
        <p className="mt-2 max-w-3xl text-haze-300">Written by the Thunder compiler {PUBLISHED_VERSION} while this page was built, not by hand.</p>
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="min-w-0"><p className="mb-2 text-sm font-medium text-white">{name}</p><pre className="max-h-[32rem] overflow-auto rounded-xl border border-white/10 bg-ink-900/80 p-4 font-mono text-[12.5px] leading-6"><code><HighlightedCode source={e.example.trimEnd()} lang={LANGUAGES[e.lang as Lang].file} /></code></pre></div>
          <div className="min-w-0"><p className="mb-2 text-sm font-medium text-white">In plain English</p><pre className="max-h-[32rem] overflow-auto rounded-xl border border-white/10 bg-ink-900/80 p-4 font-mono text-[12.5px] leading-6"><code><HighlightedReading text={reading.text} /></code></pre></div>
        </div>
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
        <h2 className="text-2xl font-semibold text-white">Other languages</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {others.map((o) => <li key={o.lang}><Link href={`/explain/${o.lang}`} className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-haze-200 hover:border-white/25 hover:text-white">Explain {LANGUAGES[o.lang as Lang].name}</Link></li>)}
          <li><Link href="/convert" className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-gold-300 hover:text-gold-200">Converters</Link></li>
        </ul>
      </Section>
    </>
  );
}
