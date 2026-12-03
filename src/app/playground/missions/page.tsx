import Link from "next/link";
import { Section, SectionHeading } from "@/components/ui";
import { PlaygroundNav } from "@/components/PlaygroundNav";
import { pageMeta } from "@/lib/seo";
import { PlaygroundClient } from "../PlaygroundClient";
import { RuntimeClient } from "../RuntimeClient";
export const metadata = pageMeta({
  title: "Advanced playground: missions",
  description:
    "Evaluate Thunder mission decisions and lifecycles, then compile contracts into diagnostics, graphs, test plans, and proof artifacts.",
  path: "/playground/missions",
});
export default function MissionsPage() {
  return (
    <Section className="!py-8 sm:!py-10">
      <h1 className="text-3xl font-semibold text-white">
        Advanced: mission contracts
      </h1>
      <p className="mb-6 mt-3 max-w-3xl text-haze-200">
        Missions describe requirements, decisions, and checks. They use a
        different file form from the programs in the beginner tutorial.{" "}
        <Link href="/docs/language" className="text-gold-200 underline">
          How the forms fit together
        </Link>
        .
      </p>
      <PlaygroundNav current="missions" />
      <SectionHeading
        title="Evaluate a decision or lifecycle"
        intro="Supply inputs or events and inspect the result and trace. These tools send the source and inputs to the site’s server to evaluate them."
      />
      <RuntimeClient />
      <div className="mt-12">
        <SectionHeading
          title="Compile a mission"
          intro="Send a mission to the compiler and inspect diagnostics, generated documentation, the contract graph, and the test plan. No AI is used."
        />
        <PlaygroundClient />
      </div>
    </Section>
  );
}
