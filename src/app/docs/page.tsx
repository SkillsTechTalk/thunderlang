import Link from "next/link";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { getDocCategories } from "@/lib/docs";
export const metadata = pageMeta({
  title: "Thunder documentation",
  description:
    "Tutorials, program reference, reading tools, and advanced mission contracts. Find the right guide for what you want to do.",
  path: "/docs",
});
export default function DocsPage() {
  const categories = getDocCategories();
  return (
    <>
      <PageHero
        eyebrow="Documentation"
        title="Find the guide for your next step."
        intro="Start with a program you can run. Look up the language when you need it. Explore mission contracts and compiler integrations when you’re ready."
      />
      <Section>
        <div className="mb-12 grid gap-4 md:grid-cols-3">
          {[
            {
              href: "/learn/start",
              title: "New to coding?",
              text: "Six free lessons, with editable examples and explanations.",
            },
            {
              href: "/docs/core",
              title: "Writing a program?",
              text: "The language reference: values, decisions, functions, tests, and supported targets.",
            },
            {
              href: "/docs/reading-code",
              title: "Reading existing code?",
              text: "Understand the reader’s views, accuracy limits, and source evidence.",
            },
          ].map((p) => (
            <Link
              key={p.href}
              href={p.href}
              className="rounded-2xl border border-gold-300/30 p-6 hover:border-gold-300/60"
            >
              <h2 className="font-semibold text-white">{p.title} →</h2>
              <p className="mt-2 text-sm leading-relaxed text-haze-200">
                {p.text}
              </p>
            </Link>
          ))}
        </div>
        <div className="space-y-12">
          {categories.map((cat) => (
            <section key={cat.title}>
              <h2 className="text-xl font-semibold text-white">{cat.title}</h2>
              <p className="mt-2 text-sm text-haze-300">{cat.blurb}</p>
              <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {cat.docs.map((doc) => (
                  <li key={doc.slug}>
                    <Link
                      href={`/docs/${doc.slug}`}
                      className="block h-full rounded-xl border border-white/10 p-5 transition hover:border-white/30"
                    >
                      <h3 className="font-medium text-white">{doc.label}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-haze-200">
                        {doc.blurb}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Section>
    </>
  );
}
