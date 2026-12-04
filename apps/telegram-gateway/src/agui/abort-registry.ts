interface Entry {
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

/** Tracks the active run per thread and enforces the run max duration. */
export class AbortRegistry {
  private readonly entries = new Map<string, Entry>();

  register(threadId: string, maxDurationMs: number): AbortController {
    this.release(threadId);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('run-timeout')), maxDurationMs);
    timer.unref?.();
    this.entries.set(threadId, { controller, timer });
    return controller;
  }

  abort(threadId: string): boolean {
    const entry = this.entries.get(threadId);
    if (!entry) return false;
    entry.controller.abort(new Error('user-stop'));
    return true;
  }

  release(threadId: string): void {
    const entry = this.entries.get(threadId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.entries.delete(threadId);
  }

  has(threadId: string): boolean {
    return this.entries.has(threadId);
  }
}
