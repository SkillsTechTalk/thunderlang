import { pageMeta } from "@/lib/seo";
import { Section } from "@/components/ui";
import { ConfirmClient } from "./ConfirmClient";

export const metadata = pageMeta({
  title: "Confirm your email",
  description: "Confirm that you want the next Thunder Challenge by email.",
  path: "/subscribe/confirm",
});

export default function ConfirmPage() {
  return <Section><ConfirmClient /></Section>;
}
