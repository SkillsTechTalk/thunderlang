/** A quiz question. `answer` was worked out by the compiler from the lesson's code. */
export interface LearnQuestion { prompt: string; choices: string[]; answer: string; explain: string }

export interface LearnLesson {
  slug: string;
  title: string;
  /** What the lesson teaches, in plain words. */
  idea: string;
  /** A picture to hold in mind. */
  picture: string;
  part: 'read' | 'write';
  /** Write lessons: the programming concept it teaches ("Loops and lists: do something for each item"). */
  concept?: string;
  /** Write lessons: what to type in a terminal to do it yourself, in order. */
  commands?: string[];
  /** Write lessons: what the lesson's program prints, worked out by running it on the Thunder engine. */
  output?: string;
  /** The lesson's code (the first file), or null for lessons with no code. */
  snippet: { language: string; code: string } | null;
  /** Every file the lesson shows (a lesson can show the same rule in several languages). */
  snippets: { language: string; label: string; code: string }[];
  /** The Thunder Text the compiler gives for the lesson's focus, or null. */
  thunderText: string | null;
  questions: LearnQuestion[];
  /** Open questions to think about, with a model answer. */
  reflect: { prompt: string; answer: string }[];
}

export interface LearnThunder {
  schema: 'thunder-learn-v1';
  /** The compiler (and language) version these lessons were built against. */
  languageVersion: string;
  lessons: LearnLesson[];
}

export const LEARN_SCHEMA: 'thunder-learn-v1';
/** Build the tutorial. Throws if any lesson's expected answer disagrees with the compiler. */
export function learnThunder(): LearnThunder;
/** The lesson sources (code, wording, and the checks that work out each answer). */
export const READ_LESSONS: any[];
/** Part 2, write and run: programs whose answers are worked out by running them (no Python needed). */
export const WRITE_LESSONS: any[];

/** One form of the language: a short program, what it prints, and the same program in Python. */
export interface SyntaxForm {
  id: string;
  title: string;
  /** A complete Thunder program that shows the form. */
  thunder: string;
  /** The same program in Python. */
  python: string;
  /** What the Thunder program prints, worked out by running it on the Thunder engine ("PASS …" lines for a test). */
  prints: string;
  /** What the Python prints, when it differs from Thunder (Python's True, or a float such as 107.0). */
  pythonPrints?: string;
  /** A short note on the form, in plain words. */
  note?: string;
  /** The tutorial chapter that teaches it (thunderlang.dev/learn/<learn>). */
  learn?: string;
  /** A module of the in-depth algorithms course where it does real work (its readable address). */
  dsa?: string;
  /** The example is a Test block: `prints` is what thunder test reports. */
  test?: true;
}
export interface SyntaxSection {
  id: string;
  title: string;
  /** fundamentals: the first course; in-depth: the forms algorithms lean on. */
  level: 'fundamentals' | 'in-depth';
  idea: string;
  forms: SyntaxForm[];
}
export interface ThunderSyntax {
  schema: 'thunder-syntax-v1';
  /** The compiler (and language) version the sheet was checked against. */
  languageVersion: string;
  sections: SyntaxSection[];
}
export const SYNTAX_SCHEMA: 'thunder-syntax-v1';
/** Build the syntax sheet. Throws if any example does not print what the sheet says. */
export function thunderSyntax(): ThunderSyntax;
