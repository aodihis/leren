import { createObserver } from "@leren/observability";

export const observer = createObserver();

export const reporters = [observer.evalReporter()].filter((reporter) => reporter !== undefined);

/** Flushes the traces that the observer collected. Call it when all evals have finished. */
export async function closeObserver(): Promise<void> {
  await observer.close();
}
