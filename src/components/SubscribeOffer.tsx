"use client";

// "Get the next Thunder Challenge" (backlog #6): offered only after a result, never as a pop-up. Step 1 of a double
// opt-in: this sends a confirm email; nobody is on the list until they press the button in that email's link.
import { useState } from "react";

type State = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

export function SubscribeOffer() {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // hidden from people; bots fill it in
  const [state, setState] = useState<State>({ kind: "idle" });

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) { setState({ kind: "error", message: "Type your email address first." }); return; }
    setState({ kind: "sending" });
    const res = await fetch("/api/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, website }) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (body?.status === "sent") setState({ kind: "sent" });
    else setState({ kind: "error", message: body?.message ?? "That didn't work just now. Please try again later." });
  }

  if (state.kind === "sent") {
    return (
      <p role="status" className="rounded-2xl border border-white/10 p-5 text-haze-100">
        Check your inbox: we sent a link to confirm. Nothing happens until you open it, and it lasts 48 hours.
      </p>
    );
  }
  return (
    <form onSubmit={send} className="rounded-2xl border border-white/10 p-5">
      <p className="font-semibold text-white">Get the next Thunder Challenge by email</p>
      <p className="mt-1 text-sm text-haze-300">Only the Challenge, nothing else. We keep just your address, and every email has a one-click unsubscribe link.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="subscribe-email">Your email address</label>
        <input id="subscribe-email" type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); if (state.kind === "error") setState({ kind: "idle" }); }}
          placeholder="you@example.com" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-ink-950/80 px-3 py-2 text-haze-100 placeholder:text-haze-400 focus:outline focus:outline-2 focus:outline-gold-300" />
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" />
        <button type="submit" disabled={state.kind === "sending"} className="btn-primary active:scale-[0.99]">{state.kind === "sending" ? "Sending…" : "Send me the next one"}</button>
      </div>
      {state.kind === "error" && <p role="alert" className="mt-2 text-sm text-amber-200">{state.message}</p>}
    </form>
  );
}
