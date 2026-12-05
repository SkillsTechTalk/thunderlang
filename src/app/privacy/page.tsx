import { PageHero, Section, Card } from "@/components/ui";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({
  title: "Privacy",
  description:
    "How ThunderLang handles local tutorial drafts, browser execution, server-based mission tools, analytics choices, and team pilot requests.",
  path: "/privacy",
});

const points: { title: string; body: string }[] = [
  {
    title: "The compiler runs on your machine",
    body: "Parsing, compilation, and local checks run on your computer without an AI service. The compiler has no telemetry or account requirement. Network features you invoke, such as fetching a GitHub repository or running a program that calls an HTTP endpoint, contact the requested destination.",
  },
  {
    title: "Tutorials and the working app stay in your browser",
    body: "The beginner tutorial, working app workshop, and small-program playground execute locally in a browser worker. The tutorial and workshop save drafts in this browser’s local storage; they do not sync them to an account. Clearing site data removes those drafts. Export or copy work you want to keep. The small-program playground keeps edits in memory unless you copy a share link.",
  },
  {
    title: "Share links contain the program",
    body: "When you copy a small-program share link, its fragment contains your source. Anyone you give the link to can read that program. Do not include secrets or private data in a link you share.",
  },
  {
    title: "Rules cards contain rule words, not code",
    body: "A rules card link holds the rules a reading found, in plain words (what the code decides and its answers), and never the code itself. It travels after the # in the link, so it is not sent to our server. Anyone with the link can read those words, so check that names and values say nothing private before you share it.",
  },
  {
    title: "Advanced mission tools use the server",
    body: "The advanced mission playground sends source and inputs to the site’s compile or run endpoint. The editor also sends source for completion and hover help. Those endpoints process it in memory; they do not save it as a project or train a model. Use local compiler tools for work you do not want to send to the site.",
  },
  {
    title: "No AI in the deterministic core",
    body: "Everything the site demonstrates runs without a model. If and when optional AI assistance is added, it will be clearly labeled, opt-in, and disclosed at the point of use, never silent.",
  },
  {
    title: "Email for the Thunder Challenge",
    body: "If you ask for the next Thunder Challenge, we send one email asking you to confirm, and add you to the list only if you do (the link lasts 48 hours; nothing is kept if you don't). We keep only your email address, never what you read or pasted. The emails are sent by our email provider, Resend, which stores the address to send them. Opens and clicks are not tracked. Every email has a one-click unsubscribe link, and we delete your address if you ask.",
  },
  {
    title: "Team pilot requests",
    body: "If you request a team pilot, we store your email address and the optional details you share (team size, languages, AI tooling) to follow up about the pilot. It is never sold or shared. Ask us and we will delete it.",
  },
  {
    title: "Website analytics",
    body: "This website, not the CLI, counts visits only if you allow it: Vercel Analytics and Speed Insights, plus Google Analytics. Nothing is loaded before you choose, a browser that sends Global Privacy Control is treated as no, and you can change your choice from the bottom of any page. If you allow it, we also count that a reading happened and in which language, that a Thunder Challenge was answered and whether the pick was right, and that a share link was made (its kind only): never the code, its name, or where it came from. The CLI and compiler send nothing. We do not sell this data.",
  },
  {
    title: "What we do not collect",
    body: "We do not collect your source code from the CLI, we do not sell data, and there is no telemetry in the compiler. The best privacy guarantee is that the core needs no server at all.",
  },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHero
        eyebrow="Trust"
        title="Privacy"
        intro="The most private tool is one that runs on your machine. ThunderLang's core does exactly that. This page states plainly what happens to your data in the few places a server is involved."
      />
      <Section>
        <div className="grid gap-5 md:grid-cols-2">
          {points.map((p) => (
            <Card key={p.title}>
              <h3 className="text-base font-semibold text-white">{p.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-haze-300">{p.body}</p>
            </Card>
          ))}
        </div>
        <p className="mt-8 text-sm text-haze-400">
          Questions about your data? Email{" "}
          <a href="mailto:support@johav.com" className="text-gold-300 hover:text-gold-200">
            support@johav.com
          </a>
          . This page describes ThunderLang.dev. OpenThunder and Skills Tech Talk have separate services and privacy information.
        </p>
      </Section>
    </>
  );
}
