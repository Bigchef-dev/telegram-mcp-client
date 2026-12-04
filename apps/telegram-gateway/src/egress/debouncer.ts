/** Coalescing trailing debouncer with an optional maximum wait. */
export class Debouncer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstScheduledAt = 0;
  private running = false;

  constructor(
    private readonly intervalMs: number,
    private readonly fn: () => void | Promise<void>,
    private readonly maxWaitMs: number = Math.max(intervalMs, 1000),
  ) {}

  schedule(): void {
    const now = Date.now();
    if (this.timer === null) this.firstScheduledAt = now;
    const overdue = now - this.firstScheduledAt >= this.maxWaitMs;
    const delay = overdue ? 0 : this.intervalMs;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.firstScheduledAt = 0;
      void this.run();
    }, delay);
    this.timer.unref?.();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.fn();
    } finally {
      this.running = false;
    }
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.firstScheduledAt = 0;
    await this.run();
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.firstScheduledAt = 0;
  }
}
