import type { RedisLike } from './redis-core-session-store';

export interface AgentSelectionStore {
  get(threadId: string): Promise<string | null>;
  set(threadId: string, agentId: string, userId: string): Promise<void>;
  clear(threadId: string): Promise<void>;
}

/** Per-conversation agent choice (dynamic state; never in the document). */
export class RedisAgentSelectionStore implements AgentSelectionStore {
  constructor(private readonly redis: Pick<RedisLike, 'set' | 'get' | 'del'>) {}

  private key(threadId: string): string {
    return `thread:${threadId}:agent`;
  }

  async get(threadId: string): Promise<string | null> {
    const raw = await this.redis.get(this.key(threadId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { agentId?: unknown };
      return typeof parsed.agentId === 'string' ? parsed.agentId : null;
    } catch {
      return null;
    }
  }

  async set(threadId: string, agentId: string, userId: string): Promise<void> {
    await this.redis.set(
      this.key(threadId),
      JSON.stringify({ agentId, selectedAt: new Date().toISOString(), selectedBy: userId }),
    );
  }

  async clear(threadId: string): Promise<void> {
    await this.redis.del(this.key(threadId));
  }
}
