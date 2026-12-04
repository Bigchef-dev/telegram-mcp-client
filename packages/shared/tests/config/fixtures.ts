import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const validConfig = (): Record<string, unknown> => ({
  version: 1,
  gateway: { debounceMs: 400, maxHistoryMessages: 20, timezone: 'Europe/Paris', ocr: { enabled: false } },
  mastra: {
    defaultAgent: 'assistant-general',
    agents: [
      { id: 'assistant-general', name: 'Assistant', model: 'mistral/mistral-small-latest' },
    ],
  },
});

export const agent = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'assistant-general',
  name: 'Assistant',
  model: 'mistral/mistral-small-latest',
  ...overrides,
});

export const writeTempConfig = (content: string): { dir: string; path: string } => {
  const dir = mkdtempSync(join(tmpdir(), 'system-config-'));
  const path = join(dir, 'system.yaml');
  writeFileSync(path, content, 'utf8');
  return { dir, path };
};
