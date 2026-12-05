// Code read on the home page, handed to the full reader (/read) in this tab's session storage: never sent anywhere,
// and taken (removed) by the first /read that opens.
export const HANDOFF_KEY = "thunder-read-handoff";

/** The code the home page handed over, once: { code, language } or null. */
export function takeHandoff(): { code: string; language: string } | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    const v = JSON.parse(raw);
    return typeof v?.code === "string" && v.code.trim() ? { code: v.code, language: typeof v.language === "string" ? v.language : "auto" } : null;
  } catch { return null; }
}
