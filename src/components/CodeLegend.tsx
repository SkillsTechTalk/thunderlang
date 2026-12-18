import { CODE_MEANINGS } from "../../compiler/src/code-meaning.mjs";

export function CodeLegend() {
  return (
    <details className="code-legend mt-4 rounded-xl border border-white/10 px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium text-haze-100">
        What the colors mean
      </summary>
      <p className="mt-3 text-haze-300">
        Color shows a word’s job. The compiler and tests check whether the
        program works.
      </p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        {CODE_MEANINGS.map((m) => (
          <div key={m.id}>
            <dt className="font-medium">
              <code style={{ color: `var(--legend-${m.id}, ${m.color})` }}>{m.example}</code> · {m.label}
            </dt>
            <dd className="mt-1 text-haze-300">{m.meaning}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
