import type { ConfigSource } from './errors';
import { assertSecretReferences } from './secret-references';
import type { SystemConfig } from './schema';

/** Compatibility wrapper: bot tokens are secret slots (validated before interpolation). */
export function assertTelegramBotTokenReferences(raw: unknown, source: ConfigSource): void {
  assertSecretReferences(raw, source);
}

/** A Telegram bot declared by the document. `agentId` is null for the default bot. */
export interface BotBinding {
  agentId: string | null;
  agentName: string;
  botToken: string;
  dedicated: boolean;
}

export interface BotBindings {
  /** The shared bot that routes to the agent the user selected. */
  default: BotBinding | null;
  /** Bots locked to a single agent. */
  dedicated: BotBinding[];
}

/** Default bot plus per-agent overrides, in declaration order (FR-027). */
export function listBots(config: SystemConfig): BotBindings {
  const dedicated = config.mastra.agents.flatMap((agent) =>
    agent.telegram
      ? [
          {
            agentId: agent.id,
            agentName: agent.name,
            botToken: agent.telegram.botToken,
            dedicated: true,
          } satisfies BotBinding,
        ]
      : [],
  );
  const defaultToken = config.gateway.botToken;
  const shared = dedicated.find((binding) => binding.botToken === defaultToken);
  // Uniqueness is enforced at validation time; this guard only protects bad input.
  const defaultBinding: BotBinding | null =
    defaultToken && !shared
      ? { agentId: null, agentName: 'default', botToken: defaultToken, dedicated: false }
      : null;
  return { default: defaultBinding, dedicated };
}

/** Backward-compatible view: every agent-bound bot. */
export function listAgentBots(config: SystemConfig): BotBinding[] {
  return listBots(config).dedicated;
}
