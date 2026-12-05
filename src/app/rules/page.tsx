import { pageMeta } from "@/lib/seo";
import { Section } from "@/components/ui";
import { RulesCardView } from "./RulesCardView";

export const metadata = {
  // Opened only from a link (its content is after #), so search engines get an empty shell: not indexed.
  robots: { index: false, follow: true },
  ...pageMeta({
  title: "Rules card: what a piece of code decides, in plain words",
  description: "Someone shared the rules Thunder read from their code: what it decides and its answers, in plain words. The code itself is not in the link. Read your own code the same way, free, in your browser.",
  path: "/rules",
}),
};

export default function RulesPage() {
  return <Section><RulesCardView /></Section>;
}
