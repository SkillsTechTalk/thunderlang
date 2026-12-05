import { AppWorkshop } from "./AppWorkshop";
import Link from "next/link";
import { Section } from "@/components/ui";
import { PlaygroundNav } from "@/components/PlaygroundNav";
import { pageMeta } from "@/lib/seo";
export const metadata = pageMeta({
  title: "Build and review a working app",
  description:
    "Change a supply planner written in Thunder. Run the screen, trace decisions, test examples, and compare behavior before and after. Runs in your browser.",
  path: "/playground",
});
export default function PlaygroundPage() {
  return (
    <Section className="!py-8 sm:!py-10">
      <h1 className="text-3xl font-semibold text-white sm:text-4xl">
        Read it. Change it. See what happens.
      </h1>
      <p className="mb-6 mt-3 max-w-3xl text-haze-200">
        A working supply planner with editable rules. Runs in this browser; your
        draft stays on this device.
      </p>
      <PlaygroundNav current="app" />
      <p className="mb-6 text-sm">
        <Link
          href="/learn/start"
          className="tap text-sky-200 underline underline-offset-4"
        >
          New to coding? Start with six short lessons →
        </Link>
      </p>
      <AppWorkshop />
    </Section>
  );
}
