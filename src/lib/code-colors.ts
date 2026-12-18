// Light-appearance hues for Thunder's code roles (the dark ones live in compiler/src/code-meaning.mjs). Same hue
// family as the dark set, darkened so each is >= 4.5:1 on white and on the light code background. Kept in step
// with the [data-theme="light"] .tok-* rules in src/app/globals.css.
export const LIGHT_TOKEN_COLORS: Record<string, string> = {
  "tok-key": "#6D28D9",
  "tok-key-soft": "#6D28D9",
  "tok-fn": "#1D4ED8",
  "tok-field": "#1D4ED8",
  "tok-name": "#1D4ED8",
  "tok-interp": "#1D4ED8",
  "tok-id": "#1D4ED8",
  "tok-num": "#C2410C",
  "tok-math": "#92400E",
  "tok-str": "#4D7C0F",
  "tok-logic": "#BE185D",
  "tok-op": "#BE185D",
  "tok-type": "#0E7490",
  "tok-comment": "#5F6878",
};
