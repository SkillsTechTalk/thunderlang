"use client";

// The link from the confirm email lands here with its token after # (never sent to the server in the address, so it
// stays out of logs). Confirming is one deliberate press, so a mail scanner that opens links can't sign anyone up.
import Link from "next/link";
import { useEffect, useState } from "react";

type State = "ready" | "none" | "working" | "confirmed" | "expired" | "invalid" | "error";

const SAYS: Record<Exclude<State, "ready" | "working">, string> = {
  confirmed: "You're in. The next Thunder Challenge will come to your inbox, and every email has a one-click unsubscribe link.",
  expired: "This link has expired (they last 48 hours). Ask for the next Challenge again and use the new link.",
  invalid: "This link isn't valid, often because it was cut short when it was copied. Use the link exactly as it is in the email.",
  none: "This page confirms an email sign-up, but this link has no confirmation in it. Use the link from the email.",
  error: "Something went wrong on our side, and you weren't signed up. Please try the link again later.",
};

export function ConfirmClient() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<State>("ready");
  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("t");
    if (t) setToken(t); else setState("none");
  }, []);

  async function confirm() {
    if (!token) return;
    setState("working");
    const res = await fetch("/api/subscribe/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) }).catch(() => null);
    const status = (await res?.json().catch(() => null))?.status;
    setState(status === "confirmed" || status === "expired" || status === "invalid" ? status : "error");
    // The token is spent: take it out of the address bar.
    history.replaceState(null, "", window.location.pathname);
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <h1 className="text-3xl font-semibold text-white">Confirm your email</h1>
      {(state === "ready" || state === "working") && token && (
        <>
          <p className="text-haze-200">Press the button to get the next Thunder Challenge by email. Nothing else: no other lists, and you can leave with one click.</p>
          <button type="button" onClick={confirm} disabled={state === "working"} className="btn-primary active:scale-[0.99]">
            {state === "working" ? "Confirming…" : "Yes, send me the next Challenge"}
          </button>
        </>
      )}
      <div aria-live="polite">
        {state !== "ready" && state !== "working" && (
          <p role={state === "confirmed" ? "status" : "alert"} className={state === "confirmed" ? "text-haze-100" : "rounded-lg border border-amber-300/40 bg-amber-300/10 p-3 text-sm text-amber-100"}>{SAYS[state]}</p>
        )}
      </div>
      <Link href="/challenge" className="text-gold-300 underline underline-offset-4">Back to the Thunder Challenge</Link>
    </div>
  );
}
