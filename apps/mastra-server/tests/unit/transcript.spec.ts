import { MessageList } from '@mastra/core/agent';
import { describe, expect, it } from 'vitest';
import { hasToolResults, toMastraMessages } from '../../src/agents/transcript';

const transcript = [
  { id: 'u1', role: 'user', content: 'attache un bouton' },
  {
    id: 'a1',
    role: 'assistant',
    content: '',
    toolCalls: [{ id: 'c1', name: 'telegram_attach_url_button', args: { label: 'X', url: 'https://e.com' } }],
  },
  {
    id: 't1',
    role: 'tool',
    content: JSON.stringify({ toolCallId: 'c1', status: 'attached', telegramMessageId: 42 }),
    toolCallId: 'c1',
    toolName: 'telegram_attach_url_button',
  },
];

describe('Mastra transcript mapping', () => {
  it('emits tool-call and tool-result parts', () => {
    const messages = toMastraMessages(transcript);
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'c1',
          toolName: 'telegram_attach_url_button',
          args: { label: 'X', url: 'https://e.com' },
        },
      ],
    });
    expect(messages[2]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'telegram_attach_url_button',
          result: { toolCallId: 'c1', status: 'attached', telegramMessageId: 42 },
        },
      ],
    });
  });

  it('keeps tool results out of the assistant text seen by the model', () => {
    const list = new MessageList({ threadId: 't', resourceId: 'r' });
    list.add(toMastraMessages(transcript) as never, 'input');
    const converted = list.get.all.aiV5.model();
    const assistant = converted.find((message) => message.role === 'assistant');
    expect(assistant).toBeDefined();
    expect(JSON.stringify(assistant)).not.toContain('telegramMessageId');
    expect(converted.some((message) => message.role === 'tool')).toBe(true);
  });

  it('flags failed tool results and tolerates non-JSON content', () => {
    const messages = toMastraMessages([
      { role: 'tool', content: 'boom', toolCallId: 'c2', toolName: 'x', error: 'failed' },
      { role: 'tool', content: '', toolCallId: 'c3', toolName: 'y' },
    ]);
    expect(messages[0]).toMatchObject({
      content: [{ type: 'tool-result', result: { text: 'boom' }, isError: true }],
    });
    expect(messages[1]).toMatchObject({ content: [{ result: { status: 'done' } }] });
  });

  it('detects whether a transcript carries tool results', () => {
    expect(hasToolResults(transcript)).toBe(true);
    expect(hasToolResults([{ role: 'user', content: 'hi' }])).toBe(false);
  });
});
