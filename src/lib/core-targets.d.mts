export type CoreTarget = "python" | "typescript" | "csharp" | "java" | "go" | "rust";
export interface TargetRefusal { code: string; line?: number; message: string; hint?: string }
export function targetRefusals(result: { info: unknown }, target: CoreTarget): TargetRefusal[];
