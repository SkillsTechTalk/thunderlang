export type WorkshopRun = Promise<any> & { cancel(): void };
export function createWorkshopExecutor(makeWorker: () => Worker, timeout?: number): (job: Record<string, unknown>) => WorkshopRun;
