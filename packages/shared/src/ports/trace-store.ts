import type { RunTrace } from '../contracts/run-trace';

export interface TraceStore {
  /** Persist an already-masked RunTrace with retention. */
  save(trace: RunTrace): Promise<void>;
  get(traceId: string): Promise<RunTrace | null>;
  /** Last trace for a thread (default for /inspect). */
  getLast(threadId: string): Promise<RunTrace | null>;
}
