import type { ComponentType } from 'react';
export const AppWorkshop: ComponentType<{ execute: (job: Record<string, unknown>) => Promise<any>; storageKey?: string }>;
