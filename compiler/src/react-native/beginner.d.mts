import type { ComponentType } from 'react';
export interface NativeBeginnerTheme {
  text: string; muted: string; accent: string; control: string; selected: string;
  border: string; primary: string; primaryText: string; editor: string;
  editorText: string; warning: string;
}
export const NativeBeginnerTutorial: ComponentType<{
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<unknown> };
  storageKey?: string;
  theme?: Partial<NativeBeginnerTheme>;
  onOpenApp(): Promise<unknown>;
}>;
