import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name: string, steps: number[]) =>
  Object.fromEntries(steps.map((step) => [step, v(`${name}-${step}`)]));

/**
 * ThunderLang re-skin. The palette KEY `gold` is retained so the many existing
 * `gold-*` utility classes across the site render the new electric-violet "bolt"
 * accent without touching every file. `rose` carries the cyan gradient tail.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx,mdx}"],
  theme: {
    extend: {
      // Every color is a CSS variable (src/app/globals.css) so one class works in both appearances: the dark values
      // are the original palette, and [data-theme="light"] swaps in the light set. `white` is the foreground and
      // overlay color (headings, hairlines, tints), so it turns near-black in light mode; `snow` is always white.
      colors: {
        white: v("white"),
        // Code wells and scrims (bg-black/40): a soft grey tint in light mode.
        black: v("black"),
        snow: "#FFFFFF",
        // Deep navy canvas (light: the page and its raised surfaces).
        ink: scale("ink", [950, 900, 850, 800, 700, 600]),
        // Electric-violet "bolt" accent (retains the `gold` key for compatibility).
        gold: scale("gold", [100, 200, 300, 400, 500, 600]),
        // Cyan spark used for the wordmark gradient tail (400 is the default rose).
        rose: scale("rose", [200, 300, 400]),
        haze: scale("haze", [100, 200, 300, 400, 500]),
        // Status colors: light mode uses darker shades of the same hue so text stays readable on white.
        red: scale("red", [100, 200, 300, 400]),
        emerald: scale("emerald", [100, 200, 300, 400]),
        amber: scale("amber", [100, 200, 300, 400]),
        violet: scale("violet", [200, 300]),
        sky: scale("sky", [200, 300, 400]),
        neutral: scale("neutral", [400, 500]),
        // Highlight hues for code parts and diagrams (were one-off hex classes); darker in light mode.
        hl: Object.fromEntries(["amber", "cyan", "orange", "blue", "violet", "green", "red", "sky", "pink", "magenta", "lightblue", "rosepink", "lime", "bolt", "muted", "cyan2", "mint"].map((k) => [k, v(`hl-${k}`)])),
      },
      opacity: {
        8: "0.08",
        12: "0.12",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      maxWidth: {
        content: "1120px",
        prose: "760px",
      },
      boxShadow: {
        glow: "0 0 80px -20px var(--shadow-glow)",
        panel: "0 24px 60px -30px var(--shadow-panel)",
      },
      backgroundImage: {
        "grid-faint":
          "linear-gradient(to right, rgb(var(--c-white) / 0.035) 1px, transparent 1px), linear-gradient(to bottom, rgb(var(--c-white) / 0.035) 1px, transparent 1px)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(12px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        twinkle: {
          "0%, 100%": { opacity: "0.65", transform: "scale(1)" },
          "45%": { opacity: "1", transform: "scale(1.08)" },
          "55%": { opacity: "0.85", transform: "scale(1.02)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.6s ease-out both",
        twinkle: "twinkle 4.5s ease-in-out infinite",
      },
    },
  },
  // `light:` styles one element for the light appearance only (html[data-theme="light"]).
  plugins: [plugin(({ addVariant }) => addVariant("light", ':is([data-theme="light"] &)'))],
};

export default config;
