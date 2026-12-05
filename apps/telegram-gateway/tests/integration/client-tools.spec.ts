import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { PendingClientTool } from '@shared/contracts/client-tools';
import type { ClientToolResult } from '@shared/contracts/run-trace';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import { createAgUiClient } from '../../src/agui/client';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { ClientToolRegistry } from '../../src/tools/tools-registry';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';

interface Harness {
  url: string;
  bodies: Array<Record<string, unknown>>;
  close(): Promise<void>;
}

const startAgent = async (): Promise<Harness> => {
  const bodies: Array<Record<string, unknown>> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (bodies.length === 1) {
        const pending: PendingClientTool = {
          toolCallId: 'call-1',
          name: 'telegram_send_poll',
          arguments: { question: 'Q?', options: [{ text: 'a' }, { text: 'b' }] },
          threadId: '1:2',
          agentId: 'agent-a',
          runId: 't1',
          sequence: 0,
        };
        res.write(`data: ${JSON.stringify({ type: 'TOOL_CALL_START', toolCallId: 'call-1', toolCallName: 'telegram_send_poll' })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'CUSTOM', name: 'telegram.client-tool', value: pending })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'RUN_FINISHED', pendingClientTools: [pending] })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Sondage envoyé.' })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'RUN_FINISHED' })}\n\n`);
      }
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/run`,
    bodies,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

let harness: Harness | undefined;
afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

describe('client tool follow-up run', () => {
  it('executes a native poll, sends the tool result back and finalizes the answer', async () => {
    harness = await startAgent();
    const sender = new FakeSender();
    const session = new MemSessionStore();
    const traces = new MemTraceStore();
    const dispatched: unknown[] = [];
    const dispatcher: OutboundDispatcher = {
      async dispatch(instruction) {
        dispatched.push(instruction);
        return { status: 'sent', telegramMessageId: 12, pollId: 'poll-12' };
      },
    };
    const registry = new ClientToolRegistry({ dispatcher, sender, getMessageId: () => 1 });
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    const deps = {
      agui: createAgUiClient(),
      session,
      traces,
      historyDepth: 20,
    };
    let pending: PendingClientTool[] = [];
    const results: ClientToolResult[] = [];
    await runTurn(deps, {
      traceId: 't1',
      threadId: '1:2',
      agentId: 'agent-a',
      agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: harness.url },
      userText: 'fais un sondage',
      deferFinalize: true,
      onPendingClientTools: (tools) => {
        pending = tools;
      },
      clientToolResults: results,
      renderer,
      signal: new AbortController().signal,
    });
    expect(pending).toHaveLength(1);
    const result = await registry.execute(pending[0]!, { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' });
    results.push(result);
    const history = await session.getHistory('1:2', 40);
    const transcript = [
      ...history,
      { id: 'assistant-tool', role: 'assistant' as const, content: '', timestamp: new Date().toISOString(), toolCalls: [{ id: 'call-1', name: 'telegram_send_poll', args: pending[0]!.arguments }] },
      { id: 'tool-1', role: 'tool' as const, content: JSON.stringify(result), timestamp: new Date().toISOString(), toolCallId: 'call-1', toolName: 'telegram_send_poll' },
    ];
    await runTurn(deps, {
      traceId: 't1',
      threadId: '1:2',
      agentId: 'agent-a',
      agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: harness.url },
      userText: 'fais un sondage',
      messages: transcript,
      deferFinalize: true,
      clientToolResults: results,
      renderer,
      signal: new AbortController().signal,
    });
    await renderer.finalize();
    expect(dispatched).toHaveLength(1);
    expect(result).toMatchObject({ status: 'sent', pollId: 'poll-12' });
    const followUpMessages = harness.bodies[1]?.messages as Array<Record<string, unknown>>;
    expect(followUpMessages).toEqual(
      expect.arrayContaining([expect.objectContaining({ role: 'tool', toolCallId: 'call-1' })]),
    );
    for (const message of followUpMessages) {
      expect(message).toHaveProperty('id');
      expect(message).toHaveProperty('role');
      expect(message).not.toHaveProperty('timestamp');
    }
    expect(renderer.getBody()).toContain('Sondage envoyé.');
    const trace = await traces.get('t1');
    expect(trace?.clientTools).toHaveLength(1);
    expect(trace?.clientTools[0]).toMatchObject({ status: 'sent', pollId: 'poll-12' });
  });
});
