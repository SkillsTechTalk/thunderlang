import Link from "next/link";
import { PageHero, Section, SectionHeading } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { CAPABILITY_ROWS } from "@/lib/positioning";
import { StatusBadge } from "@/components/StatusBadge";
import { prefetchOf } from "@/lib/prefetch";
export const metadata = pageMeta({
  title: "What works today and what comes next",
  description:
    "Working tutorials and app workshop, compiler capabilities, known limits, and the next usability checks for ThunderLang.",
  path: "/roadmap",
});
export default function RoadmapPage() {
  return (
    <>
      <PageHero
        eyebrow="Capabilities and roadmap"
        title="Try what works. Know what is still being improved."
        intro="Start with the browser tools below. Compiler capabilities use the same status data as the rest of the site. Future work is direction, not a release promise."
      />
      <Section>
        <h2 className="text-2xl font-semibold text-white">
          Available on this site
        </h2>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            {
              href: "/learn/start",
              name: "Beginner tutorial",
              text: "Six executable lessons with meaningful colors and error recovery.",
            },
            {
              href: "/playground",
              name: "Working app workshop",
              text: "Read, change, run, visualize, test, and review a local supply planner.",
            },
            {
              href: "/playground/programs",
              name: "Small programs",
              text: "Working examples with editable inputs, output, tests, and execution steps.",
            },
          ].map((p) => (
            <li key={p.href}>
              <Link
                href={p.href}
                prefetch={prefetchOf(p.href)}
                className="block h-full rounded-xl border border-white/12 p-5 hover:border-gold-300/50"
              >
                <h3 className="font-semibold text-white">{p.name} →</h3>
                <p className="mt-2 text-sm text-haze-200">{p.text}</p>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-haze-300">
          The workshop is a local example app. It does not provision hosting,
          accounts, or production infrastructure.
        </p>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">
          Compiler capabilities
        </h2>
        <ul className="mt-6 divide-y divide-white/10">
          {CAPABILITY_ROWS.map((r) => (
            <li key={r.what} className="py-5">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="font-semibold text-white">{r.what}</h3>
                <StatusBadge status={r.status} />
              </div>
              <p className="mt-2 max-w-4xl text-sm leading-relaxed text-haze-200">
                {r.detail}
              </p>
              {r.caveat && (
                <p className="mt-2 text-sm text-amber-200">
                  {r.caveat.text}{" "}
                  <Link href={r.caveat.href} className="underline">
                    {r.caveat.label}
                  </Link>
                </p>
              )}
              {r.href && (
                <Link
                  href={r.href}
                  prefetch={prefetchOf(r.href)}
                  className="tap mt-3 inline-block text-sm text-gold-200"
                >
                  {r.cta} →
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section className="border-t border-white/8">
        <SectionHeading
          eyebrow="Next to validate"
          title="Make the first successful change easier."
        />
        <ul className="mt-6 max-w-3xl list-disc space-y-3 pl-5 text-haze-200">
          <li>
            Watch people with no programming experience complete the lessons
            unaided. Improve the places where they hesitate.
          </li>
          <li>
            Test the shared lessons on physical iOS and Android devices,
            including screen readers and larger text.
          </li>
          <li>
            Expand the app examples while keeping the source, screen, test
            results, and review in agreement.
          </li>
          <li>
            Improve reading accuracy on unfamiliar code and publish the measured
            results.
          </li>
        </ul>
        <p className="mt-6 text-sm text-haze-300">
          Desktop and mobile app releases are tracked by OpenThunder and Skills
          Tech Talk separately. A working website preview does not mean those
          app updates are released.
        </p>
      </Section>
    </>
  );
}
