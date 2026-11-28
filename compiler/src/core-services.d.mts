// Types for core-services.mjs: a Thunder Core program's endpoints and calls, for Thunder Trace.
export interface CoreRoute { method: string; path: string; segs: string[]; member: string; label: string; file: string; line: number; lines: [number, number]; reach: Array<{ file: string; lines: [number, number]; subject: string }> }
export interface CoreRequest { method: string; path: string; segs: string[]; base: string; member: string; label: string; file: string; line: number; lines: [number, number] }
export function coreServiceFacts(files: Array<{ path: string; source: string }>): { routes: CoreRoute[]; requests: CoreRequest[]; unknown: Array<{ member: string; label: string; file: string; line: number; call: string; why: string }>; files: number };
