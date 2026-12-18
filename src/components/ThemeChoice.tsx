"use client";

import { useEffect, useState } from "react";
import { THEME_COLORS, THEME_STORAGE_KEY, normalizeChoice, resolveTheme } from "@/lib/theme.mjs";

type Choice = "system" | "light" | "dark";
type Resolved = "light" | "dark";

const OPTIONS: { value: Choice; label: string; icon: string }[] = [
  { value: "system", label: "Match my device", icon: "M3 5h18v11H3zM8 20h8M12 16v4" },
  { value: "light", label: "Light", icon: "M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 17a5 5 0 100-10 5 5 0 000 10z" },
  { value: "dark", label: "Dark", icon: "M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" },
];

const deviceIsLight = () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches;

/** Put a choice on the page at once: the resolved appearance, the browser chrome color, and native controls. */
function apply(choice: Choice) {
  const resolved = resolveTheme(choice, deviceIsLight()) as Resolved;
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-choice", choice);
  root.style.colorScheme = resolved;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", THEME_COLORS[resolved]));
}

/** The appearance the page shows right now ("light" or "dark"), kept in step with the choice and the device. */
export function useResolvedTheme(): Resolved {
  // Read the page on first client render so editors and diagrams draw once, in the right colors. Only use the value
  // for client-only output (editor themes, diagram colors), never for server-rendered markup.
  const [theme, setTheme] = useState<Resolved>(() =>
    typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setTheme(root.getAttribute("data-theme") === "light" ? "light" : "dark");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={d} />
    </svg>
  );
}

// One source of truth for every control on the page (header switch, footer choice): the saved value in localStorage,
// shared live through one window event, so changing it in one place moves the others at once.
const CHANGE_EVENT = "thunderlang:theme-choice";

function readChoice(): Choice {
  let saved: string | null = null;
  try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch {}
  return normalizeChoice(saved) as Choice;
}

/** Save a choice on this device, show it at once, and tell every other control. */
export function setThemeChoice(value: Choice) {
  try {
    if (value === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {}
  apply(value);
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: value }));
}

/** The saved choice (null until the page has loaded), kept in step across controls, tabs and the device setting. */
export function useThemeChoice(): [Choice | null, (value: Choice) => void] {
  const [choice, setChoice] = useState<Choice | null>(null);

  useEffect(() => {
    const initial = readChoice();
    setChoice(initial);
    // Re-apply after hydration so theme-color tags added on the client match the choice too.
    apply(initial);
    const onChange = (e: Event) => setChoice((e as CustomEvent<Choice>).detail);
    // Another tab changed it: follow along.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== THEME_STORAGE_KEY && e.key !== null) return;
      const next = readChoice();
      setChoice(next);
      apply(next);
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // While following the device, follow it live when the device switches.
  useEffect(() => {
    if (choice !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => apply("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [choice]);

  return [choice, setThemeChoice];
}

/** Footer control: Match my device / Light / Dark, with words. Saved on this device; changes apply at once. */
export function ThemeChoice() {
  const [choice, pick] = useThemeChoice();
  return (
    <div role="radiogroup" aria-label="Appearance" className="inline-flex items-center gap-0.5 rounded-full border border-white/10 p-0.5">
      {OPTIONS.map((o) => {
        const on = choice === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => pick(o.value)}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300 ${on ? "bg-white/10 text-white" : "text-haze-400 hover:text-haze-100"}`}
          >
            <Glyph d={o.icon} />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Header control: the same three choices as icons only, on every page and at every width. 44px targets on
 *  phones and tablets, 32px beside the desktop header's smaller controls. */
export function ThemeSwitch({ className = "" }: { className?: string }) {
  const [choice, pick] = useThemeChoice();
  return (
    <div role="radiogroup" aria-label="Appearance" className={`inline-flex shrink-0 items-center rounded-full border border-white/10 lg:p-0.5 ${className}`}>
      {OPTIONS.map((o) => {
        const on = choice === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            title={o.label}
            onClick={() => pick(o.value)}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-300 lg:h-8 lg:w-8 ${on ? "bg-white/10 text-white" : "text-haze-400 hover:text-haze-100"}`}
          >
            <Glyph d={o.icon} />
          </button>
        );
      })}
    </div>
  );
}
