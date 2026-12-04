import { afterEach, describe, expect, it } from 'vitest';
import { A2ACardError, clearAgentCardCache } from '@shared/a2a/card';
import { A2ARuntime, type RemoteTarget } from '../../src/a2a/runtime';
import { startFakeA2A, type FakeA2A } from '../helpers/fake-a2a';

let peer: FakeA2A | undefined;

afterEach(async () => {
  clearAgentCardCache();
  await peer?.close();
  peer = undefined;
});

const target = (baseUrl: string, keyName = 'PEER_KEY'): RemoteTarget => ({
  id: 'peer',
  agentCardUrl: `${baseUrl}/.well-known/agent-card.json`,
  verifyKeyEnv: keyName,
  timeoutMs: 5000,
  propagateUserJwt: false,
});

describe('A2A runtime', () => {
  it('verifies the card then delegates and records the trace data', async () => {
    peer = await startFakeA2A(() => ({
      kind: 'task',
      id: 't1',
      status: { state: 'completed' },
      artifacts: [{ parts: [{ kind: 'text', text: 'done' }] }],
    }));
    const runtime = new A2ARuntime({ PEER_KEY: peer.publicKeyPem });
    const outcome = await runtime.delegate(target(peer.baseUrl), 'hello', { traceId: 'trace-1' });
    expect(outcome.state).toBe('completed');
    expect(outcome.text).toBe('done');
    expect(outcome.record).toMatchObject({ peerId: 'peer', verifiedCard: true, state: 'completed' });
    expect(peer.calls[0]?.headers['x-trace-id']).toBe('trace-1');
    expect(peer.calls[0]?.params).toMatchObject({
      message: { parts: [{ kind: 'text', text: 'hello' }] },
    });
  });

  it('refuses an unsigned card before sending anything', async () => {
    peer = await startFakeA2A(() => ({}), { sign: false });
    const runtime = new A2ARuntime({ PEER_KEY: peer.publicKeyPem });
    await expect(
      runtime.delegate(target(peer.baseUrl), 'hello', { traceId: 't' }),
    ).rejects.toBeInstanceOf(A2ACardError);
    expect(peer.calls).toHaveLength(0);
  });

  it('surfaces input-required and continues with the task id', async () => {
    peer = await startFakeA2A((message) =>
      message === 'hello'
        ? {
            kind: 'task',
            id: 't1',
            status: {
              state: 'input-required',
              message: { parts: [{ kind: 'text', text: 'Which environment?' }] },
            },
          }
        : {
            kind: 'task',
            id: 't1',
            status: { state: 'completed' },
            artifacts: [{ parts: [{ kind: 'text', text: 'staging' }] }],
          },
    );
    const runtime = new A2ARuntime({ PEER_KEY: peer.publicKeyPem });
    const first = await runtime.delegate(target(peer.baseUrl), 'hello', { traceId: 't' });
    expect(first.state).toBe('input-required');
    expect(first.taskId).toBe('t1');
    expect(first.text).toBe('Which environment?');

    const second = await runtime.delegate(target(peer.baseUrl), 'staging', {
      traceId: 't',
      taskId: first.taskId,
    });
    expect(second.state).toBe('completed');
    expect(second.text).toBe('staging');
  });

  it('fails closed when the key is missing', async () => {
    peer = await startFakeA2A(() => ({}));
    const runtime = new A2ARuntime({});
    await expect(
      runtime.delegate(target(peer.baseUrl), 'hello', { traceId: 't' }),
    ).rejects.toMatchObject({ code: 'no-verification-key' });
  });
});
