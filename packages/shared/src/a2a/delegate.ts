import { randomUUID } from 'node:crypto';

/** Minimal A2A payloads; the transport (A2AClient) is injected by the agent server. */
export interface AgentTextPart {
  kind: 'text';
  text: string;
}

export interface DelegationMessageParams {
  message: {
    kind: 'message';
    messageId: string;
    role: 'user';
    parts: AgentTextPart[];
    taskId?: string;
    contextId?: string;
  };
  configuration: { blocking: boolean };
}

export interface A2ATransport {
  send(params: DelegationMessageParams, options: { timeoutMs: number; signal?: AbortSignal }): Promise<unknown>;
  cancel?(taskId: string, options: { timeoutMs: number }): Promise<unknown>;
}

export interface DelegationResult {
  state: string;
  text: string;
  taskId?: string;
}

export function buildDelegationParams(message: string, taskId?: string): DelegationMessageParams {
  return {
    message: {
      kind: 'message',
      messageId: randomUUID(),
      role: 'user',
      parts: [{ kind: 'text', text: message }],
      ...(taskId ? { taskId } : {}),
    },
    configuration: { blocking: true },
  };
}

const textOfParts = (parts: unknown): string => {
  if (!Array.isArray(parts)) return '';
  return parts
    .flatMap((part) => {
      if (part !== null && typeof part === 'object' && (part as { kind?: unknown }).kind === 'text') {
        const text = (part as { text?: unknown }).text;
        return typeof text === 'string' ? [text] : [];
      }
      return [];
    })
    .join('\n')
    .trim();
};

/** Normalises an A2A `Message` or `Task` result into a delegation outcome. */
export function interpretDelegationResult(result: unknown): DelegationResult {
  if (result === null || typeof result !== 'object') {
    return { state: 'unknown', text: '' };
  }
  const record = result as Record<string, unknown>;

  if (record.kind === 'message') {
    return { state: 'completed', text: textOfParts(record.parts) };
  }

  if (record.kind === 'task') {
    const status = record.status as { state?: unknown; message?: { parts?: unknown } } | undefined;
    const state = typeof status?.state === 'string' ? status.state : 'unknown';
    const statusText = textOfParts(status?.message?.parts);
    const artifactText = Array.isArray(record.artifacts)
      ? record.artifacts
          .flatMap((artifact) =>
            artifact !== null && typeof artifact === 'object'
              ? [textOfParts((artifact as { parts?: unknown }).parts)]
              : [],
          )
          .filter(Boolean)
          .join('\n')
      : '';
    return {
      state,
      text: statusText || artifactText,
      ...(typeof record.id === 'string' ? { taskId: record.id } : {}),
    };
  }

  return { state: 'unknown', text: '' };
}

export interface DelegationInput {
  transport: A2ATransport;
  message: string;
  timeoutMs: number;
  taskId?: string;
  signal?: AbortSignal;
}

export class DelegationError extends Error {
  constructor(
    readonly code: 'a2a-timeout' | 'a2a-unreachable',
    message: string,
  ) {
    super(message);
    this.name = 'DelegationError';
  }
}

/** Sends one delegation and returns the (possibly unfinished) outcome. */
export async function delegate(input: DelegationInput): Promise<DelegationResult> {
  const params = buildDelegationParams(input.message, input.taskId);
  try {
    const result = await input.transport.send(params, {
      timeoutMs: input.timeoutMs,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    return interpretDelegationResult(result);
  } catch {
    const aborted = input.signal?.aborted ?? false;
    if (!aborted) {
      await input.transport.cancel?.(params.message.taskId ?? '', { timeoutMs: input.timeoutMs }).catch(
        () => undefined,
      );
    }
    throw new DelegationError(
      aborted ? 'a2a-timeout' : 'a2a-unreachable',
      aborted ? 'delegation timed out' : 'remote agent could not be reached',
    );
  }
}

/** Extracts the options a remote agent task offers for a human decision, when any. */
export function optionsFromTaskMessage(text: string): string[] | undefined {
  const options = text
    .split('\n')
    .map((line) => line.replace(/^\s*(\d+[.)]\s*|[-*]\s*)/, '').trim())
    .filter((line) => line.length > 0 && line.length <= 60);
  return options.length >= 2 && options.length <= 10 ? options : undefined;
}
