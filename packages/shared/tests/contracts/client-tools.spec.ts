import { describe, expect, it } from 'vitest';
import {
  CLIENT_AGUI_TOOLS,
  CLIENT_TOOL_DEFINITIONS,
  PendingClientToolSchema,
  clientToolDefinition,
  clientToolsForAgent,
} from '../../src/contracts/client-tools';

describe('client tool catalogue', () => {
  it('exposes a closed catalogue with native and HITL modes', () => {
    expect(CLIENT_TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      'telegram_send',
      'telegram_send_poll',
      'telegram_attach_url_button',
      'telegram_confirm_action',
      'telegram_select_option',
    ]);
    expect(clientToolDefinition('telegram_send')?.mode).toBe('client');
    expect(clientToolDefinition('telegram_confirm_action')?.mode).toBe('server-suspend');
  });

  it('filters AG-UI tools by declared HITL tools', () => {
    expect(clientToolsForAgent([]).map((tool) => tool.name)).toEqual([
      'telegram_send',
      'telegram_send_poll',
      'telegram_attach_url_button',
    ]);
    expect(clientToolsForAgent(['telegram_confirm_action']).map((tool) => tool.name)).toContain(
      'telegram_confirm_action',
    );
    expect(CLIENT_AGUI_TOOLS).toHaveLength(5);
  });

  it('validates the pending client tool event payload', () => {
    const parsed = PendingClientToolSchema.parse({
      toolCallId: 'call-1',
      name: 'telegram_send_poll',
      arguments: { question: 'Q?', options: [{ text: 'a' }, { text: 'b' }] },
      threadId: '1:2',
      agentId: 'agent-a',
      runId: 'run-1',
    });
    expect(parsed.sequence).toBe(0);
    expect(() => PendingClientToolSchema.parse({ toolCallId: 'x' })).toThrow();
  });
});
