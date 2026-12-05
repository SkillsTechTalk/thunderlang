import Link from "next/link";
const paths = [
  { id: "app", href: "/playground", label: "Working app" },
  { id: "programs", href: "/playground/programs", label: "Small programs" },
  { id: "missions", href: "/playground/missions", label: "Advanced: missions" },
];
export function PlaygroundNav({ current }: { current: string }) {
  return (
    <nav
      aria-label="Playground activities"
      className="mb-7 flex flex-wrap gap-2"
    >
      {paths.map((p) => (
        <Link
          key={p.id}
          href={p.href}
          aria-current={current === p.id ? "page" : undefined}
          className={`rounded-xl border px-4 py-3 text-sm transition active:bg-white/10 ${current === p.id ? "border-gold-300/40 bg-gold-300/10 text-gold-100" : "border-white/12 text-haze-200 hover:border-white/30"}`}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
