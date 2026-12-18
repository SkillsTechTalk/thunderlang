/**
 * How much of a real course Thunder translates whole, and what was run to check it. The method and the same numbers
 * are in docs/core.md ("From other languages"); change both together, with the date.
 */
export const MEASURED_ON = "December 18, 2026";
export const MEASURED = [
  { language: "Python", whole: "381 of 406 solutions", lessons: "71 of 106", checked: "Same answers in 362 of 365 solutions with known answers" },
  { language: "Java", whole: "382 of 406 solutions", lessons: "72 of 106", checked: "Same answers in 361 of 363 solutions with known answers" },
  { language: "TypeScript", whole: null, lessons: "71 of 106", checked: "Same printed output in all 55 that print" },
  { language: "C#", whole: null, lessons: "67 of 106", checked: "Same printed output in all 67" },
] as const;
