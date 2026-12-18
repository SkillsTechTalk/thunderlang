export interface BeginnerLesson { id: string; title: string; idea: string; task: string; source: string; solution: string; expected: string; explanation: string; hint: string; picture: string[]; colors: string[] }
export interface CodeMeaning { id: string; label: string; color: string; example: string; meaning: string; classes: string[] }
export interface FriendlyProblem { line: number | null; code: string | null; message: string; hint: string; excerpt?: string; technical?: string }
export interface BeginnerExample { name: string; value: number; expected: string; actual: string | null; passed: boolean }
export interface BeginnerResult { cases?: BeginnerExample[]; ok: boolean; complete: boolean; output?: string; feedback?: string; tests?: { passed: boolean; output: string; error: string } | null; problem?: FriendlyProblem }
export interface BeginnerDraft { version: number; lessonId: string; drafts: Record<string, string> }
export const BEGINNER_LESSONS: BeginnerLesson[];
export const BEGINNER_VERSION: number;
export const BEGINNER_COPY: { eyebrow: string; title: string; intro: string; count: string; lessonOf(n: number): string; recipe: string; finished: string; openApp: string; footer: string; stopped: string; stoppedHint: string };
export const CODE_MEANINGS: CodeMeaning[];
export const TOKEN_COLORS: Record<string, string>;
export function meaningOf(cls?: string): CodeMeaning | undefined;
export function tokenizeLine(line: string): { text: string; cls?: string }[];
export function friendlyProblem(problem: string | Partial<FriendlyProblem>, source?: string): FriendlyProblem;
export function beginnerJob(job: { lessonId: string; source: string }): BeginnerResult;
export function restoreBeginner(raw: string | null): BeginnerDraft | null;
