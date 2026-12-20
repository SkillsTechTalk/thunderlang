export type AmountRead = { ok: true; value: number; cents?: number } | { ok: false; why: string };
export function readAmount(text: string, options?: { money?: boolean }): AmountRead;
