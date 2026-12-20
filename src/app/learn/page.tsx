import Link from "next/link";
import { PageHero, Section, CTAButtons } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { BEGINNER_LESSONS } from "../../../compiler/src/beginner.mjs";

export const metadata = pageMeta({
  title: "Learn Thunder",
  description:
    "Start coding with six free lessons, build a working app, or learn to read existing software in Thunder. No installation or account needed.",
  path: "/learn",
});
export default function LearnPage() {
  return (
    <>
      <PageHero
        eyebrow="Learn Thunder · Free in your browser"
        title="Start small. Make something work."
        intro="Read a few lines, predict the answer, change the code, and run it. Each lesson explains what happened before you move on."
      >
        <CTAButtons
          primary={{ href: "/learn/start", label: "Start from scratch" }}
          secondary={{
            href: "/playground",
            label: "I’m ready to build an app",
          }}
        />
      </PageHero>
      <Section>
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-semibold text-white">
              Your first six lessons
            </h2>
            <p className="mt-3 max-w-lg leading-relaxed text-haze-200">
              No programming experience needed. You’ll work with messages,
              values, decisions, reusable rules, tests, and errors. Your drafts
              stay in this browser.
            </p>
            <p className="mt-5 text-sm text-haze-300">
              Then use those ideas in the supply planner: a working app you can
              change and review.
            </p>
            <Link href="/learn/start" className="btn-primary mt-6">
              Open lesson 1 →
            </Link>
          </div>
          <ol className="divide-y divide-white/10">
            {BEGINNER_LESSONS.map((lesson, i) => (
              <li key={lesson.id} className="flex gap-4 py-4 first:pt-0">
                <span className="font-mono text-gold-200">0{i + 1}</span>
                <span className="text-haze-100">{lesson.title}</span>
              </li>
            ))}
          </ol>
        </div>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">
          Choose another path
        </h2>
        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {[
            {
              href: "/learn/read",
              title: "Read existing software",
              text: "Twelve lessons using a small pizza-delivery app. Follow pictures, steps, and original code.",
            },
            {
              href: "/learn/write-rules",
              title: "Write and test a decision",
              text: "A focused refund-rule tutorial. Define the behavior and check examples against generated code.",
            },
            {
              href: "/learn/prove",
              title: "Break a rule",
              text: "Five minutes: change one word in a small rule, see the exact input that goes wrong, and keep it as a test.",
            },
            {
              href: "/docs/core",
              title: "Look up the language",
              text: "The reference for Thunder programs, including types, functions, storage, and target support.",
            },
          ].map((p) => (
            <Link
              key={p.href}
              href={p.href}
              className="rounded-2xl border border-white/12 p-6 transition hover:border-gold-300/50"
            >
              <h3 className="font-semibold text-white">{p.title} →</h3>
              <p className="mt-3 text-sm leading-relaxed text-haze-200">
                {p.text}
              </p>
            </Link>
          ))}
        </div>
      </Section>
    </>
  );
}
