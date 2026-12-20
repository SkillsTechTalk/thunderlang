import Link from "next/link";
import { Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { BreakARule } from "./BreakARule";

export const metadata = pageMeta({
  title: "Break a rule, and see what catches it",
  description: "Five minutes in your browser: read a small rule, change one word, and see the exact input that goes wrong. Then keep it as a test. No account or installation.",
  path: "/learn/prove",
});

export default function ProvePage() {
  return (
    <Section className="!py-8 sm:!py-10">
      <h1 className="text-3xl font-semibold text-white sm:text-4xl">Break a rule. See what catches it.</h1>
      <p className="mb-8 mt-3 max-w-2xl text-haze-200">Change one word in a small rule, and Thunder shows you the exact input that goes wrong. About five minutes.</p>
      <BreakARule />
      <p className="mt-12 text-sm text-haze-300">
        Next: <Link href="/docs/claims" className="text-gold-200 underline underline-offset-4">write promises for a rule of your own</Link>, or <Link href="/docs/what-thunder-checks" className="text-gold-200 underline underline-offset-4">see what Thunder checks, and what it can’t</Link>.
      </p>
    </Section>
  );
}
