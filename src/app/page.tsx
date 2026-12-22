import Link from "next/link";
import { Section, SectionHeading, CTAButtons } from "@/components/ui";
import { PasteReader } from "@/components/paste/PasteReader";
import { HighlightedSource } from "@/lib/highlight";
import { CodeLegend } from "@/components/CodeLegend";
import { ECOSYSTEMS, READ_PROGRAMMING, TARGETS } from "@/lib/positioning";
import { StarMark } from "@/components/StarMark";
import { StatusBadge } from "@/components/StatusBadge";
import { ThunderArchitecture } from "@/components/thunder/ThunderArchitecture";
import { ThunderedTabs, type ThunderedSample } from "@/components/ThunderedTabs";
import { THUNDERED_SAMPLES } from "@/lib/thundered-samples";
import { HighlightedCode } from "@/lib/highlight";
import { readCode } from "../../compiler/src/read.mjs";
import { plainFromReading } from "../../compiler/src/plain-contract.mjs";
import type { PlainModel } from "../../compiler/src/plain-contract.d.mts";
import { OPENTHUNDER_URL, LEARN_COURSE_URL } from "@/lib/navigation";
import { SITE_STARTER } from "@/lib/site-starter.mjs";
import { encodeProgram } from "./playground/core-playground.mjs";
import { compileCore } from "../../compiler/src/core/index.mjs";
import { runInProcess } from "../../compiler/src/core/engine-core.mjs";
import { prefetchOf } from "@/lib/prefetch";
import { OneAmount } from "@/components/one-amount/OneAmount";
import transferExample from "@/lib/one-amount.json";
import { readLanguageList } from "@/lib/read-languages.mjs";

// The preview and its editable link use one source. A broken example fails the site build.
const compiled = compileCore(SITE_STARTER, { file: "boxes.thunder" });
if (!compiled.ok) throw new Error("The home-page program does not compile.");
const result = runInProcess({ entry: compiled, cwd: "." });
if (result.status !== 0) throw new Error("The home-page program does not run.");
const programLink = `/playground/programs#code=${encodeProgram(SITE_STARTER)}`;
// The Python the compiler writes for the same program (its marked lines), so the panel can never drift from it.
const STARTER_PYTHON = (compiled.python ?? "")
  .split("\n").filter((l) => /# thunder:\d+$/.test(l)).map((l) => l.replace(/\s*# thunder:\d+$/, "").trim()).join("\n");

// The same refund rule in every language the reader supports, read at build time by the real reader.
const SAMPLES: ThunderedSample[] = THUNDERED_SAMPLES.map((x) => {
  const item = readCode(x.source, { language: x.key }).items.find((i) => i.kind === "decision");
  const model = item ? (plainFromReading(item) as (PlainModel & { needsReview: string[] }) | null) : null;
  return { ...x, model, inferred: !!model?.needsReview.some((n) => n.includes("inferred")) };
});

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
      <section className="relative overflow-hidden border-b border-white/8">
        <div className="pointer-events-none absolute inset-0 bg-grid-faint bg-[size:44px_44px] opacity-30" />
        <div className="pointer-events-none absolute left-1/2 top-[-10%] h-[420px] w-[720px] max-w-full -translate-x-1/2 rounded-full bg-gold-400/10 blur-[120px]" />
        <div className="container-x relative grid grid-cols-1 gap-4 py-5 sm:gap-6 sm:py-14 lg:grid-cols-[1.15fr_1fr] lg:gap-x-14 lg:gap-y-5 lg:py-20">
          <div className="animate-fade-up min-w-0 lg:self-end">
            <p className="hidden items-center gap-3 text-lg font-semibold tracking-tight text-haze-100 sm:flex">
              <StarMark className="h-8 w-8 animate-twinkle" />
              <span>
                <span className="text-gradient-gold text-xl font-bold sm:text-2xl">Thunder<sup className="ml-0.5 align-super text-[0.5em] font-semibold">™</sup></span>
                <span className="text-haze-300"> · also called ThunderLang™</span>
              </span>
            </p>
            <h1 className="text-balance text-4xl font-semibold leading-[1.08] tracking-tight text-white max-[375px]:text-3xl sm:mt-5 sm:text-5xl lg:text-[3.4rem]">
              The <span className="text-gradient-gold">Human</span> Programming Language.
            </h1>
            <p className="mt-4 text-balance text-xl font-medium text-white sm:text-2xl">Read code in plain words. Change it. Run it.</p>
          </div>

          <div id="write" className="animate-fade-up min-w-0 scroll-mt-24 [animation-delay:120ms] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
            <div className="rounded-[1.35rem] bg-gradient-to-b from-gold-300/50 via-white/10 to-white/5 p-px shadow-[0_30px_120px_-40px_rgba(167,139,250,0.55)]">
              <div className="rounded-[1.3rem] bg-ink-900/95 p-4 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gold-300">A Thunder program</p>
                  <span className="font-mono text-xs text-haze-300">boxes.thunder</span>
                </div>
                <pre className="mt-4 overflow-x-auto rounded-xl border border-white/10 bg-ink-950/80 p-3 font-mono text-sm leading-6 sm:p-4 sm:text-base">
                  <code>
                    <HighlightedSource source={SITE_STARTER.trimEnd()} />
                  </code>
                </pre>
                <div className="mt-3 flex items-center justify-between gap-4">
                  <p className="text-sm text-haze-200">Three boxes, four items each. It prints:</p>
                  <output className="font-mono text-3xl text-white">{result.stdout?.trim()}</output>
                </div>
                <Link href={programLink} className="btn-ghost mt-4 min-h-11 w-full max-sm:px-3">
                  Change and run this program →
                </Link>
                {STARTER_PYTHON && (
                  <div className="mt-4">
                    <p className="text-xs text-haze-300">The Thunder compiler writes this Python for it:</p>
                    <pre className="mt-1.5 overflow-x-auto rounded-lg border border-white/8 bg-ink-950/50 px-4 py-2 font-mono text-sm text-haze-300">
                      <code>
                        <HighlightedCode source={STARTER_PYTHON} lang="python" />
                      </code>
                    </pre>
                  </div>
                )}
                <p className="mt-5 text-sm font-medium text-haze-100">One program, compiled to the ecosystem you choose:</p>
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {TARGETS.map((t) => (
                    <li key={t.key} className="flex flex-col gap-1.5 rounded-xl border border-white/10 px-3 py-2">
                      <span className="text-sm font-semibold text-white">{t.name}</span>
                      <StatusBadge status={t.program} className="self-start" />
                    </li>
                  ))}
                </ul>
                <CodeLegend />
              </div>
            </div>
          </div>

          <div className="animate-fade-up min-w-0">
            <p className="max-w-xl text-lg leading-relaxed text-haze-200">
              Write one Thunder program and compile it to six languages.
              You can also read your existing code in Thunder.
            </p>
            <div className="mt-8">
              <CTAButtons
                primary={{ href: "/learn/start", label: "Learn Thunder: free lessons" }}
                secondary={{ href: "/read", label: "Read your code in Thunder" }}
              />
            </div>
            <p className="mt-4 text-sm text-haze-300">
              Runs in your browser. No account, installation, or AI key needed. Or{" "}
              <Link href="/playground" className="tap text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">
                change a working app
              </Link>
              .
            </p>
            <ul className="mt-7 flex flex-wrap gap-2 text-xs text-haze-300">
              {["Open source, Apache 2.0", "Deterministic: no AI, no key", `Reads ${READ_PROGRAMMING.length} languages`].map((t) => (
                <li key={t} className="rounded-full border border-white/12 bg-white/[0.03] px-3 py-1">{t}</li>
              ))}
              <li>
                <Link href="/manifesto" className="tap inline-block rounded-full px-3 py-1 font-medium text-gold-300 hover:text-gold-200">
                  Read the manifesto →
                </Link>
              </li>
            </ul>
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
              prefetch={prefetchOf(p.href)}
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

      <Section id="verify" className="border-t border-white/8">
        <div className="grid items-start gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
          <SectionHeading
            eyebrow="Check a rule"
            title={`All ${transferExample.tests} tests pass. One amount is still wrong.`}
            intro="When you send $10, your balance should drop by $10 and the recipient’s should rise by $10. One line of code breaks that rule for a single amount. Can you find it?"
          />
          <OneAmount />
        </div>
      </Section>

      <Section id="vision" className="border-t border-white/8 bg-ink-900/40">
        <SectionHeading
          eyebrow="How it works"
          title="Read it. Change it. Run it."
          intro="People and AI work in Thunder; the Thunder compiler keeps it precise and compiles it to the ecosystem that serves your application. Each part below says what works today."
        />
        <ThunderArchitecture />
      </Section>

      <Section id="thundered" className="border-t border-white/8">
        <SectionHeading
          eyebrow="Already have code?"
          title="Read it in Thunder."
          intro="Open the code you already have, including code AI wrote, and see what it does. Pick a language: the same refund rule becomes the same Thunder picture."
        />
        <div className="mt-8"><ThunderedTabs samples={SAMPLES} /></div>
        <p className="mt-6 text-sm text-haze-300">
          <Link href="/read" prefetch={false} className="tap font-medium text-gold-300 hover:text-gold-200">Read your own code in Thunder →</Link>{" "}
          <Link href="/gallery" className="tap ml-4 font-medium text-gold-300 hover:text-gold-200">See it on famous code →</Link>
        </p>
      </Section>

      <Section id="try" className="border-t border-white/8">
        <div className="grid items-start gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
          <SectionHeading
            eyebrow="Try it with your own code"
            title="Paste anything. See what it does."
            intro={`${readLanguageList("or")}. Thunder names the language, points out lines to check, and says what the code decides and does, step by step, each tied to its line.`}
          />
          <div className="min-w-0 rounded-[1.35rem] border border-white/10">
            <PasteReader />
          </div>
        </div>
      </Section>

      <Section id="workshop" className="border-y border-white/8 bg-ink-900/40">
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

      <Section id="ecosystems" className="border-t border-white/8">
        <SectionHeading
          eyebrow="Six ecosystems"
          title="Use the libraries you already know."
          intro="Give a library a short name and run your program with its language. Choose an example to see the full program and the command to run it."
        />
        <p className="mt-4 text-sm text-haze-200">
          <Link href="/install" className="text-gold-200 underline underline-offset-4">Install Thunder</Link> before running these examples. Some commands download third-party code.
        </p>
        <ul className="mt-8 grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ECOSYSTEMS.map((e) => (
            <li key={e.name} className="min-w-0 rounded-2xl border border-white/10 bg-ink-850/40 p-5">
              <h3 className="flex flex-wrap items-center justify-between gap-2 text-lg font-semibold text-white">
                {e.name}
                <StatusBadge status="available" />
              </h3>
              <p className="mt-2 text-sm text-haze-200">{e.libraries}</p>
              <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-white/10 bg-ink-950/70 px-3 py-2 font-mono text-[13px] leading-6 [overflow-wrap:anywhere]"><code><HighlightedSource source={e.call} /></code></pre>
              <p className="mt-2 text-sm text-haze-200">Prints <code className="text-white">{e.output}</code></p>
              <details className="mt-1 text-sm">
                <summary className="min-h-11 cursor-pointer rounded-md py-3 text-gold-200 underline underline-offset-4 focus-visible:outline focus-visible:outline-2">
                  {e.setup} example and setup
                </summary>
                <p className="text-haze-200">You need {e.needs}. Save these lines as <code>main.thunder</code>.</p>
                <pre className="my-3 whitespace-pre-wrap font-mono text-[13px] leading-6 [overflow-wrap:anywhere]"><code><HighlightedSource source={`${e.example}\n${e.call}`} /></code></pre>
                <p className="text-haze-200">Run in the same folder</p>
                <pre className="mt-1 whitespace-pre-wrap font-mono text-[13px] leading-6 [overflow-wrap:anywhere]"><code>{e.install && `${e.install}\n`}thunder run main.thunder --target {e.target}</code></pre>
              </details>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-haze-300">
          <Link href="/docs/core#libraries" className="text-gold-200 underline underline-offset-4">How libraries work, and what crosses into them</Link>
        </p>
      </Section>

      <Section id="status" className="border-t border-white/8 bg-ink-900/40">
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
              Practice on SkillsTech ↗
            </a>
          </div>
        </div>
        <p className="mt-16 text-center text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          Thunder. <span className="text-gradient-gold">Programming, made human.</span>
        </p>
      </Section>
    </>
  );
}
