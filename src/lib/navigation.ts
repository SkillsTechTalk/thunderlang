// The site's navigation, in one place: the header menus, the mobile menu, the footer, and the /site-map page all read
// these groups, so a page has one name everywhere and sits in one group.
//
// The model a visitor should hold: thunderlang.dev answers four questions.
//   Try it       see Thunder work on code, in the browser, with nothing to install
//   Learn        from the first lesson to the full reference
//   Why Thunder  the thinking behind it, and the evidence
//   Community    news, people, and getting involved
// Labels name what you will do there; an established feature name (Thunder Atlas, Semantic Zoom) goes in the line
// under the label, not in place of it. No server-only imports: the header is a client component.

export const OPENTHUNDER_URL = "https://openthunder.dev";
export const GITHUB_URL = "https://github.com/SkillsTechTalk/thunderlang";
export const LEARN_COURSE_URL = "https://app.skillstechtalk.com/learn/technology/t/thunderlang";
/** The in-depth data structures and algorithms course on SkillsTech, with Thunder beside each Python sample. */
export const ALGORITHMS_COURSE_URL = "https://app.skillstechtalk.com/learn/algorithms";

export type NavLink = {
  href: string;
  label: string;
  /** One short line: what you can do there. */
  says: string;
  /** Not finished yet, said on the link itself. */
  status?: "Preview" | "Prototype";
};
export type NavSection = { title?: string; links: NavLink[] };
export type NavGroup = {
  /** The menu's name in the header. */
  title: string;
  /** One line under the menu's name: what the whole group is for. */
  says: string;
  sections: NavSection[];
};

export const isExternal = (href: string) => /^https?:\/\//.test(href);

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Try it",
    says: "See Thunder work on real code, in your browser. Nothing to install.",
    sections: [
      // One entry for reading: /read holds one file, a whole folder, and a change (backlog #8, phase 1).
      {
        title: "Read existing code",
        links: [
          { href: "/read", label: "Read your code in Thunder", says: "Paste a file, open a folder, or compare two versions of a change." },
          { href: "/challenge", label: "Thunder Challenge", says: "One rule in four languages: find the version that's different." },
          { href: "/gallery", label: "Famous code, read in Thunder", says: "Real functions from Flask, Express, Go, Redis, and more." },
        ],
      },
      {
        title: "Build and run",
        links: [
          { href: "/playground", label: "Build a working app", says: "Change a supply planner, run it, test it, and review the difference." },
          { href: "/playground/programs", label: "Run a small program", says: "Editable examples, real output, tests, and execution steps." },
          { href: "/convert", label: "Convert between languages", says: "Turn Python into Java, C#, TypeScript, Go, or Rust, through Thunder." },
        ],
      },
    ],
  },
  {
    title: "Learn",
    says: "From your first lesson to the full reference.",
    sections: [
      {
        title: "Start",
        links: [
          { href: "/learn/start", label: "Learn to code from scratch", says: "Six short lessons: read, change, run, and understand." },
          { href: "/learn", label: "All learning paths", says: "Choose coding, reading existing software, or writing decisions." },
          { href: "/learn/read", label: "Read software visually", says: "Twelve lessons using a small pizza-delivery app." },
          { href: "/try", label: "Guided: change a refund rule", says: "Ask a rule questions, change one condition, and see which cases move." },
          { href: "/zoom", label: "Read code at five levels", says: "From the big picture down to the original code, on samples or your own." },
          { href: "/learn/prove", label: "Break a rule", says: "Change one word in a rule and see the exact input that goes wrong." },
          { href: "/learn/write-rules", label: "Tutorial: write rules", says: "Write a rule once, prove it with examples, get it in six languages." },
          { href: LEARN_COURSE_URL, label: "Practice on SkillsTech", says: "Practice and progress on SkillsTech." },
        ],
      },
      {
        title: "Look things up",
        links: [
          { href: "/language", label: "The language", says: "What Thunder is, how it reads, and how it fits with OpenThunder." },
          { href: "/syntax", label: "Syntax at a glance", says: "Every everyday form on one page, each beside the same Python." },
          { href: "/docs", label: "Documentation", says: "Every guide, grouped by what you want to do." },
          { href: "/install", label: "Install Thunder", says: "The compiler, terminal command, and editor setup." },
          { href: "/docs/spec-2", label: "Language 2 specification", says: "The grammar, meaning, and compatibility promise for programs." },
          { href: "/examples", label: "Examples", says: "Programs and rules you can run." },
          { href: "/docs/mcp", label: "For AI agents", says: "Connect an AI agent to Thunder's tools (MCP)." },
        ],
      },
    ],
  },
  {
    title: "Why Thunder",
    says: "The thinking behind it, and the evidence for what works.",
    sections: [
      {
        title: "The idea",
        links: [
          { href: "/blog/why-i-created-thunder", label: "Why Thunder exists", says: "The essay: programming, made human." },
          { href: "/manifesto", label: "Manifesto", says: "The human programming language, in a page." },
          { href: "/vision", label: "Vision", says: "Where Thunder is going." },
          { href: "/architecture", label: "How Thunder works", says: "How the compiler and the tools fit together." },
        ],
      },
      {
        title: "The evidence",
        links: [
          { href: "/roadmap", label: "What works today", says: "What is done, what is in progress, and what is next." },
          { href: "/proof", label: "Proof", says: "Every claim, how it is checked, and the honest count." },
          { href: "/atlas", label: "Project map from mission files", says: "Intent Atlas: see a project through its intent, and which parts are checked." },
        ],
      },
    ],
  },
  {
    title: "Community",
    says: "News, people, and ways to get involved.",
    sections: [
      {
        links: [
          { href: "/blog", label: "Blog", says: "Essays, case studies, and announcements." },
          { href: "/articles", label: "Articles", says: "Longer reads about software in the AI era." },
          { href: "/community", label: "Community", says: "Where to ask, share, and contribute." },
          { href: "/waitlist", label: "Run a team pilot", says: "Try Thunder with your team." },
          { href: GITHUB_URL, label: "Source on GitHub", says: "The compiler, the site, and every issue, in the open." },
        ],
      },
    ],
  },
];

/** The fine print: in the footer and the site map, not the header. */
export const TRUST_LINKS: NavLink[] = [
  { href: "/license", label: "License and governance", says: "Open source, and how decisions are made." },
  { href: "/privacy", label: "Privacy", says: "What this site collects." },
  { href: "/security", label: "Security", says: "How to report a problem." },
  { href: "/site-map", label: "Site map", says: "Every page, grouped by what you came for." },
];

/** The header's one main button. Its label says where it goes. */
export const PRIMARY_ACTION = { href: "/learn/start", label: "Start coding" } as const;

/** Every link in a group, in order. */
export const groupLinks = (g: NavGroup) => g.sections.flatMap((s) => s.links);

/** The group the current page belongs to (the longest matching link wins: /learn/write-rules over /learn). */
export function groupOf(pathname: string): NavGroup | null {
  let best: { group: NavGroup; len: number } | null = null;
  for (const group of NAV_GROUPS) {
    for (const l of groupLinks(group)) {
      if (isExternal(l.href)) continue;
      const hit = pathname === l.href || pathname.startsWith(`${l.href}/`);
      if (hit && (!best || l.href.length > best.len)) best = { group, len: l.href.length };
    }
  }
  return best?.group ?? null;
}
