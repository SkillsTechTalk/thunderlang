import Link from "next/link";
import { PageHero, Section, CTAButtons } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { HighlightedSource, HighlightedCode } from "@/lib/highlight";
import { CodeLegend } from "@/components/CodeLegend";
import { LEARN_COURSE_URL, ALGORITHMS_COURSE_URL } from "@/lib/navigation";
// The sheet ships in @skillstech/thunderlang/learn. Building it runs every example on the Thunder engine and stops the
// build if one does not print what the sheet says, so this page always matches the language it describes.
import { thunderSyntax } from "../../../compiler/src/learn.mjs";

export const metadata = pageMeta({
  title: "Thunder syntax at a glance",
  description:
    "Every everyday form of the Thunder programming language on one page: values, choices, lists, loops, functions, maps, records, tests, queues, heaps, and searching, each beside the same program in Python.",
  path: "/syntax",
});

const sheet = thunderSyntax();
const LEVELS = [
  { id: "fundamentals", title: "Fundamentals", says: "The first course: write and run small programs.", href: LEARN_COURSE_URL, cta: "Practice the fundamentals on SkillsTech" },
  { id: "in-depth", title: "In depth", says: "The forms algorithms lean on, used in real data structures.", href: ALGORITHMS_COURSE_URL, cta: "Data structures and algorithms on SkillsTech" },
] as const;

function Code({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-haze-300">{label}</p>
      <pre className="overflow-x-auto rounded-lg border border-white/12 bg-ink-900 p-3 font-mono text-sm leading-6">
        <code>{children}</code>
      </pre>
    </div>
  );
}

export default function SyntaxPage() {
  return (
    <>
      <PageHero
        eyebrow="Syntax"
        title="Thunder at a glance."
        intro={`Every everyday form of Thunder ${sheet.languageVersion}, each beside the same program in Python. Each example was run by the Thunder ${sheet.languageVersion} engine when this page was built, and prints what it says here.`}
      >
        <CTAButtons
          primary={{ href: LEARN_COURSE_URL, label: "Learn the fundamentals" }}
          secondary={{ href: ALGORITHMS_COURSE_URL, label: "Go in depth: algorithms" }}
        />
      </PageHero>

      <Section className="!pt-4">
        <nav aria-label="Syntax sections" className="grid gap-6 sm:grid-cols-2">
          {LEVELS.map((lv) => (
            <div key={lv.id} className="rounded-xl border border-white/10 p-5">
              <h2 className="text-lg font-semibold text-white">{lv.title}</h2>
              <p className="mt-1 text-sm text-haze-300">{lv.says}</p>
              <ul className="mt-3 space-y-1.5">
                {sheet.sections.filter((s) => s.level === lv.id).map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="tap text-gold-300 hover:text-gold-200">{s.title}</a>
                    <span className="text-haze-300"> · {s.forms.length} {s.forms.length === 1 ? "form" : "forms"}</span>
                  </li>
                ))}
              </ul>
              <a href={lv.href} className="tap mt-4 inline-block text-sm font-medium text-gold-300 hover:text-gold-200">{lv.cta} →</a>
            </div>
          ))}
        </nav>
        <div className="mt-6 max-w-2xl">
          <CodeLegend />
        </div>
      </Section>

      {sheet.sections.map((sec) => (
        <Section key={sec.id} id={sec.id} className="!py-10 scroll-mt-20 border-t border-white/8">
          <p className="eyebrow">{sec.level === "fundamentals" ? "Fundamentals" : "In depth"}</p>
          <h2 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">{sec.title}</h2>
          <p className="mt-2 max-w-2xl leading-relaxed text-haze-300">{sec.idea}</p>
          <div className="mt-6 grid gap-5">
            {sec.forms.map((f) => (
              <article key={f.id} id={f.id} className="scroll-mt-24 rounded-xl border border-white/10 p-4 sm:p-5">
                <h3 className="font-semibold text-haze-100">{f.title}</h3>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <Code label="Thunder"><HighlightedSource source={f.thunder} /></Code>
                  <Code label="Python"><HighlightedCode source={f.python} lang="python" /></Code>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <Code label={f.test ? "thunder test reports" : "Prints"}>{f.prints}</Code>
                  {f.pythonPrints !== undefined && <Code label="Python prints">{f.pythonPrints}</Code>}
                </div>
                {f.note && <p className="mt-3 text-sm leading-relaxed text-haze-300">{f.note}</p>}
                {(f.learn || f.dsa) && (
                  <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    {f.learn && <Link href={`/docs/${f.learn}`} className="tap font-medium text-gold-300 hover:text-gold-200">Learn this →</Link>}
                    {f.dsa && <a href={`${ALGORITHMS_COURSE_URL}/module/${f.dsa}`} className="tap font-medium text-gold-300 hover:text-gold-200">See it in the algorithms course →</a>}
                  </p>
                )}
              </article>
            ))}
          </div>
        </Section>
      ))}

      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">Where to go next</h2>
        <p className="mt-2 max-w-2xl text-haze-300">
          This page lists the forms. The <Link href="/docs/core" className="text-gold-300 hover:text-gold-200">program reference</Link> explains
          each one fully, and the <Link href="/docs/spec-2" className="text-gold-300 hover:text-gold-200">Language 2 specification</Link> gives
          the grammar. To learn by doing, start with the fundamentals course, then use these forms on real data structures in the
          algorithms course.
        </p>
        <CTAButtons
          primary={{ href: LEARN_COURSE_URL, label: "Learn the fundamentals" }}
          secondary={{ href: ALGORITHMS_COURSE_URL, label: "Go in depth: algorithms" }}
        />
      </Section>
    </>
  );
}
