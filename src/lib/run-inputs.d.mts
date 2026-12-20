export type NotRead = { input: string; typed: string; why: string };
export function runDecision(
  dec: { name: string; inputs?: string[] },
  inputs: Record<string, unknown>,
  ast: unknown,
): { run: Record<string, unknown> } | { decision: string; notRead: NotRead[] };
