"use client";
import { BeginnerTutorial } from '../../../../compiler/src/react/beginner.mjs';
import { createWorkshopExecutor } from '../../../../compiler/src/workshop-worker.mjs';
const execute = createWorkshopExecutor(() => new Worker(new URL('./tutorial.worker.ts', import.meta.url), { type: 'module' }));
export function Tutorial() { return <BeginnerTutorial execute={execute} />; }
