import Link from "next/link";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { getExampleList } from "@/lib/docs";
import { PLAYGROUND_EXAMPLES } from "../playground/examples.mjs";
export const metadata = pageMeta({
  title: "Working Thunder examples",
  description:
    "Open a working app or run small Thunder programs: exact money, refunds, shipping, lists, and tests. Advanced mission contracts are included separately.",
  path: "/examples",
});
export default function ExamplesPage() {
  const programs = PLAYGROUND_EXAMPLES.map((p) => ({
    ...p,
    href: `/playground/programs?example=${p.id}`,
  }));
  return (
    <>
      <PageHero
        eyebrow="Examples"
        title="Start with code that works."
        intro="Open an example, change one thing, and inspect the result. The small-program playground runs locally in your browser."
      >
        <Link href="/playground" className="btn-primary">
          Open the supply planner app →
        </Link>
      </PageHero>
      <Section>
        <h2 className="text-2xl font-semibold text-white">Small programs</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((p) => (
            <li key={p.id}>
              <Link
                href={p.href}
                className="block h-full rounded-xl border border-white/12 p-5 hover:border-gold-300/50"
              >
                <h3 className="font-medium text-white">{p.label} →</h3>
                <p className="mt-2 text-sm text-haze-200">
                  Read the source, try inputs, and run its examples.
                </p>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm">
          <Link href="/learn/start" className="text-gold-200 underline">
            First time coding? Use the guided lessons.
          </Link>
        </p>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">
          Advanced: mission contracts
        </h2>
        <p className="mt-3 max-w-3xl text-haze-200">
          These files describe requirements and checks. They are a different
          form from executable programs. Files labeled “Includes tests” contain
          cases you can run with <code>thunder test</code>; a declared guarantee
          still needs evidence.
        </p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {getExampleList().map((p) => (
            <li key={p.slug}>
              <Link
                href={`/examples/${p.slug}`}
                className="block h-full rounded-xl border border-white/12 p-5 hover:border-white/30"
              >
                <h3 className="break-words font-medium text-white">
                  {p.title} →
                </h3>
                <p className="mt-2 text-xs text-haze-300">
                  {p.runnable ? "Includes tests" : "Contract example"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/playground/missions" className="btn-ghost mt-6">
          Open the mission tools →
        </Link>
      </Section>
    </>
  );
}
