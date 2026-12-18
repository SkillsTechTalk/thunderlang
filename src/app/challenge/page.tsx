import Link from "next/link";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { JsonLd } from "@/components/JsonLd";
import { absoluteUrl } from "@/lib/site";
import { readCode } from "../../../compiler/src/read.mjs";
import { thunderReview } from "../../../compiler/src/review.mjs";
import { ISSUE_1 } from "./issue-1.mjs";
import { ChallengeClient, type Version } from "./ChallengeClient";

export const metadata = pageMeta({
  title: "Spot the bug: one rule in Python, TypeScript, Java and Go",
  description:
    "A free code review puzzle: the same free-shipping rule in Python, TypeScript, Java and Go, and one version has an off-by-one bug. Find it, then see how Thunder reads each version in plain English and runs them on the same edge cases to prove which one differs.",
  path: "/challenge",
});

// Everything shown after a guess is computed here, at build time, by the same reader and review as /read: each
// version's rules in plain words, and each one compared with the first by running both on the edge cases.
function solve(issue: typeof ISSUE_1): Version[] {
  const ref = issue.versions.find((v) => v.key === issue.reference)!;
  return issue.versions.map((v) => {
    const reading = readCode(v.source, { file: v.path });
    const rules = reading.items.filter((i) => i.kind === "decision").flatMap((d) => [
      ...(d.rules ?? []).map((r) => ({ when: r.says, result: r.result })),
      ...(d.otherwise ? [{ when: null, result: d.otherwise.result }] : []),
    ]);
    if (v === ref) return { ...v, rules, verdict: { same: true, says: `The version the others are compared with.` } };
    const review = thunderReview([{ path: ref.path, source: ref.source }], [{ path: v.path, source: v.source }]);
    // Only what the rule answers counts here: a Java class around the function, or another file name, is form.
    const changed = review.items.filter((i) => i.severity !== "form" && i.kind !== "thing");
    const c = changed.find((i) => i.evidence?.counterexample)?.evidence?.counterexample;
    if (c) return { ...v, rules, verdict: { same: false, says: `When ${c.facts}, it gives ${c.after}, where ${ref.label} gives ${c.before}.` } };
    if (changed.length) return { ...v, rules, verdict: { same: false, says: changed.map((i) => i.says.replace(/^[^:]+: /, "")).join(" ") } };
    const form = review.items.find((i) => i.severity === "form");
    const tried = form?.says.match(/Tested on all (\d+) edge cases/)?.[1];
    return { ...v, rules, verdict: { same: true, says: tried ? `Same answers as ${ref.label} on all ${tried} edge cases, run on both versions.` : `Same answers as ${ref.label}.` } };
  });
}

// The email offer appears only when every setting it needs is present: never a form that can't work.
const subscribeReady = ["RESEND_API_KEY", "SUBSCRIBE_SECRET", "SUBSCRIBE_FROM", "RESEND_SEGMENT_ID"].every((k) => Boolean(process.env[k]));

export default function ChallengePage() {
  const versions = solve(ISSUE_1);
  const odd = versions.filter((v) => !v.verdict.same);
  // The issue must have exactly one answer; if the engine ever disagrees, the build fails rather than the page lying.
  if (odd.length !== 1) throw new Error(`Thunder Challenge ${ISSUE_1.number}: expected one different version, found ${odd.length}.`);
  return (
    <div>
      <JsonLd data={{
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "Quiz", name: `Thunder Challenge ${ISSUE_1.number}: ${ISSUE_1.title}`, url: absoluteUrl("/challenge"),
            description: `${ISSUE_1.rule} Four versions of this rule, in ${versions.map((v) => v.label).join(", ")}: one of them is different. Find it.`,
            educationalUse: "code review practice", learningResourceType: "Quiz", isAccessibleForFree: true, inLanguage: "en",
            about: versions.map((v) => ({ "@type": "ComputerLanguage", name: v.label })),
            provider: { "@type": "Organization", name: "ThunderLang", url: absoluteUrl("/") } },
          { "@type": "BreadcrumbList", itemListElement: [
            { "@type": "ListItem", position: 1, name: "Try it", item: absoluteUrl("/read") },
            { "@type": "ListItem", position: 2, name: "Thunder Challenge", item: absoluteUrl("/challenge") },
          ] },
        ],
      }} />
      <PageHero
        eyebrow={`Thunder Challenge · Issue ${ISSUE_1.number}`}
        title="One rule, four versions. One of them is different."
        intro="Read the rule, then the code. Pick the version that doesn't do what the rule says. Then see how Thunder finds it, without guessing."
      />
      <Section>
        <ChallengeClient offer={subscribeReady} issue={ISSUE_1.number} why={ISSUE_1.why} title={ISSUE_1.title} rule={ISSUE_1.rule} versions={versions} referenceLabel={versions.find((v) => v.key === ISSUE_1.reference)!.label} />
        <div className="mt-12 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <p className="font-semibold text-white">Do the same with your own code</p>
          <p className="mt-1 text-haze-300">Paste a function before and after a change, and see what it now does differently.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link href="/read?mode=change" prefetch={false} className="btn-primary">Compare two versions</Link>
            <Link href="/read" prefetch={false} className="btn-secondary">Read one file</Link>
          </div>
        </div>
        <p className="mt-6 text-sm text-haze-300">
          Read any of these languages in plain English:{" "}
          {versions.map((v, i) => (
            <span key={v.key}>{i ? ", " : ""}<Link href={`/explain/${v.key}`} className="text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">explain {v.label} code</Link></span>
          ))}.
        </p>
      </Section>
    </div>
  );
}
