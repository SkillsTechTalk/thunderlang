import fs from "node:fs";
import path from "node:path";
import { PageHero, Section, SectionHeading } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { RefundDemo } from "./RefundDemo";
import { BreakMyRule } from "./BreakMyRule";
import { PlainRuleCard } from "./PlainRuleCard";
import { RuleComparison } from "./RuleComparison";
import { OpenThunderLink } from "@/components/OpenThunderLink";

export const metadata = pageMeta({ title: "Read your software's rules in Thunder", description: "See why a refund is approved, change one condition, and find out which cases are affected. Then see the same rule as Thundered Python.", path: "/try" });

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), "examples/human", file), "utf8").replace(/^# Experimental[^\n]*\n/, "");

export default function TryPage() {
  const compact = read("RefundReview.thunder-human").trimEnd();
  const plain = read("RefundApproval.thunder-plain");
  const desk = read("RefundDesk.thunder").trimEnd() + "\n";
  return <><PageHero eyebrow="Start here · No install" title="Read your software’s rules in Thunder."
    intro="See why a refund is approved, change one condition, and find out which cases are affected. Start with a question: a customer asks for exactly $100, on time. Approve or review?" />
    <Section className="!pt-0"><div className="mx-auto max-w-3xl"><PlainRuleCard ask="What happens to this refund?" initialSource={plain} breadcrumb={["Commerce", "Refunds"]} /></div></Section>
    <Section className="!pt-0">
      <SectionHeading eyebrow="Break my rule" title="Thunder finds the case that breaks a rule." intro="No examples to write. Change the rule, or make a mistake people and AI assistants really make, and Thunder tries every case that can change the answer, then shows you the one that goes wrong." />
      <div className="mt-8"><BreakMyRule initialSource={desk} /></div>
    </Section>
    <Section className="!pt-0">
      <SectionHeading eyebrow="Thundered Python" title="Your Python, read in Thunder." intro="On the left, a refund rule in Python. On the right, the same Python Thundered: Thunder read it and drew it. Thundering also works for TypeScript, Java, C#, Go and more." />
      <div className="mt-8"><OpenThunderLink soon title="Change a rule in your own code" body="In OpenThunder, changing “at most” to “under” in the picture will write the matching change to your TypeScript or Python and check it against your examples." cta="Follow OpenThunder" /></div>
      <div className="mt-8"><RuleComparison compact={compact} plain={plain.trimEnd()} /></div>
    </Section>
    <Section className="!pt-0">
      <SectionHeading eyebrow="For engineers" title="Edit the compact notation." intro="The earlier experimental notation still works and runs the same examples." />
      <div className="mt-8"><RefundDemo initialSource={compact} /></div>
    </Section></>;
}
