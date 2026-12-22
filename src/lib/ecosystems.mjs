// Each card gives a runnable program. The examples and supported targets are checked in site-facts.test.mjs.
export const ECOSYSTEMS = [
  {
    name: "Python", target: "python", libraries: "Count the ways to order five items", setup: "Python module",
    example: "Use math as math", call: "Say math.factorial(5)", output: "120", needs: "Python 3",
  },
  {
    name: "TypeScript", target: "typescript", libraries: "Check whether a date falls on a weekend", setup: "npm",
    example: 'Use "date-fns" from npm as dates', call: 'Say dates.isWeekend(date "2026-11-28")', output: "yes",
    needs: "Node.js 22.6 or newer", install: "npm install date-fns",
  },
  {
    name: "C# / .NET", target: "csharp", libraries: "Write a number in words with Humanizer", setup: "NuGet",
    example: 'Use "Humanizer.NumberToWordsExtension" from NuGet "Humanizer.Core" version "2.14.1" as words',
    call: "Say words.ToWords(42)", output: "forty-two", needs: ".NET SDK 8 or newer",
  },
  {
    name: "Java", target: "java", libraries: "Reverse a word with Apache Commons Lang", setup: "Maven", needs: "JDK 17 or newer and Maven",
    example: 'Use "org.apache.commons.lang3.StringUtils" from Maven "org.apache.commons:commons-lang3" version "3.20.0" as words',
    call: 'Say words.reverse("stressed")',
    output: "desserts",
  },
  {
    name: "Go", target: "go", libraries: "Check a file path with doublestar", setup: "Go module", needs: "Go 1.21 or newer",
    example: 'Use "github.com/bmatcuk/doublestar/v4" from Go version "v4.10.0" as paths',
    call: 'Say paths.Match("**/*.go", "src/main.go")',
    output: "yes",
  },
  {
    name: "Rust", target: "rust", libraries: "Count the edits between two words with strsim", setup: "Rust crate", needs: "Rust and Cargo",
    example: 'Use "strsim" from crates version "0.11.1" as words',
    call: 'Say words.levenshtein("cat", "coat")',
    output: "1",
  },
];
