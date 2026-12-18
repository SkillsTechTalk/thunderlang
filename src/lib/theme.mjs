// Appearance: "Match my device" (the default), Light, or Dark, saved per device in localStorage.
// <html data-theme> always holds the RESOLVED appearance ("light" or "dark") so CSS needs one selector, and
// <html data-theme-choice> holds what the person picked. The inline script in the page head (THEME_SCRIPT) sets both
// before the first paint, so the page never flashes the wrong colors.

export const THEME_STORAGE_KEY = "thunderlang-theme";
export const THEME_CHOICES = /** @type {const} */ (["system", "light", "dark"]);
export const THEME_COLORS = { light: "#F7F7FA", dark: "#05070E" };

/** A saved value, or "system" when nothing (or something unknown) was saved. */
export function normalizeChoice(value) {
  return THEME_CHOICES.includes(value) ? value : "system";
}

/** The appearance to show for a choice, given whether the device asks for light. */
export function resolveTheme(choice, deviceIsLight) {
  const c = normalizeChoice(choice);
  if (c === "system") return deviceIsLight ? "light" : "dark";
  return c;
}

// Kept small and self-contained: it runs before React, inside a <script> in <head>.
export const THEME_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)},c=null;try{c=localStorage.getItem(k)}catch(e){}if(c!=="light"&&c!=="dark")c="system";var m=window.matchMedia("(prefers-color-scheme: light)");var r=c==="system"?(m.matches?"light":"dark"):c;var d=document.documentElement;d.setAttribute("data-theme",r);d.setAttribute("data-theme-choice",c);d.style.colorScheme=r;var col=r==="light"?${JSON.stringify(THEME_COLORS.light)}:${JSON.stringify(THEME_COLORS.dark)};var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++)ms[i].setAttribute("content",col);}catch(e){}})();`;
