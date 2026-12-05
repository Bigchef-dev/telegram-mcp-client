export interface StreamFlusherOptions {
  intervalMs: number;
  flush: () => Promise<void>;
  onDeleted?: () => void | Promise<void>;
  onError?: (error: unknown) => void;
}

const isNotModified = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  return /message is not modified/i.test(message);
};

const retryAfterSeconds = (error: unknown): number | undefined => {
  const value = error as {
    error_code?: number;
    parameters?: { retry_after?: number };
    message?: string;
  };
  if (value?.parameters?.retry_after !== undefined) return value.parameters.retry_after;
  if (value?.error_code !== 429 && !/429|too many requests|flood/i.test(String(value?.message ?? ''))) {
    return undefined;
  }
  const match = /retry_after["'\s:]+(\d+)/i.exec(String(value?.message ?? ''));
  return match?.[1] ? Number(match[1]) : 1;
};

const isDeleted = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  return /message to edit not found|message_id_invalid|message not found/i.test(message);
};

/**
 * Coalesces stream edits and serializes them. The newest snapshot always wins;
 * 429, "not modified" and deleted messages are handled without losing deltas.
 */
export class StreamFlusher {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private chain: Promise<void> = Promise.resolve();
  private retryAfterUntil = 0;
  private stopped = false;

  constructor(private readonly opts: StreamFlusherOptions) {}

  schedule(): void {
    if (this.stopped) return;
    this.dirty = true;
    if (this.timer === null) {
      const delay = Math.max(0, this.retryAfterUntil - Date.now());
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.run();
      }, delay > 0 ? delay : this.opts.intervalMs);
      this.timer.unref?.();
    }
  }

  private async run(): Promise<void> {
    if (this.stopped || !this.dirty) return;
    if (Date.now() < this.retryAfterUntil) {
      this.schedule();
      return;
    }
    this.dirty = false;
    this.chain = this.chain.then(async () => {
      try {
        await this.opts.flush();
      } catch (error) {
        if (isNotModified(error)) return;
        const retryAfter = retryAfterSeconds(error);
        if (retryAfter !== undefined) {
          this.retryAfterUntil = Date.now() + retryAfter * 1000;
          this.dirty = true;
          this.schedule();
          return;
        }
        if (isDeleted(error)) {
          await this.opts.onDeleted?.();
          return;
        }
        this.opts.onError?.(error);
      }
    });
    await this.chain;
    if (this.dirty) this.schedule();
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = true;
    await this.run();
    await this.chain;
  }

  async finalize(): Promise<void> {
    await this.flush();
    this.stopped = true;
  }

  cancel(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = false;
  }
}
