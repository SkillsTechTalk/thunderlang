import Link from "next/link";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { CONVERSIONS, EXPLAINERS, LANGUAGES } from "@/lib/convert.mjs";

type Lang = keyof typeof LANGUAGES;

export const metadata = pageMeta({
  title: "Code Converter: Python to Java, C#, Go, Rust",
  description: "Convert Python to Java, C#, TypeScript, Go, or Rust, and compile Thunder to six languages, in your browser with the open-source Thunder compiler. Only real conversions.",
  path: "/convert",
});

const card = "block rounded-xl border border-white/10 bg-white/[0.02] p-4 transition-colors hover:border-white/25";

export default function ConvertHub() {
  const fromPython = CONVERSIONS.filter((c) => c.from === "python");
  const fromThunder = CONVERSIONS.filter((c) => c.from === "thunder");
  const name = (k: string) => LANGUAGES[k as Lang].name;
  return (
    <>
      <PageHero
        eyebrow="Convert"
        title="Convert code between languages, through a language you can read"
        intro="Thunder reads Python into Thunder, a programming language in plain words, and compiles Thunder to Python, TypeScript, C#, Java, Go, and Rust. Every converter here runs the real Thunder compiler in your browser. Only conversions the compiler really does are listed, and each page says exactly what converts."
      />
      <Section>
        <h2 className="text-2xl font-semibold text-white">From Python</h2>
        <p className="mt-2 max-w-3xl text-haze-300">Python becomes Thunder Core, then your language. The result gives the same answers as the Python. A line that can&apos;t convert with the same meaning is named, with the reason.</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fromPython.map((c) => (
            <li key={c.slug}><Link href={`/convert/${c.slug}`} className={card}><span className="font-medium text-white">Python to {name(c.to)}</span><span className="mt-1 block text-sm text-haze-400">{c.to === "thunder" ? "Readable steps you can edit and run" : `Through Thunder Core, the same results`}</span></Link></li>
          ))}
        </ul>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">From Thunder</h2>
        <p className="mt-2 max-w-3xl text-haze-300">Write a program once in Thunder. It gives the same output in all six languages: the same test programs check every one.</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fromThunder.map((c) => (
            <li key={c.slug}><Link href={`/convert/${c.slug}`} className={card}><span className="font-medium text-white">Thunder to {name(c.to)}</span><span className="mt-1 block text-sm text-haze-400">Compile and see it run</span></Link></li>
          ))}
        </ul>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">Explain code in plain English</h2>
        <p className="mt-2 max-w-3xl text-haze-300">Thunder reads more languages than it converts. For these, it explains what the code does, step by step, in plain English.</p>
        <ul className="mt-6 flex flex-wrap gap-2">
          {EXPLAINERS.map((e) => (
            <li key={e.lang}><Link href={`/explain/${e.lang}`} className="inline-block rounded-lg border border-white/12 px-3 py-1.5 text-sm text-haze-200 hover:border-white/25 hover:text-white">Explain {name(e.lang)}</Link></li>
          ))}
        </ul>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">What to expect</h2>
        <ul className="mt-4 max-w-3xl list-disc space-y-2 pl-5 text-haze-200">
          <li>Converted Java, C#, TypeScript, Go, and Rust is generated code. It runs and gives the same results, and it uses a small Thunder runtime file written next to it, so it doesn&apos;t read like code a person would write.</li>
          <li>Thunder converts from Python and from Thunder today. Code in other languages is explained, not converted.</li>
          <li>Everything runs in your browser. Nothing you paste is sent anywhere. The same conversions run on your computer with the <Link href="/install" className="text-gold-300 hover:text-gold-200">thunder command</Link>.</li>
        </ul>
      </Section>
    </>
  );
}
