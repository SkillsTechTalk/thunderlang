export type Token = {text: string; cls?: string};
export const THUNDER_KEYWORDS: string[];
export const THUNDER_LOGIC: string[];
export function tokenizeLine(line: string): Token[];
export function highlightToHtml(source: string): string;
export function looksLikeThunder(source: string): boolean;
export function thunderCodeRenderer(block: {text: string; lang?: string}): string | false;
