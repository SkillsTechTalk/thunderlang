import Link from "next/link";
import { Tutorial } from "./Tutorial";
import { pageMeta } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import { siteConfig } from "@/lib/site";
export const metadata = pageMeta({
  title: "Learn to code from scratch",
  description:
    "Six short, free lessons. Read, change, and run real Thunder code, then build a working app. No programming experience or installation needed.",
  path: "/learn/start",
});
export default function StartPage() {
  return (
    <section className="container-x py-8 sm:py-10">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Course",
          name: "Learn to code with Thunder",
          description:
            "Six short lessons: messages, values, decisions, rules, tests, and errors.",
          url: `${siteConfig.url}/learn/start`,
          provider: { "@type": "Organization", name: "SkillsTech" },
          isAccessibleForFree: true,
          educationalLevel: "Beginner",
          inLanguage: "en",
        }}
      />
      <nav
        className="mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-gold-200"
        aria-label="Learning paths"
      >
        <Link href="/learn" className="tap">
          ← All learning paths
        </Link>
        <Link href="/playground" className="tap">
          Working app →
        </Link>
      </nav>
      <h1 className="mb-6 text-2xl font-semibold text-white sm:text-3xl">
        Learn to code with Thunder
      </h1>
      <Tutorial />
    </section>
  );
}
