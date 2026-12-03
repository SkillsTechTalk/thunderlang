import Link from "next/link";
import { Section, SectionHeading, CTAButtons } from "@/components/ui";
import { HighlightedSource } from "@/lib/highlight";
import { CodeLegend } from "@/components/CodeLegend";
import { READ_PROGRAMMING, TARGETS } from "@/lib/positioning";
import { OPENTHUNDER_URL, LEARN_COURSE_URL } from "@/lib/navigation";
import { SITE_STARTER } from "@/lib/site-starter.mjs";
import { encodeProgram } from "./playground/core-playground.mjs";
import { compileCore } from "../../compiler/src/core/index.mjs";
import { runInProcess } from "../../compiler/src/core/engine-core.mjs";

// The preview and its editable link use one source. A broken example fails the site build.
const compiled = compileCore(SITE_STARTER, { file: "boxes.thunder" });
if (!compiled.ok) throw new Error("The home-page program does not compile.");
const result = runInProcess({ entry: compiled, cwd: "." });
if (result.status !== 0) throw new Error("The home-page program does not run.");
const programLink = `/playground/programs#code=${encodeProgram(SITE_STARTER)}`;

const paths = [
  {
    n: "01",
    title: "Learn to code",
    text: "Six small lessons. Read the code, change it, run it, and understand the answer.",
    href: "/learn/start",
    cta: "Start the first lesson",
    detail: "No programming experience needed",
  },
  {
    n: "02",
    title: "Build a working app",
    text: "Change a supply planner. See the screen, follow its decisions, test the rules, and review your change.",
    href: "/playground",
    cta: "Open the app workshop",
    detail: "Runs locally in your browser",
  },
  {
    n: "03",
    title: "Understand existing code",
    text: "Open a file and explore its behavior in words and pictures, with the original code beside it.",
    href: "/read",
    cta: "Read your code",
    detail: "Check each reading against its source",
  },
];

export default function HomePage() {
  return (
    <>
      <section className="border-b border-white/8">
        <div className="container-x grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div className="min-w-0">
            <p className="eyebrow">ThunderLang · Programming, made human</p>
            <h1 className="mt-5 text-balance text-4xl font-semibold leading-[1.08] tracking-tight text-white sm:text-6xl">
              Code you can read.
              <br />
              <span className="text-gold-200">Changes you can explain.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-haze-200">
              Write small programs in plain, precise words. See what they do,
              change a rule, and test the result.
            </p>
            <div className="mt-8">
              <CTAButtons
                primary={{
                  href: "/learn/start",
                  label: "Learn to code — free",
                }}
                secondary={{ href: "/playground", label: "Try a working app" }}
              />
            </div>
            <p className="mt-4 text-sm text-haze-300">
              No account, installation, or AI key needed.
            </p>
            <p className="mt-6 text-sm">
              <Link
                href="/read"
                className="tap text-sky-200 underline underline-offset-4"
              >
                Already have code? Read it in Thunder →
              </Link>
            </p>
          </div>
          <div className="min-w-0 rounded-2xl border border-white/15 bg-ink-900 p-5 shadow-2xl sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-haze-300">
              <span>EXAMPLE · COUNT SUPPLIES</span>
              <span className="font-mono">boxes.thunder</span>
            </div>
            <p className="mt-5 text-lg font-medium text-white">
              Three boxes. Four items each.
            </p>
            <pre className="my-5 overflow-x-auto rounded-xl bg-ink-950 p-4 font-mono text-sm leading-8 sm:text-base">
              <code>
                <HighlightedSource source={SITE_STARTER.trimEnd()} />
              </code>
            </pre>
            <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-4">
              <div>
                <p className="text-xs text-haze-300">
                  OUTPUT FROM THE THUNDER ENGINE
                </p>
                <p className="mt-1 text-sm text-haze-200">
                  Multiply the number of boxes by the items in each.
                </p>
              </div>
              <output className="font-mono text-4xl text-white">
                {result.stdout?.trim()}
              </output>
            </div>
            <CodeLegend />
            <Link href={programLink} className="btn-ghost mt-5 w-full">
              Change and run this program →
            </Link>
          </div>
        </div>
      </section>

      <Section id="today">
        <SectionHeading
          eyebrow="Choose your starting point"
          title="One useful step at a time."
        />
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {paths.map((p) => (
            <Link
              key={p.n}
              href={p.href}
              className="group flex min-w-0 flex-col rounded-2xl border border-white/12 bg-ink-900/60 p-6 transition hover:border-gold-300/50 active:bg-white/5"
            >
              <span className="font-mono text-sm text-gold-200">{p.n}</span>
              <h3 className="mt-4 text-xl font-semibold text-white">
                {p.title}
              </h3>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-haze-200">
                {p.text}
              </p>
              <p className="mt-5 text-xs text-haze-300">{p.detail}</p>
              <span className="mt-3 font-medium text-gold-200">{p.cta} →</span>
            </Link>
          ))}
        </div>
      </Section>

      <Section id="how" className="border-y border-white/8 bg-ink-900/40">
        <div className="grid gap-10 lg:grid-cols-2">
          <SectionHeading
            eyebrow="From a rule to a working app"
            title="See the effect of every change."
            intro="The supply planner connects editable Thunder code to a real screen. Change the stock threshold, try an order, and inspect the result before keeping the change."
          />
          <ol className="divide-y divide-white/10">
            {[
              [
                "Read",
                "See the purpose, inputs, answer, and examples before the implementation.",
              ],
              ["Change", "Edit one rule. The screen runs the code you wrote."],
              [
                "Check",
                "Run examples and boundary cases. Follow the actual decision path.",
              ],
              [
                "Review",
                "Compare behavior before and after. Export your source and review notes.",
              ],
            ].map(([title, text], i) => (
              <li key={title} className="flex gap-4 py-4 first:pt-0">
                <span className="font-mono text-sm text-gold-200">
                  0{i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-white">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-haze-200">
                    {text}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className="mt-8">
          <Link href="/playground" className="btn-primary">
            Try the supply planner →
          </Link>
        </p>
        <p className="mt-4 text-sm text-haze-300">
          A local teaching app. Publishing, accounts, and a hosted database are
          separate steps.
        </p>
      </Section>

      <Section id="status">
        <SectionHeading
          eyebrow="What works today"
          title="A real compiler. Clear limits."
          intro="Thunder is a precise language with a small vocabulary to learn. It does not interpret arbitrary English or generate an entire production system from a sentence."
        />
        <dl className="mt-8 grid gap-6 md:grid-cols-3">
          <div>
            <dt className="font-semibold text-white">Write and run</dt>
            <dd className="mt-2 text-sm leading-relaxed text-haze-200">
              Programs compile to{" "}
              {TARGETS.filter((t) => t.program === "available")
                .map((t) => t.name)
                .join(", ")}
              . Libraries and features vary by target.{" "}
              <Link href="/docs/core" className="text-gold-200 underline">
                Check target support
              </Link>
              .
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-white">Read existing code</dt>
            <dd className="mt-2 text-sm leading-relaxed text-haze-200">
              Readers cover {READ_PROGRAMMING.length} languages. A reading can
              be incomplete or wrong; compare it with the source.{" "}
              <Link href="/docs/accuracy" className="text-gold-200 underline">
                See the measured limits
              </Link>
              .
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-white">Check changes</dt>
            <dd className="mt-2 text-sm leading-relaxed text-haze-200">
              Examples show what was tested. A passing test is evidence for that
              case, not a guarantee about every possible input.{" "}
              <Link
                href="/docs/evidence-words"
                className="text-gold-200 underline"
              >
                Understand the evidence
              </Link>
              .
            </dd>
          </div>
        </dl>
        <p className="mt-8">
          <Link href="/roadmap" className="btn-ghost">
            Capabilities and roadmap →
          </Link>
        </p>
      </Section>

      <Section className="border-t border-white/8">
        <SectionHeading
          eyebrow="Keep going"
          title="The same language, wherever you work."
        />
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <div>
            <h3 className="font-semibold text-white">ThunderLang</h3>
            <p className="mt-2 text-sm leading-relaxed text-haze-200">
              Learn here. Use the open-source compiler in your terminal or
              editor.
            </p>
            <Link
              href="/install"
              className="tap mt-4 inline-block text-gold-200"
            >
              Install the compiler →
            </Link>
          </div>
          <div>
            <h3 className="font-semibold text-white">OpenThunder</h3>
            <p className="mt-2 text-sm leading-relaxed text-haze-200">
              Work with a repository in the IDE. Read code, propose changes, and
              inspect the evidence.
            </p>
            <a
              href={OPENTHUNDER_URL}
              className="tap mt-4 inline-block text-gold-200"
            >
              Explore OpenThunder ↗
            </a>
          </div>
          <div>
            <h3 className="font-semibold text-white">SkillsTech</h3>
            <p className="mt-2 text-sm leading-relaxed text-haze-200">
              Continue with guided practice and progress. The free tutorials
              here remain available.
            </p>
            <a
              href={LEARN_COURSE_URL}
              className="tap mt-4 inline-block text-gold-200"
            >
              Explore the learning course ↗
            </a>
          </div>
        </div>
      </Section>
    </>
  );
}
