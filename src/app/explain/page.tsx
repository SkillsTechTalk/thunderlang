import Link from "next/link";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { EXPLAINERS, LANGUAGES } from "@/lib/convert.mjs";

type Lang = keyof typeof LANGUAGES;

export const metadata = pageMeta({
  title: "Explain Code in Plain English",
  description: "Paste Python, JavaScript, TypeScript, Java, C#, Go, or Rust and see what it does, step by step, in plain English. Free, in your browser, no AI.",
  path: "/explain",
});

export default function ExplainHub() {
  return (
    <>
      <PageHero
        eyebrow="Explain"
        title="Explain code in plain English"
        intro="Pick your language, paste code, and read what it does: what it takes in, each check, each answer, and the line each comes from. Thunder reads the code itself, with no AI, in your browser."
      />
      <Section>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EXPLAINERS.map((e) => (
            <li key={e.lang}><Link href={`/explain/${e.lang}`} className="block rounded-xl border border-white/10 bg-white/[0.02] p-4 font-medium text-white transition-colors hover:border-white/25">Explain {LANGUAGES[e.lang as Lang].name}</Link></li>
          ))}
        </ul>
        <p className="mt-8 text-haze-300">To turn code into another language instead, see the <Link href="/convert" className="text-gold-300 hover:text-gold-200">converters</Link>.</p>
      </Section>
    </>
  );
}
