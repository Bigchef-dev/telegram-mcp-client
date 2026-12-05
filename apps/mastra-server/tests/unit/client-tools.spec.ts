import { describe, expect, it } from 'vitest';
import { createClientTools, isClientExecutedTool } from '../../src/tools/client-tools';

describe('Mastra client tools', () => {
  it('only registers allowed client-executed tools', () => {
    const tools = createClientTools([
      'telegram_send',
      'telegram_send_poll',
      'telegram_confirm_action',
    ]);
    expect(Object.keys(tools).sort()).toEqual(['telegram_send', 'telegram_send_poll']);
    expect(isClientExecutedTool('telegram_send')).toBe(true);
    expect(isClientExecutedTool('telegram_confirm_action')).toBe(false);
  });
});
