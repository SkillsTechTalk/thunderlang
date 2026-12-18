"use client";

import { useEffect, useRef, useState } from "react";
import { useResolvedTheme } from "./ThemeChoice";

// Diagram colors for each appearance (dark is the original look).
const MERMAID_COLORS = {
  dark: {
    primaryColor: "#141B2E",
    primaryTextColor: "#EAF0FA",
    primaryBorderColor: "#F5C97A",
    secondaryColor: "#0E1322",
    tertiaryColor: "#0E1322",
    lineColor: "#6B778D",
    textColor: "#C7D1E2",
    nodeBorder: "#F5C97A",
    clusterBkg: "#0E1322",
  },
  light: {
    primaryColor: "#F3F0FF",
    primaryTextColor: "#111827",
    primaryBorderColor: "#7C5CF0",
    secondaryColor: "#EEF0F5",
    tertiaryColor: "#F7F7FA",
    lineColor: "#5F697D",
    textColor: "#2B3446",
    nodeBorder: "#7C5CF0",
    clusterBkg: "#F7F7FA",
  },
};

// Lazy-load mermaid once (it is a large, browser-only library), then set the colors for the current appearance.
let mermaidPromise: Promise<typeof import("mermaid").default> | null = null;
function loadMermaid(theme: "light" | "dark") {
  if (!mermaidPromise) mermaidPromise = import("mermaid").then((mod) => mod.default);
  return mermaidPromise.then((mermaid) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "loose",
      theme: "base",
      themeVariables: {
        background: "transparent",
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
        ...MERMAID_COLORS[theme],
      },
    });
    return mermaid;
  });
}

let seq = 0;

const ExpandIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
  </svg>
);
const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export function MermaidDiagram({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(`mmd-${++seq}`);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const theme = useResolvedTheme();

  // Inline render.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadMermaid(theme)
      .then(async (mermaid) => {
        const { svg } = await mermaid.render(idRef.current, code);
        if (!cancelled && ref.current) {
          ref.current.innerHTML = svg;
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not render diagram.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [code, theme]);

  // Render a fresh (unique-id) copy into the fullscreen modal when opened.
  useEffect(() => {
    if (!expanded) return;
    setZoom(1.5); // sensible default until we can measure and fit
    let cancelled = false;
    loadMermaid(theme)
      .then(async (mermaid) => {
        const { svg } = await mermaid.render(`${idRef.current}-modal`, code);
        if (cancelled || !modalRef.current) return;
        modalRef.current.innerHTML = svg;
        // Fit to the viewport width: wide maps fill the screen, small maps scale up, so
        // the expanded view is always readable regardless of the diagram's natural size.
        const el = modalRef.current.querySelector("svg");
        const natural = el?.viewBox?.baseVal?.width || el?.getBoundingClientRect().width || 0;
        const avail = Math.max(320, window.innerWidth - 120);
        if (natural > 0) setZoom(Number(Math.min(3, Math.max(1, avail / natural)).toFixed(2)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [expanded, code, theme]);

  // Esc closes; +/- zoom; lock body scroll while open.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z + 0.25));
      if (e.key === "-") setZoom((z) => Math.max(0.5, z - 0.25));
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [expanded]);

  if (error) {
    return (
      <div className="rounded-xl border border-white/10 bg-ink-900/80 p-4 text-xs text-haze-400">
        Could not draw the diagram. The Mermaid source is available below.
      </div>
    );
  }

  return (
    <>
      <div className="group relative rounded-xl border border-white/10 bg-ink-900/60">
        {loading && (
          <p className="py-8 text-center text-xs text-haze-500">Drawing diagram…</p>
        )}
        {/* The whole diagram area is a click target: tap anywhere to open the large,
            zoomable view (the inline thumbnail can get small for wide maps). */}
        <div
          role="button"
          tabIndex={0}
          aria-label="Expand diagram to a larger, zoomable view"
          title="Click to expand"
          onClick={() => !loading && setExpanded(true)}
          onKeyDown={(e) => { if (!loading && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setExpanded(true); } }}
          className={`relative overflow-auto rounded-xl p-4 outline-none focus-visible:ring-2 focus-visible:ring-gold-300/40 ${loading ? '' : 'cursor-zoom-in'}`}
        >
          {!loading && (
            <span className="pointer-events-none absolute right-2 top-2 z-10 inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-ink-900/80 px-2 py-1 text-[12px] sm:text-[11px] font-medium text-haze-400 backdrop-blur transition-colors group-hover:border-gold-300/40 group-hover:text-gold-200">
              <ExpandIcon />
              Expand
            </span>
          )}
          <div ref={ref} className="mermaid-host flex justify-center [&_svg]:max-w-full" />
        </div>
      </div>

      {expanded && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-ink-950/90 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded diagram"
          onClick={() => setExpanded(false)}
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
            <span className="text-xs font-medium text-haze-300">Contract map</span>
            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center rounded-md border border-white/12 bg-ink-900/80">
                <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} className="px-2.5 py-1 text-sm text-haze-300 hover:text-white" aria-label="Zoom out">−</button>
                <span className="w-12 text-center text-[12px] sm:text-[11px] tabular-nums text-haze-400">{Math.round(zoom * 100)}%</span>
                <button type="button" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} className="px-2.5 py-1 text-sm text-haze-300 hover:text-white" aria-label="Zoom in">+</button>
              </div>
              <button type="button" onClick={() => setZoom(1)} className="rounded-md border border-white/12 bg-ink-900/80 px-2.5 py-1 text-[12px] sm:text-[11px] text-haze-300 hover:text-white">Reset</button>
              <button type="button" onClick={() => setExpanded(false)} className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-ink-900/80 px-2.5 py-1 text-[12px] sm:text-[11px] text-haze-300 hover:border-gold-300/40 hover:text-gold-200" aria-label="Close">
                <CloseIcon />
                Close
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-6" onClick={() => setExpanded(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ transform: `scale(${zoom})`, transformOrigin: "top center" }}
              className="mx-auto w-fit transition-transform"
            >
              <div ref={modalRef} className="mermaid-host flex justify-center" />
            </div>
          </div>
          <div className="border-t border-white/10 px-4 py-2 text-center text-[12px] sm:text-[11px] text-haze-500">
            Scroll to pan · plus / minus to zoom · Esc to close
          </div>
        </div>
      )}
    </>
  );
}
