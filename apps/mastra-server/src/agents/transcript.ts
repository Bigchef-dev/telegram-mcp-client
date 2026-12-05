export interface TranscriptMessage {
  id?: string;
  role?: string;
  content?: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; args: unknown }>;
  error?: string;
}

const parseToolResult = (content: string | undefined): unknown => {
  if (!content) return { status: 'done' };
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return { text: content };
  }
};

export const hasToolResults = (messages: readonly TranscriptMessage[]): boolean =>
  messages.some((message) => message.role === 'tool');

/**
 * Maps the gateway transcript to AI SDK core messages. Tool results must be
 * `tool-result` parts: a plain string is merged into the assistant message as
 * text by Mastra, and the model then repeats the raw JSON in its answer.
 */
export const toMastraMessages = (
  messages: readonly TranscriptMessage[],
): Array<Record<string, unknown>> =>
  messages.map((message) => {
    if (message.role === 'tool') {
      return {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: message.toolCallId ?? '',
            toolName: message.toolName ?? 'tool',
            result: parseToolResult(message.content),
            ...(message.error ? { isError: true } : {}),
          },
        ],
      };
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: [
          ...(message.content ? [{ type: 'text', text: message.content }] : []),
          ...message.toolCalls.map((call) => ({
            type: 'tool-call',
            toolCallId: call.id,
            toolName: call.name,
            args: call.args,
          })),
        ],
      };
    }
    return { role: message.role ?? 'user', content: message.content ?? '' };
  });
