export function rateLimiter(options?: { limit?: number; windowMs?: number; most?: number }): (who: string, now: number) => boolean;
export function whoSent(request: Request): string;
export type SignupStore = { save(key: string, record: Record<string, string>): Promise<"saved" | "kept"> };
export function takeSignup(
  body: Record<string, unknown> | null | undefined,
  options: { who: string; now: number; tooMany: (who: string, now: number) => boolean; store: SignupStore | null },
): Promise<{ status: number; body: { status: string; message?: string } }>;
