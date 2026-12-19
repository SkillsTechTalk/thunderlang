import Link from "next/link";

/** Translating existing code is a beta; the Thunder language itself is stable. Says so, and what to do about it. */
export function BetaNote({ measuredHref = "/convert#measured" }: { measuredHref?: string }) {
  return (
    <p className="max-w-2xl text-sm leading-relaxed text-haze-300">
      <span className="mr-2 inline-block rounded-full border border-gold-300/50 px-2.5 py-0.5 text-xs font-semibold text-gold-300">Beta</span>
      Translating existing code is new, and we still find mistakes. Run the result beside your original before you rely on it.{" "}
      <Link href={measuredHref} className="tap text-gold-300 underline decoration-gold-300/40 underline-offset-4 hover:text-gold-200">See what we measured</Link>.
    </p>
  );
}
