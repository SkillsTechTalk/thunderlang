// Illustrations for "Why I Created Thunder". Plain SVG in the site's palette; each one is a picture of an idea, not
// a chart of data, and says so where it could be mistaken for one. Every figure has a text alternative.
import type { ReactNode } from "react";

// The grammar's colors via the drawing kit's CSS variables (same hex in dark; darker hues in light mode).
const C = { violet: "var(--tl-c-structure, #C4B5FD)", blue: "var(--tl-c-question, #7FB2FF)", yellow: "var(--tl-c-fact, #FCD34D)", pink: "var(--tl-c-comparison, #F472B6)", orange: "var(--tl-c-amount, #FDBA74)", cyan: "var(--tl-c-outcome, #67E8F9)", grey: "var(--tl-c-unread, #9CA3AF)", line: "rgb(var(--c-white) / 0.14)", text: "var(--illus-text, #E5E7EB)", dim: "var(--illus-dim, #9CA3AF)" };

export function Figure({ children, caption }: { children: ReactNode; caption: string }) {
  return (
    <figure className="my-10">
      <div tabIndex={0} role="group" aria-label={`Picture: ${caption}`} className="overflow-x-auto rounded-2xl border border-white/10 bg-ink-850/40 p-4 sm:p-6 [&>svg]:min-w-[640px]">{children}</div>
      <p className="mt-2 text-center text-xs text-haze-400 sm:hidden">Swipe the picture to see all of it.</p>
      <figcaption className="mt-3 text-center text-sm text-haze-400">{caption}</figcaption>
    </figure>
  );
}

/** Decades of effort went one way: helping people tell computers what to do. */
export function HalfTheProblem() {
  return (
    <svg viewBox="0 0 640 230" role="img" aria-label="A thick arrow from a person to a computer labeled 'Tell computers what to do: decades of languages'. A thin dashed arrow back labeled 'Understand what they were told: still hard'." className="h-auto w-full">
      <g fontFamily="ui-sans-serif, system-ui" style={{ fill: C.text }}>
        <circle cx="90" cy="105" r="34" fill="none" strokeWidth="3" style={{ stroke: C.yellow }} />
        <circle cx="90" cy="94" r="10" style={{ fill: C.yellow }} />
        <path d="M70 130 q20 -26 40 0" style={{ fill: C.yellow }} />
        <text x="90" y="168" textAnchor="middle" fontSize="15">People</text>
        <rect x="500" y="68" width="92" height="66" rx="8" fill="none" strokeWidth="3" style={{ stroke: C.cyan }} />
        <rect x="532" y="134" width="28" height="12" opacity="0.6" style={{ fill: C.cyan }} />
        <text x="546" y="106" textAnchor="middle" fontSize="14" fontFamily="ui-monospace, monospace" style={{ fill: C.cyan }}>0101</text>
        <text x="546" y="168" textAnchor="middle" fontSize="15">Computers</text>
        <path d="M140 82 H470" strokeWidth="12" strokeLinecap="round" style={{ stroke: C.violet }} />
        <path d="M466 66 L494 82 L466 98 Z" style={{ fill: C.violet }} />
        <text x="305" y="58" textAnchor="middle" fontSize="14" style={{ fill: C.violet }}>Tell computers what to do</text>
        <text x="305" y="40" textAnchor="middle" fontSize="12" style={{ fill: C.dim }}>assembly · C · Java · Python · TypeScript …</text>
        <path d="M470 132 H150" strokeWidth="3" strokeDasharray="8 8" style={{ stroke: C.grey }} />
        <path d="M156 122 L136 132 L156 142 Z" style={{ fill: C.grey }} />
        <text x="305" y="160" textAnchor="middle" fontSize="14" style={{ fill: C.dim }}>Understand what they were told</text>
        <text x="305" y="200" textAnchor="middle" fontSize="15" style={{ fill: C.yellow }}>The half we barely worked on</text>
      </g>
    </svg>
  );
}

/** Answering one question means a trip through many files. */
export function TheTrace() {
  const stops = [
    { x: 60, label: "Button", sub: "checkout.tsx", c: C.yellow },
    { x: 185, label: "API call", sub: "orders-api.ts", c: C.cyan },
    { x: 310, label: "Service", sub: "OrderService.java", c: C.blue },
    { x: 435, label: "Query", sub: "orders.sql", c: C.orange },
    { x: 560, label: "The rule", sub: "if total >= 100 …", c: C.pink },
  ];
  return (
    <svg viewBox="0 0 640 200" role="img" aria-label="A dashed path from a button, through an API call, a service, and a database query, to the one condition that decides what happens. A question mark hangs over the path." className="h-auto w-full">
      <g fontFamily="ui-sans-serif, system-ui">
        <text x="320" y="34" textAnchor="middle" fontSize="16" style={{ fill: C.text }}>“What actually happens when a user clicks this button?”</text>
        <path d="M60 110 C120 60, 140 160, 185 110 S 260 60, 310 110 S 390 160, 435 110 S 520 70, 560 110" fill="none" strokeWidth="2.5" strokeDasharray="6 7" style={{ stroke: C.grey }} />
        {stops.map((s) => (
          <g key={s.label}>
            <circle cx={s.x} cy="110" r="22" strokeWidth="3" style={{ fill: "var(--illus-bg, #0B0B12)", stroke: s.c }} />
            <text x={s.x} y="152" textAnchor="middle" fontSize="13" style={{ fill: C.text }}>{s.label}</text>
            <text x={s.x} y="170" textAnchor="middle" fontSize="12" fontFamily="ui-monospace, monospace" style={{ fill: C.dim }}>{s.sub}</text>
          </g>
        ))}
        <text x="560" y="117" textAnchor="middle" fontSize="18" style={{ fill: C.pink }}>✓</text>
        <text x="60" y="117" textAnchor="middle" fontSize="16" style={{ fill: C.yellow }}>▶</text>
      </g>
    </svg>
  );
}

/** Writing code gets cheaper; understanding it does not. An illustration, not measured data. */
export function TheGap() {
  return (
    <svg viewBox="0 0 640 260" role="img" aria-label="Illustration, not data: a line labeled 'code AI can write' climbs steeply over time, while a line labeled 'code people understand' stays almost flat. The space between them is labeled 'the gap Thunder addresses'." className="h-auto w-full">
      <g fontFamily="ui-sans-serif, system-ui">
        <path d="M70 220 H600 M70 220 V30" strokeWidth="2" style={{ stroke: C.line }} />
        <text x="600" y="244" textAnchor="end" fontSize="12" style={{ fill: C.dim }}>time →</text>
        <path d="M80 205 C250 200, 380 150, 590 45" fill="none" strokeWidth="4" style={{ stroke: C.cyan }} />
        <text x="585" y="38" textAnchor="end" fontSize="14" style={{ fill: C.cyan }}>Code AI can write</text>
        <path d="M80 205 C250 196, 400 188, 590 176" fill="none" strokeWidth="4" style={{ stroke: C.yellow }} />
        <text x="585" y="164" textAnchor="end" fontSize="14" style={{ fill: C.yellow }}>Code people understand</text>
        <path d="M460 104 V 180" strokeWidth="2" strokeDasharray="4 5" style={{ stroke: C.pink }} />
        <text x="452" y="146" textAnchor="end" fontSize="14" style={{ fill: C.pink }}>the gap Thunder addresses</text>
        <text x="90" y="40" fontSize="12" style={{ fill: C.dim }}>Illustration, not data</text>
      </g>
    </svg>
  );
}

/** One truth, read at three depths. */
export function ThreeDepths() {
  const rows = [
    { who: "A 12-year-old", sees: "The decisions: “Refund when it is within 30 days …”", c: C.yellow, y: 40 },
    { who: "A developer", sees: "The steps, and the exact lines in Python or Java", c: C.cyan, y: 110 },
    { who: "An architect", sees: "What depends on the rule, and the evidence behind it", c: C.violet, y: 180 },
  ];
  return (
    <svg viewBox="0 0 640 260" role="img" aria-label="Three stacked layers over the same foundation. A 12-year-old sees the decisions; a developer sees the steps and exact lines; an architect sees dependencies and evidence. All rest on 'the same underlying truth'." className="h-auto w-full">
      <g fontFamily="ui-sans-serif, system-ui">
        {rows.map((r, i) => (
          <g key={r.who}>
            <rect x={40 + i * 18} y={r.y} width={560 - i * 36} height="54" rx="10" strokeWidth="2.5" style={{ fill: "var(--illus-bg, #0B0B12)", stroke: r.c }} />
            <text x={60 + i * 18} y={r.y + 23} fontSize="14" fontWeight="600" style={{ fill: r.c }}>{r.who}</text>
            <text x={60 + i * 18} y={r.y + 43} fontSize="13" style={{ fill: C.text }}>{r.sees}</text>
          </g>
        ))}
        <path d="M40 246 H600" strokeWidth="3" style={{ stroke: C.grey }} />
        <text x="320" y="240" textAnchor="middle" fontSize="12" style={{ fill: C.dim }}>the same underlying truth</text>
      </g>
    </svg>
  );
}

/** Understand first; change later, with evidence. */
export function ReadBeforeRewrite() {
  const steps = [
    { label: "Existing code", c: C.grey },
    { label: "Thunderize", c: C.violet },
    { label: "Understand", c: C.yellow },
    { label: "Verify", c: C.pink },
    { label: "Change safely", c: C.cyan },
  ];
  return (
    <svg viewBox="0 0 640 150" role="img" aria-label="Five steps left to right: existing code, Thunderize, understand, verify, change safely. Nothing is rewritten first." className="h-auto w-full">
      <g fontFamily="ui-sans-serif, system-ui">
        {steps.map((s, i) => {
          const x = 20 + i * 124;
          return (
            <g key={s.label}>
              <rect x={x} y="45" width="104" height="48" rx="24" strokeWidth="2.5" strokeDasharray={i === 0 ? "6 5" : undefined} style={{ fill: "var(--illus-bg, #0B0B12)", stroke: s.c }} />
              <text x={x + 52} y="74" textAnchor="middle" fontSize="13" style={{ fill: C.text }}>{s.label}</text>
              {i < steps.length - 1 && <path d={`M${x + 106} 69 h16`} strokeWidth="2" markerEnd="url(#arrow)" style={{ stroke: C.grey }} />}
            </g>
          );
        })}
        <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" style={{ fill: C.grey }} /></marker></defs>
        <text x="320" y="125" textAnchor="middle" fontSize="13" style={{ fill: C.dim }}>No rewrite first: your code stays the source of truth.</text>
      </g>
    </svg>
  );
}
