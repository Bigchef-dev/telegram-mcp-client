import { randomUUID } from 'node:crypto';
import { fetchVerifiedAgentCard } from '@shared/a2a/card';
import { delegate, DelegationError, type A2ATransport, type DelegationResult } from '@shared/a2a/delegate';
import type { A2aRecord } from '@shared/contracts/run-trace';

export interface RemoteTarget {
  id: string;
  agentCardUrl: string;
  verifyKeyEnv: string;
  timeoutMs: number;
  propagateUserJwt: boolean;
}

export interface DelegationContext {
  traceId: string;
  token?: string;
  taskId?: string;
  signal?: AbortSignal;
}

export interface DelegationOutcome extends DelegationResult {
  record: A2aRecord;
}

const rpc = async (
  serviceUrl: string,
  method: string,
  params: unknown,
  headers: Record<string, string>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  fetchImpl: typeof fetch,
): Promise<unknown> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = (): void => controller.abort();
  signal?.addEventListener('abort', forwardAbort);
  try {
    const response = await fetchImpl(serviceUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method, params }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`A2A responded with ${response.status}`);
    const body = (await response.json()) as {
      result?: unknown;
      error?: { message?: unknown };
    };
    if (body.error) {
      throw new Error(typeof body.error.message === 'string' ? body.error.message : 'A2A error');
    }
    return body.result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
};

const createTransport = (
  serviceUrl: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): A2ATransport => ({
  send: (params, options) =>
    rpc(serviceUrl, 'message/send', params, headers, options.timeoutMs, options.signal, fetchImpl),
  cancel: (taskId, options) =>
    rpc(serviceUrl, 'tasks/cancel', { id: taskId }, headers, options.timeoutMs, undefined, fetchImpl),
});

/**
 * A2A delegation: verifies the signed agent card before every call, then speaks
 * JSON-RPC to the service endpoint declared by that card. Fail closed.
 */
export class A2ARuntime {
  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async delegate(
    target: RemoteTarget,
    message: string,
    context: DelegationContext,
  ): Promise<DelegationOutcome> {
    const startedAt = new Date().toISOString();
    const card = await fetchVerifiedAgentCard({
      url: target.agentCardUrl,
      keyEnvName: target.verifyKeyEnv,
      env: this.env,
      fetchImpl: this.fetchImpl,
    });

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'X-Trace-Id': context.traceId,
    };
    if (target.propagateUserJwt && context.token) {
      headers.Authorization = `Bearer ${context.token}`;
    }

    try {
      const result = await delegate({
        transport: createTransport(card.serviceUrl, headers, this.fetchImpl),
        message,
        timeoutMs: target.timeoutMs,
        ...(context.taskId ? { taskId: context.taskId } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
      return {
        ...result,
        record: {
          peerId: target.id,
          ...(result.taskId ? { taskId: result.taskId } : {}),
          state: result.state,
          startedAt,
          endedAt: new Date().toISOString(),
          verifiedCard: true,
        },
      };
    } catch (error) {
      const state = error instanceof DelegationError ? error.code : 'a2a-unreachable';
      return {
        state,
        text: '',
        record: {
          peerId: target.id,
          state,
          startedAt,
          endedAt: new Date().toISOString(),
          verifiedCard: true,
        },
      };
    }
  }
}
