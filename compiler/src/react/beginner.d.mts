import type { ComponentType } from 'react';
export const BeginnerTutorial: ComponentType<{ execute: (job: Record<string, unknown>) => Promise<any>; storageKey?: string; onOpenApp?: () => void; appHref?: string }>;
