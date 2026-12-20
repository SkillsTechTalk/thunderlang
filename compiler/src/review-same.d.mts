/** Does a function answer the same in two versions of its file? null when that can't be settled without a solver. */
export function sameAnswers(path: string, oldSource: string, newSource: string, name: string): { same: true; cases: number; decimals: boolean } | { same: false } | null;
/** The plain kinds a function's first line declares, as a claims file names them. */
export function declaredKinds(source: string, name: string, language: string): Record<string, string>;
