import { pageMeta } from "@/lib/seo";
import { Section } from "@/components/ui";
import { ConfirmClient } from "./ConfirmClient";

export const metadata = {
  // Opened only from a link (its content is after #), so search engines get an empty shell: not indexed.
  robots: { index: false, follow: true },
  ...pageMeta({
  title: "Confirm your email",
  description: "Confirm that you want the next Thunder Challenge by email.",
  path: "/subscribe/confirm",
}),
};

export default function ConfirmPage() {
  return <Section><ConfirmClient /></Section>;
}
