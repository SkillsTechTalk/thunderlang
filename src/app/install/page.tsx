import Link from "next/link";
import { TerminalBlock } from "@/components/TerminalBlock";
import { PageHero, Section } from "@/components/ui";
import { pageMeta } from "@/lib/seo";
import { NODE_MINIMUM, NPM_PACKAGE, PUBLISHED_VERSION } from "@/lib/facts";
import { JsonLd, COMPILER_LD } from "@/components/JsonLd";
export const metadata = pageMeta({
  title: "Install Thunder",
  description:
    "Install the open-source Thunder compiler and run your first program locally. No account or AI key required. Or start free in the browser.",
  path: "/install",
});
function Code({ children }: { children: string }) {
  return (
    <TerminalBlock text={children} className="mt-3 overflow-x-auto rounded-xl border border-white/12 bg-ink-900 p-4 font-mono text-sm leading-7" />
  );
}
export default function InstallPage() {
  return (
    <>
      <JsonLd data={COMPILER_LD} />
      <PageHero
        eyebrow="Use Thunder on your computer"
        title="From the browser to your own project."
        intro="Install the compiler to write, run, and test Thunder files locally. No account or AI key required."
      >
        <Link href="/learn/start" className="btn-ghost">
          Start in the browser instead →
        </Link>
      </PageHero>
      <Section>
        <ol className="max-w-3xl space-y-10">
          <li>
            <h2 className="text-xl font-semibold text-white">
              1. Install the compiler
            </h2>
            <p className="mt-2 text-haze-200">
              Install{" "}
              <a
                href="https://nodejs.org/en/download"
                className="text-gold-200 underline"
              >
                Node.js
              </a>{" "}
              first if you need it. Thunder needs Node.js {NODE_MINIMUM} or newer.
            </p>
            <Code>{`npm install -g ${NPM_PACKAGE}
thunder --version
thunder doctor`}</Code>
            <p className="mt-3 text-sm text-haze-300">
              Published release: {PUBLISHED_VERSION}.{" "}
              <a
                className="text-gold-200 underline"
                href={`https://www.npmjs.com/package/${NPM_PACKAGE}`}
              >
                View the package on npm
              </a>
              . Doctor checks your environment; the Thunder engine below does
              not need Python.
            </p>
          </li>
          <li>
            <h2 className="text-xl font-semibold text-white">
              2. Create and run a program
            </h2>
            <Code>{`thunder new my-program
cd my-program
thunder run --engine thunder`}</Code>
            <p className="mt-3 text-sm text-haze-200">
              The starter prints a greeting. Edit <code>src/main.thunder</code>{" "}
              and run the command again to see the change.
            </p>
          </li>
          <li>
            <h2 className="text-xl font-semibold text-white">
              3. Check it and run its tests
            </h2>
            <Code>{`thunder check
thunder test --engine thunder`}</Code>
            <p className="mt-3 text-sm text-haze-200">
              Check reports compiler problems. Test runs the project’s example
              tests and reports which passed or failed.
            </p>
          </li>
          <li>
            <h2 className="text-xl font-semibold text-white">
              4. Choose a compilation target
            </h2>
            <Code>thunder build --target python</Code>
            <p className="mt-3 text-sm text-haze-200">
              This writes generated Python. Running it requires Python 3.10 or
              newer. Other targets have their own toolchains and feature limits.{" "}
              <Link href="/docs/core" className="text-gold-200 underline">
                Target setup and language reference →
              </Link>
            </p>
          </li>
        </ol>
      </Section>
      <Section className="border-t border-white/8">
        <h2 className="text-2xl font-semibold text-white">
          Use the tools that fit your work
        </h2>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {[
            {
              href: "/docs/editor-support",
              title: "Editor setup",
              text: "Syntax colors, diagnostics, and hover help in VS Code.",
            },
            {
              href: "/docs/github-action",
              title: "Pull request reviews",
              text: "Add a GitHub Actions workflow to describe changes and report what needs review.",
            },
            {
              href: "/docs/mcp",
              title: "Connect an AI agent",
              text: "Let your agent call Thunder’s compiler tools through MCP.",
            },
          ].map((p) => (
            <Link
              key={p.href}
              href={p.href}
              className="rounded-xl border border-white/12 p-5 hover:border-gold-300/50"
            >
              <h3 className="font-semibold text-white">{p.title} →</h3>
              <p className="mt-2 text-sm leading-relaxed text-haze-200">
                {p.text}
              </p>
            </Link>
          ))}
        </div>
        <p className="mt-6 text-sm text-haze-300">
          <Link
            href="/docs/getting-started"
            className="text-gold-200 underline"
          >
            Working with mission contracts instead? Use the advanced setup.
          </Link>
        </p>
      </Section>
    </>
  );
}
