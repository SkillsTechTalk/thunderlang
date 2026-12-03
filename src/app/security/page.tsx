import { PageHero, Section, Card } from "@/components/ui";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({
  title: "Security",
  description:
    "ThunderLang's security posture and responsible disclosure policy. The deterministic core runs offline with no AI; report vulnerabilities to support@johav.com.",
  path: "/security",
});

export default function SecurityPage() {
  return (
    <>
      <PageHero
        eyebrow="Trust"
        title="Security and responsible disclosure"
        intro="ThunderLang exists to make software more verifiable, so we hold our own to the same standard: inspectable, deterministic, and honest about limits."
      />
      <Section>
        <div className="grid gap-5 md:grid-cols-2">
          <Card>
            <h3 className="text-base font-semibold text-white">Posture</h3>
            <ul className="mt-2 space-y-2 text-sm leading-relaxed text-haze-300">
              <li>The CLI and compiler run offline, with no AI and no network access required.</li>
              <li>Decision evaluation uses a safe, no-<span className="font-mono">eval</span> expression engine.</li>
              <li>The compiler itself flags security risks in your intent (secrets on the event bus, unauthenticated sensitive output, unverified global invariants).</li>
              <li>Not yet independently audited. We do not claim &quot;enterprise-grade&quot; or &quot;fully secure.&quot;</li>
            </ul>
          </Card>
          <Card>
            <h3 className="text-base font-semibold text-white">Report a vulnerability</h3>
            <p className="mt-2 text-sm leading-relaxed text-haze-300">
              If you find a security issue, please report it privately; do not open a public issue.
              Email{" "}
              <a href="mailto:support@johav.com" className="text-gold-300 hover:text-gold-200">
                support@johav.com
              </a>{" "}
              with steps to reproduce. We will acknowledge, work a fix, and credit you unless you
              prefer otherwise.
            </p>
          </Card>
        </div>
        <Card className="mt-5">
          <h3 className="text-base font-semibold text-white">Scope</h3>
          <p className="mt-2 text-sm leading-relaxed text-haze-300">
            In scope: the <span className="font-mono">@skillstech/thunderlang</span> package, this
            website, and the hosted compile, run, and assist endpoints. The browser tutorial and app
            workshop run code in workers with execution limits. Local CLI programs can access the
            files, libraries, and network features they use; review unfamiliar code before running it.
            OpenThunder and Skills Tech Talk are separate applications.
          </p>
        </Card>
      </Section>
    </>
  );
}
