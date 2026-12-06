import { DEFAULT_TIMEZONE } from '../time/current-time';
import type { SystemConfig } from './schema';
import { SYSTEM_CONFIG_VERSION } from './schema';

export const DEFAULT_CONFIG_PATHS = ['config/system.yaml', 'config.yaml'] as const;

export const DEFAULT_DEBOUNCE_MS = 400;
export const DEFAULT_MAX_HISTORY_MESSAGES = 20;
export const DEFAULT_HITL_TTL_SECONDS = 3600;

/** Used when no configuration document is found at the default locations. */
export const DEFAULT_SYSTEM_CONFIG: SystemConfig = {
  version: SYSTEM_CONFIG_VERSION,
  gateway: {
    debounceMs: DEFAULT_DEBOUNCE_MS,
    maxHistoryMessages: DEFAULT_MAX_HISTORY_MESSAGES,
    timezone: DEFAULT_TIMEZONE,
    hitlTtlSeconds: DEFAULT_HITL_TTL_SECONDS,
    ocr: { enabled: false, languages: ['eng', 'fra'] },
    language: { defaultLocale: 'en' },
  },
  mastra: {
    defaultAgent: 'assistant-general',
    mcpServers: [],
    agents: [
      {
        id: 'assistant-general',
        type: 'mastra-local',
        name: 'Assistant Général',
        model: 'mistral/mistral-small-latest',
        allowedRoles: [],
        mcpServers: [],
        a2aPeers: [],
        subAgents: [],
        hitlTools: [],
      },
    ],
  },
};
