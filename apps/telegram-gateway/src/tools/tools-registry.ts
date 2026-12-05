import { clientToolDefinition, type PendingClientTool } from '@shared/contracts/client-tools';
import { OutboundMessageInstructionSchema, PollPayloadSchema } from '@shared/contracts/telegram-outbound';
import type { ClientToolResult } from '@shared/contracts/run-trace';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import type { Sender } from '../egress/sender';
import { UrlButtonQueue } from './url-button';
import type { ClientToolDedupeStore } from './client-tool-dedupe';
import type { OutboundGuardrails } from '../outbound/guardrails';

export interface ClientToolTurn {
  traceId: string;
  threadId: string;
  chatId: string;
  agentId: string;
}

export interface ClientToolRegistryDeps {
  dispatcher: OutboundDispatcher;
  sender: Sender;
  getMessageId: () => number | null;
  dedupe?: ClientToolDedupeStore;
  guardrails?: OutboundGuardrails;
  /** Reports the keyboard so the renderer keeps it across text edits. */
  onReplyMarkup?: (markup: Record<string, unknown>) => void;
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Executes the closed native-send catalogue exactly once per toolCallId. */
export class ClientToolRegistry {
  private readonly results = new Map<string, ClientToolResult>();
  private readonly buttons = new UrlButtonQueue();

  constructor(private readonly deps: ClientToolRegistryDeps) {}

  async execute(call: PendingClientTool, turn: ClientToolTurn): Promise<ClientToolResult> {
    const stored = await this.deps.dedupe?.get(call.toolCallId).catch(() => null);
    const previous = this.results.get(call.toolCallId) ?? stored;
    if (previous) {
      this.results.set(call.toolCallId, previous);
      return previous;
    }
    const startedAt = new Date().toISOString();
    const definition = clientToolDefinition(call.name);
    if (!definition || definition.mode !== 'client') {
      const result: ClientToolResult = {
        toolCallId: call.toolCallId,
        name: call.name,
        status: 'rejected',
        errorCode: 'unknown-client-tool',
        startedAt,
        endedAt: new Date().toISOString(),
      };
      await this.record(call.toolCallId, result);
      return result;
    }
    try {
      const parsed = definition.inputSchema.safeParse(call.arguments);
      if (!parsed.success) {
        const result: ClientToolResult = {
          toolCallId: call.toolCallId,
          name: call.name,
          status: 'rejected',
          errorCode: `invalid arguments: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`,
          startedAt,
          endedAt: new Date().toISOString(),
        };
        await this.record(call.toolCallId, result);
        return result;
      }
      let result: ClientToolResult;
      if (call.name === 'telegram_attach_url_button') {
        result = await this.attachUrlButton(call, parsed.data as { label: string; url: string }, turn);
      } else if (call.name === 'telegram_send_poll') {
        result = await this.sendPoll(call, parsed.data, turn);
      } else {
        result = await this.sendGeneric(call, parsed.data as { kind: string; payload: Record<string, unknown> }, turn);
      }
      await this.record(call.toolCallId, result);
      return result;
    } catch (error) {
      const result: ClientToolResult = {
        toolCallId: call.toolCallId,
        name: call.name,
        status: 'failed',
        errorCode: errorText(error),
        startedAt,
        endedAt: new Date().toISOString(),
      };
      await this.record(call.toolCallId, result);
      return result;
    }
  }

  private async record(toolCallId: string, result: ClientToolResult): Promise<void> {
    this.results.set(toolCallId, result);
    await this.deps.dedupe?.set(toolCallId, result).catch(() => undefined);
  }

  private async sendPoll(
    call: PendingClientTool,
    poll: unknown,
    turn: ClientToolTurn,
  ): Promise<ClientToolResult> {
    const parsed = PollPayloadSchema.safeParse(poll);
    if (!parsed.success) {
      return this.rejected(call, `invalid poll: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    }
    const instruction = OutboundMessageInstructionSchema.parse({
      kind: 'poll',
      poll: parsed.data,
      instructionId: call.toolCallId,
      traceId: turn.traceId,
      threadId: turn.threadId,
    });
    return this.dispatch(call, instruction, turn);
  }

  private async sendGeneric(
    call: PendingClientTool,
    input: { kind: string; payload: Record<string, unknown> },
    turn: ClientToolTurn,
  ): Promise<ClientToolResult> {
    const instruction = OutboundMessageInstructionSchema.parse({
      ...input.payload,
      kind: input.kind,
      instructionId: call.toolCallId,
      traceId: turn.traceId,
      threadId: turn.threadId,
    });
    return this.dispatch(call, instruction, turn);
  }

  private async dispatch(
    call: PendingClientTool,
    instruction: import('@shared/contracts/telegram-outbound').OutboundMessageInstruction,
    turn: ClientToolTurn,
  ): Promise<ClientToolResult> {
    const decision = this.deps.guardrails?.check(instruction);
    if (decision && !decision.ok) {
      return this.rejected(call, decision.reason);
    }
    this.deps.guardrails?.markAccepted(instruction.instructionId);
    const startedAt = new Date().toISOString();
    const result = await this.deps.dispatcher.dispatch(instruction, {
      threadId: turn.threadId,
      chatId: turn.chatId,
    });
    return {
      toolCallId: call.toolCallId,
      name: call.name,
      status: result.status,
      arguments: call.arguments,
      startedAt,
      endedAt: new Date().toISOString(),
      ...(result.telegramMessageId !== undefined ? { telegramMessageId: result.telegramMessageId } : {}),
      ...(result.pollId !== undefined ? { pollId: result.pollId } : {}),
      ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
    };
  }

  private async attachUrlButton(
    call: PendingClientTool,
    input: { label: string; url: string },
    turn: ClientToolTurn,
  ): Promise<ClientToolResult> {
    if (!this.deps.sender.editMessageReplyMarkup) {
      return this.rejected(call, 'URL buttons are not supported by this sender');
    }
    this.buttons.push(input);
    const markup = this.buttons.markup();
    if (markup) this.deps.onReplyMarkup?.(markup);
    const messageId = this.deps.getMessageId();
    if (messageId === null) {
      return {
        toolCallId: call.toolCallId,
        name: call.name,
        status: 'attached',
        arguments: call.arguments,
        errorCode: 'queued-until-message-exists',
      };
    }
    await this.flushButtons(turn.chatId, messageId);
    return {
      toolCallId: call.toolCallId,
      name: call.name,
      status: 'attached',
      arguments: call.arguments,
      telegramMessageId: messageId,
    };
  }

  async flushButtons(chatId: string, messageId: number): Promise<void> {
    await this.buttons.flush(this.deps.sender, chatId, messageId);
  }

  private rejected(call: PendingClientTool, errorCode: string): ClientToolResult {
    return {
      toolCallId: call.toolCallId,
      name: call.name,
      status: 'rejected',
      errorCode,
      arguments: call.arguments,
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
    };
  }
}
