import { describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import type { AgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { createStopCommand } from '../../src/commands/stop';
import { handleTextMessage } from '../../src/ingress/message.handler';
import { FakeSender, MemSessionStore, MemTraceStore, testAgentTarget, testConfig } from '../helpers';
import { enT } from '../helpers';

const textAgui = (): AgUiClient => ({
  async *stream() {
    yield { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'ok' } as never;
  },
});

describe('stale lock recovery', () => {
  it('clears an orphaned lock when no local run owns it', async () => {
    const session = new MemSessionStore();
    expect(await session.acquireLock('1:2')).toBe(true);

    const config = testConfig('http://127.0.0.1:1/run');
    await handleTextMessage(
      {
        session,
        traces: new MemTraceStore(),
        resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
        agui: textAgui(),
        sender: new FakeSender(),
        aborts: new AbortRegistry(),
        config,
      },
      { chatId: '1', userId: '2', isText: true, text: 'hello', reply: async () => undefined },
    );

    expect(await session.acquireLock('1:2')).toBe(true);
  });

  it('/stop force-releases the lock even without an active controller', async () => {
    const session = new MemSessionStore();
    expect(await session.acquireLock('1:2')).toBe(true);

    const replies: string[] = [];
    await createStopCommand({ aborts: new AbortRegistry(), session })({
      chatId: '1',
      userId: '2',
      args: [],
      locale: 'en',
      t: enT,
      reply: async (t) => {
        replies.push(t);
      },
      sendJsonFile: async () => undefined,
    });

    expect(replies[0]).toContain('Cleared any stale lock');
    expect(await session.acquireLock('1:2')).toBe(true);
  });
});
