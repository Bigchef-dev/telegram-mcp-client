import type { ClientToolResult } from '@shared/contracts/run-trace';
import type { RedisLike } from '../session/redis-core-session-store';

const TTL_SECONDS = 86_400;

export interface ClientToolDedupeStore {
  get(toolCallId: string): Promise<ClientToolResult | null>;
  set(toolCallId: string, result: ClientToolResult): Promise<void>;
}

type RedisDedupe = Pick<RedisLike, 'get' | 'set'>;

/** Cross-restart exactly-once guard for native client tools. */
export class RedisClientToolDedupe implements ClientToolDedupeStore {
  constructor(private readonly redis: RedisDedupe) {}

  private key(toolCallId: string): string {
    return `client-tool:${toolCallId}:done`;
  }

  async get(toolCallId: string): Promise<ClientToolResult | null> {
    const raw = await this.redis.get(this.key(toolCallId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as ClientToolResult;
    } catch {
      return null;
    }
  }

  async set(toolCallId: string, result: ClientToolResult): Promise<void> {
    await this.redis.set(this.key(toolCallId), JSON.stringify(result), 'EX', TTL_SECONDS);
  }
}
