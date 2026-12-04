import { Memory } from '@mastra/memory';
import { LibSQLStore } from '@mastra/libsql';
import { mkdirSync } from 'node:fs';
import { createLogger } from '@shared/logging/logger';

const logger = createLogger('memory-adapter');

const intFromEnv = (key: string, fallback: number): number => {
  const raw = process.env[key];
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};

export interface MemoryStats {
  hasMemory: boolean;
  databaseFile: string;
  isActive: boolean;
}

/**
 * Retained legacy per-conversation memory (LibSQL). Kept alongside the Redis
 * session model: this is the agent's recall store, Redis is the transport view.
 */
export class LibSqlMemoryAdapter {
  private readonly instances = new Map<string, Memory>();
  private readonly lastMessages = intFromEnv('MEMORY_LAST_MESSAGES', 8);

  constructor() {
    // LibSQL cannot create the database file if its directory is missing.
    mkdirSync('data', { recursive: true });
  }

  getMemory(agentName: string): Memory {
    const existing = this.instances.get(agentName);
    if (existing) return existing;

    const memory = new Memory({
      storage: new LibSQLStore({ url: this.getDatabaseFilePath(agentName) }),
      options: {
        lastMessages: this.lastMessages,
        workingMemory: { enabled: process.env.MEMORY_WORKING_MEMORY !== 'false' },
      },
    });
    this.instances.set(agentName, memory);
    logger.info({ agentName }, 'created LibSQL memory instance');
    return memory;
  }

  clear(agentName: string): void {
    this.instances.delete(agentName);
    logger.info({ agentName }, 'cleared LibSQL memory instance');
  }

  getDatabaseFilePath(agentName: string): string {
    return `file:data/${agentName}.db`;
  }

  getStats(agentName: string): MemoryStats {
    const hasMemory = this.instances.has(agentName);
    return { hasMemory, databaseFile: this.getDatabaseFilePath(agentName), isActive: hasMemory };
  }
}
