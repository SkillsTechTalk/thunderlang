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
  { name: "Java", target: "java", libraries: "Maven libraries", from: "Maven", example: "", available: false },
  { name: "Go", target: "go", libraries: "Go modules", from: "Go", example: "", available: false },
  { name: "Rust", target: "rust", libraries: "crates", from: "crates", example: "", available: false },
];
