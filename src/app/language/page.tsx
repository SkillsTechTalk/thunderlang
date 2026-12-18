import Link from "next/link";
import { PageHero, Section, SectionHeading, CTAButtons } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { HighlightedSource } from "@/lib/highlight";
import { CodeLegend } from "@/components/CodeLegend";
import { JsonLd, LANGUAGE_LD } from "@/components/JsonLd";
import { SITE_STARTER } from "@/lib/site-starter.mjs";
import { READ_PROGRAMMING } from "@/lib/positioning";
import { prefetchOf } from "@/lib/prefetch";
export const metadata = pageMeta({
  title: "The Thunder programming language",
  description:
    "Thunder uses plain, precise words for executable programs. Learn its vocabulary, meaningful colors, visual tools, and the difference between programs, readings, and missions.",
  path: "/language",
});
export default function LanguagePage() {
  return (
    <>
      <JsonLd data={LANGUAGE_LD} />
      <PageHero
        eyebrow="The language"
        title="Plain words. Precise instructions."
        intro="Thunder, also called ThunderLang, is an open-source programming language. Write what the computer should do with a small vocabulary, then run and test it. You still learn programming; the tools help you see what each part means."
      >
        <CTAButtons
          primary={{ href: "/learn/start", label: "Write your first program" }}
          secondary={{
            href: "/docs/spec-2",
            label: "Language 2 specification",
          }}
        />
      </PageHero>
      <Section>
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold text-white">
              A name, a value, an action.
            </h2>
            <p className="mt-4 leading-relaxed text-haze-200">
              Keep names a fixed value. Say displays an answer. This program
              multiplies three boxes by four items per box and displays 12.
            </p>
            <p className="mt-3 text-sm text-haze-300">
              Thunder accepts a defined grammar, not arbitrary English. Names
              can contain spaces; indentation groups the lines that belong
              together.
            </p>
            <Link href="/playground/programs" className="btn-ghost mt-6">
              Run a small program →
            </Link>
          </div>
          <div className="min-w-0">
            <pre className="overflow-x-auto rounded-xl border border-white/12 bg-ink-900 p-5 font-mono leading-8">
              <code>
                <HighlightedSource source={SITE_STARTER.trimEnd()} />
              </code>
            </pre>
            <CodeLegend />
          </div>
        </div>
      </Section>
      <Section className="border-y border-white/8">
        <SectionHeading
          eyebrow="A recipe for a clear program"
          title="Know the question before writing the rule."
          intro="Start with its purpose. Name the inputs and answer. Work out an example, write the rule, then test it. Read someone else’s program in the same order."
        />
        <div className="mt-7 flex flex-wrap gap-2" aria-label="Design recipe">
          {["Purpose", "Inputs and answer", "Example", "Rule", "Test"].map(
            (s, i) => (
              <span
                key={s}
                className="rounded-xl border border-white/15 px-4 py-3 text-sm"
              >
                <span className="mr-2 text-gold-200">{i + 1}</span>
                {s}
              </span>
            ),
          )}
        </div>
        <p className="mt-6 text-sm text-haze-300">
          The app workshop uses this compact approach, inspired by the design
          recipe in{" "}
          <a
            href="https://htdp.org/2024-11-6/Book/part_one.html"
            className="text-gold-200 underline"
          >
            How to Design Programs
          </a>
          . Its examples show behavior; they do not prove every case.
        </p>
        <Link href="/playground" className="btn-primary mt-6">
          Use the recipe in a working app →
        </Link>
      </Section>
      <Section>
        <SectionHeading
          title="Three forms, three jobs."
          intro="They share tools, but they are not interchangeable. Each guide says which form you are using."
        />
        <dl className="mt-8 grid gap-6 md:grid-cols-3">
          {[
            {
              name: "Programs",
              text: "Instructions you write and run. Use values, decisions, functions, screens, and tests. Often called Thunder Core in the reference.",
              href: "/docs/core",
              cta: "Program reference",
            },
            {
              name: "Readings",
              text: `Words and pictures produced from existing code in ${READ_PROGRAMMING.length} languages. The original code stays authoritative. A reading may be incomplete or incorrect.`,
              href: "/read",
              cta: "Read an existing file",
            },
            {
              name: "Missions",
              text: "Contracts describing a feature’s requirements, rules, and checks. Declaring a guarantee does not mean it has been verified.",
              href: "/docs/language",
              cta: "How the forms fit together",
            },
          ].map((p) => (
            <div
              key={p.name}
              className="rounded-2xl border border-white/12 p-6"
            >
              <dt className="text-lg font-semibold text-white">{p.name}</dt>
              <dd className="mt-3 text-sm leading-relaxed text-haze-200">
                {p.text}
                <Link href={p.href} prefetch={prefetchOf(p.href)} className="tap mt-4 block text-gold-200">
                  {p.cta} →
                </Link>
              </dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section className="border-t border-white/8">
        <SectionHeading
          eyebrow="Compatibility"
          title="Language 2 is stable. Capabilities have limits."
          intro="Valid version 2 programs retain their meaning across 2.x releases. Programs can compile to Python, TypeScript, C#, Java, Go, and Rust; library access, storage, HTTP, and other features depend on the target."
        />
        <div className="mt-6">
          <CTAButtons
            primary={{ href: "/docs/core", label: "Check supported features" }}
            secondary={{ href: "/roadmap", label: "What works today" }}
          />
        </div>
      </Section>
    </>
  );
}
