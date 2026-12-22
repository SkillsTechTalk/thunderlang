// Can a Thunder Core program be written in this language? The same checks `thunder build --target …` makes before it
// writes anything: a Python module, an npm package, a .NET type, saved data, or HTTP that a language does not have is
// refused with the reason, never written as code that does something else. Pure, for the browser.
import { libraryRefusals, versionConflicts } from "../../compiler/src/core/libraries.mjs";
import { diag } from "../../compiler/src/core/diagnostics.mjs";
import { pythonOnlyUses, npmRefusals, dotnetRefusals, httpRefusals, storeRefusals } from "../../compiler/src/core/target-typescript.mjs";

const LABEL = { python: "Python", typescript: "TypeScript", csharp: "C#", java: "Java", go: "Go", rust: "Rust" };
const NO_NPM = new Set(["python", "csharp", "java", "go", "rust"]);
const NO_DOTNET = new Set(["python", "typescript", "java", "go", "rust"]);
const NO_STORE = new Set(["csharp", "java", "rust"]);
const NO_HTTP = new Set(["csharp", "java", "go", "rust"]);

/** What stops a compiled program ({ info }) from being written in `target`: diagnostics, none when it can be. */
export function targetRefusals(result, target) {
  const { info } = result;
  const name = LABEL[target];
  return [
    // A Java, Maven, Go, or Rust library belongs to its own language (TC412); two versions of one package, TC413.
    ...libraryRefusals(info, target, name), ...versionConflicts([result], target).map((c) => c.d),
    ...(target === "python" ? [] : pythonOnlyUses(info).map((u) => diag("TC405", u.line,
      `"${u.module}" is a Python module, and this program is compiled to ${name}, which cannot use it.`,
      "Use Python to use Python modules. Thunder never swaps in a different library."))),
    ...(NO_NPM.has(target) ? npmRefusals(info, name, diag) : []),
    ...(NO_DOTNET.has(target) ? dotnetRefusals(info, name, diag) : []),
    ...(NO_STORE.has(target) ? storeRefusals(info, name, diag) : []),
    ...(NO_HTTP.has(target) ? httpRefusals(info, name, diag) : []),
  ];
}
