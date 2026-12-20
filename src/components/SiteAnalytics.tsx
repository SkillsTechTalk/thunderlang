"use client";

// Visitor counting (Google Analytics, Vercel Analytics, Speed Insights): only on the real site, and only after the
// visitor allows it. Nothing is loaded before that. Addresses are counted without what follows `#` (a shared reading's
// code is there). Global Privacy Control counts as "no", and the choice can be
// changed from the footer ("Analytics choices").
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/react";
import { countedUrl } from "@/lib/count";
import { SpeedInsights } from "@vercel/speed-insights/next";

const GA_ID = "G-PMN2LMFM8X"; // (public by design: it is sent in the page)
const KEY = "thunder-analytics";
const OPEN = "thunder-analytics-open";
type Choice = "yes" | "no" | null;

const realSite = () => /^(?:www\.)?thunderlang\.dev$/.test(window.location.hostname);
const saysNo = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
const saved = (): Choice => { try { const v = localStorage.getItem(KEY); return v === "yes" || v === "no" ? v : null; } catch { return null; } };

/** Remove the cookies Google Analytics set, when a visitor changes their mind. */
function forgetCookies() {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0].trim();
    if (!/^_ga(?:_|$)/.test(name)) continue;
    for (const domain of ["", "; domain=.thunderlang.dev", "; domain=thunderlang.dev"]) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  }
}

export function SiteAnalytics() {
  const [choice, setChoice] = useState<Choice>(null);
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  // The control that opened the question from the footer: the keyboard goes back to it after the answer.
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!realSite()) return;
    const c = saysNo() ? "no" : saved();
    setChoice(c);
    setAsking(c === null);
    const open = () => { opener.current = document.activeElement as HTMLElement | null; setAsking(true); };
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);

  // The question is fixed to the bottom of the screen. The page is told its height (--consent-height), so the end
  // of the page can scroll clear of it and a control reached by keyboard is never under it (globals.css).
  useEffect(() => {
    const el = box.current, root = document.documentElement;
    if (!asking || !el) return;
    const set = () => root.style.setProperty("--consent-height", `${el.offsetHeight}px`);
    set();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    watch?.observe(el);
    // A browser does not always scroll for a control that is already on screen, so a control that takes the focus
    // while it sits under the question is moved clear of it.
    const clear = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || el.contains(target)) return;
      const under = target.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
      if (under > 0) window.scrollBy({ top: under + 16, behavior: "instant" });
    };
    document.addEventListener("focusin", clear);
    // Asked for from the footer: the question is at the top of the keyboard order, so move there.
    if (opener.current) no.current?.focus();
    return () => { watch?.disconnect(); document.removeEventListener("focusin", clear); root.style.removeProperty("--consent-height"); };
  }, [asking]);

  const choose = (c: "yes" | "no") => {
    try { localStorage.setItem(KEY, c); } catch { /* (the choice lasts for this page) */ }
    setAsking(false);
    opener.current?.focus?.();
    opener.current = null;
    const before = choice;
    setChoice(c);
    // What was already loaded stops with the page.
    if (c === "no") { forgetCookies(); if (before === "yes") window.location.reload(); }
  };

  return (
    <>
      {choice === "yes" && (
        <>
          <Analytics beforeSend={(e) => ({ ...e, url: countedUrl(e.url) })} />
          <SpeedInsights beforeSend={(e) => ({ ...e, url: countedUrl(e.url), route: e.route?.startsWith("/r/") ? "/r" : e.route })} />
          {/* Off where the address holds what someone shared: /r/… names a repository and a file, #code=… is the code. */}
          <Script id="ga4" strategy="afterInteractive">
            {`(function () {
  var off = function (url) { var u = new URL(url || location.href, location.href); window['ga-disable-${GA_ID}'] = /^\\/r(\\/|$)/.test(u.pathname) || /[#&]code=/.test(u.hash); };
  ['pushState', 'replaceState'].forEach(function (k) { var was = history[k]; history[k] = function (s, t, url) { if (url) off(String(url)); return was.apply(this, arguments); }; });
  addEventListener('popstate', function () { off(); }, true);
  off();
})();
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
          </Script>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
        </>
      )}
      {asking && (
        <section ref={box} aria-label="Analytics choices" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-ink-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="container-x flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:py-4">
            <p className="text-sm text-haze-200">
              May we count visits? It shows us which pages help. Nothing is counted unless you allow it.{" "}
              <Link href="/privacy" className="text-gold-300 underline underline-offset-2 hover:text-gold-200">Privacy</Link>
            </p>
            <div className="flex shrink-0 gap-3">
              <button ref={no} type="button" onClick={() => choose("no")} className="btn-ghost min-h-11 flex-1 sm:min-w-[7.5rem] sm:flex-none">No thanks</button>
              <button type="button" onClick={() => choose("yes")} className="btn-ghost min-h-11 flex-1 sm:min-w-[7.5rem] sm:flex-none">Allow</button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

/** The footer's way back to the choice. */
export function AnalyticsChoices() {
  const [here, setHere] = useState(false);
  useEffect(() => setHere(realSite()), []);
  if (!here) return null;
  return <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN))} className="underline decoration-white/30 underline-offset-2 hover:text-haze-200">Analytics choices</button>;
}
