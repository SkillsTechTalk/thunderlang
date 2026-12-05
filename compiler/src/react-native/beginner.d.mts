import type { ComponentType } from 'react';
export interface NativeBeginnerTheme {
  text: string; muted: string; accent: string; control: string; selected: string;
  border: string; primary: string; primaryText: string; editor: string;
  editorText: string; warning: string;
  /** Color for each meaning in the legend (action, name, value, text, decision, kind, note). Set these with a light editor background. */
  tokens: Record<string, string>;
}
export const NativeBeginnerTutorial: ComponentType<{
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<unknown> };
  storageKey?: string;
  theme?: Partial<Omit<NativeBeginnerTheme, 'tokens'>> & { tokens?: Record<string, string> };
  onOpenApp(): Promise<unknown>;
}>;
