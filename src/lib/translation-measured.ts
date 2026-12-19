/**
 * How much of a real course Thunder translates whole, and what was run to check it. The method and the same numbers
 * are in docs/core.md ("From other languages"); change both together, with the date.
 */
export const MEASURED_ON = "December 18, 2026";
export const MEASURED = [
  { language: "Python", whole: "382 of 406 solutions", lessons: "75 of 106 (84 with earlier lessons)", checked: "Same answers in 363 of 366 solutions with known answers" },
  { language: "Java", whole: "382 of 406 solutions", lessons: "73 of 106 (81 with earlier lessons)", checked: "Same answers in 361 of 363 solutions with known answers" },
  { language: "TypeScript", whole: null, lessons: "77 of 106 (87 with earlier lessons)", checked: "Same printed output in all 59 that print" },
  { language: "C#", whole: null, lessons: "71 of 106", checked: "Same printed output in all 71" },
] as const;
