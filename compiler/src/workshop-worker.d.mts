export function createWorkshopExecutor(makeWorker: () => Worker, timeout?: number): (job: Record<string, unknown>) => Promise<any>;
