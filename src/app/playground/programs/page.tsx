import { readFileSync } from "node:fs";
import path from "node:path";
import { Section } from "@/components/ui";
import { PlaygroundNav } from "@/components/PlaygroundNav";
import { CodeLegend } from "@/components/CodeLegend";
import { pageMeta } from "@/lib/seo";
import { PLAYGROUND_EXAMPLES } from "../examples.mjs";
import { CorePlayground } from "../CorePlayground";
export const metadata = pageMeta({
  title: "Write and run a small program",
  description:
    "Editable Thunder examples with real output, function inputs, tests, and execution steps. Runs locally in your browser.",
  path: "/playground/programs",
});
export default function ProgramsPage() {
  const examples = PLAYGROUND_EXAMPLES.map(({ file, ...example }) => ({
    ...example,
    source: readFileSync(path.join(process.cwd(), file), "utf8"),
  }));
  return (
    <Section className="!py-8 sm:!py-10">
      <h1 className="text-3xl font-semibold text-white">
        Write and run a small program
      </h1>
      <p className="mb-6 mt-3 text-haze-200">
        Choose an example or edit the code. Output updates as you type; use
        Tests to check its examples.
      </p>
      <PlaygroundNav current="programs" />
      <CorePlayground examples={examples} />
      <CodeLegend />
    </Section>
  );
}
