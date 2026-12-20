// The languages Thunder reads, counted once. Every page that names them or says how many takes it from here,
// so the number and the list can't drift apart. Nothing from the compiler is loaded: a test
// (read-languages.test.mjs) holds this list to the compiler's own (READ_LANGUAGES in compiler/src/read.mjs).

/** Programming languages Thunder reads, in the order pages list them: [key, name]. */
export const READ_PROGRAMMING_NAMES = [
  ["python", "Python"], ["typescript", "TypeScript"], ["javascript", "JavaScript"], ["java", "Java"], ["csharp", "C#"], ["go", "Go"],
  ["rust", "Rust"], ["rattle", "Rattle"], ["kotlin", "Kotlin"], ["php", "PHP"], ["ruby", "Ruby"], ["swift", "Swift"],
  ["c", "C"], ["cpp", "C++"], ["sql", "SQL"], ["r", "R"], ["shell", "Shell"], ["powershell", "PowerShell"],
];

/** Infrastructure and delivery files Thunder reads: [key, name]. */
export const READ_INFRA_NAMES = [
  ["dockerfile", "Dockerfile"], ["github-actions", "GitHub Actions"], ["terraform", "Terraform"], ["bicep", "Bicep"],
  ["kubernetes", "Kubernetes"], ["docker-compose", "Docker Compose"],
];

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];

/** How many programming languages Thunder reads: the number, and the number as a word. */
export const READ_COUNT = READ_PROGRAMMING_NAMES.length;
export const READ_COUNT_WORD = WORDS[READ_COUNT] ?? String(READ_COUNT);

const NAMES = Object.fromEntries([...READ_PROGRAMMING_NAMES, ...READ_INFRA_NAMES]);
/** A language's name as people write it ("C#" for csharp); the key itself when it is not one Thunder reads. */
export const readLanguageName = (key) => NAMES[key] ?? key;

/** "Python, TypeScript, …, and PowerShell": every programming language, or only the keys given. */
export function readLanguageList(last = "and", keys = READ_PROGRAMMING_NAMES.map(([k]) => k)) {
  const names = keys.map(readLanguageName);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")}, ${last} ${names[names.length - 1]}` : names.join("");
}
