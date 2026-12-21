// The home page's "every ecosystem" cards: whose libraries a Thunder program can use today, and whose it can't yet.
// A test (site-facts.test.mjs) compiles each example for its target and checks that the compiler refuses the rest,
// so a card can't name a library source before it works.

/**
 * One card per language Thunder compiles to. `available` cards show the line that brings a library in;
 * the others are labeled as not available yet. `from` is the word after "from" in a Use line.
 */
export const ECOSYSTEMS = [
  { name: "Python", target: "python", libraries: "Python modules", from: "Python", example: "Use csv as csv", available: true },
  { name: "TypeScript", target: "typescript", libraries: "npm packages", from: "npm", example: 'Use "date-fns" from npm as dates', available: true },
  { name: ".NET", target: "csharp", libraries: ".NET types and NuGet packages", from: ".NET", example: 'Use "System.IO.Path" from .NET as paths', available: true },
  { name: "Java", target: "java", libraries: "Maven libraries", from: "Maven", example: 'Use "org.apache.commons.lang3.StringUtils" from Maven "org.apache.commons:commons-lang3" version "3.20.0" as words', available: true },
  { name: "Go", target: "go", libraries: "Go modules", from: "Go", example: 'Use "github.com/bmatcuk/doublestar/v4" from Go version "v4.10.0" as paths', available: true },
  { name: "Rust", target: "rust", libraries: "crates", from: "crates", example: 'Use "strsim" from crates version "0.11.1" as words', available: true },
];
