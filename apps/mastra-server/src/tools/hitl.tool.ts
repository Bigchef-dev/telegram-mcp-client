import { createTool } from '@mastra/core';
import { z } from 'zod';
import { HitlContextEntrySchema, HitlDeniedError } from '@shared/hitl/protocol';

/** Per-turn bridge between the tool and the SSE stream / registry. */
export interface HitlRuntime {
  requestConfirm(input: {
    prompt: string;
    detail?: string;
    summary?: string;
    context?: Array<{ label: string; value: string }>;
  }): Promise<boolean>;
  requestSelect(input: {
    prompt: string;
    options: string[];
    summary?: string;
    context?: Array<{ label: string; value: string }>;
  }): Promise<string>;
}

const contextSchema = z
  .array(HitlContextEntrySchema)
  .max(6)
  .optional()
  .describe('Structured label/value rows shown in the validation card');

const ConfirmInput = z.object({
  prompt: z.string().min(1).max(500).describe('What the user must confirm'),
  detail: z.string().max(2000).optional().describe('Additional context shown to the user'),
  summary: z.string().min(1).max(200).optional().describe('Short card title'),
  context: contextSchema,
});

const SelectInput = z.object({
  prompt: z.string().min(1).max(500).describe('The question shown to the user'),
  options: z.array(z.string().min(1).max(100)).min(2).max(10).describe('2 to 10 choices'),
  summary: z.string().min(1).max(200).optional().describe('Short card title'),
  context: contextSchema,
});

export const createTelegramConfirmTool = (hitl: HitlRuntime) =>
  createTool({
    id: 'telegram_confirm_action',
    description:
      'Ask the user to approve or reject an action before performing it. Returns { approved }.',
    inputSchema: ConfirmInput,
    execute: async ({ context }) => ({
      approved: await hitl.requestConfirm({
        prompt: context.prompt,
        ...(context.detail ? { detail: context.detail } : {}),
        ...(context.summary ? { summary: context.summary } : {}),
        ...(context.context ? { context: context.context } : {}),
      }),
    }),
  });

export const createTelegramSelectTool = (hitl: HitlRuntime) =>
  createTool({
    id: 'telegram_select_option',
    description: 'Ask the user to pick one option. Returns { value } with the chosen option.',
    inputSchema: SelectInput,
    execute: async ({ context }) => ({
      value: await hitl.requestSelect({
        prompt: context.prompt,
        options: context.options,
        ...(context.summary ? { summary: context.summary } : {}),
        ...(context.context ? { context: context.context } : {}),
      }),
    }),
  });

/**
 * Gates an integration tool behind a mandatory human approval (FR-036).
 * Independent of `hitlTools`: the model can never bypass this wrapper.
 */
export function withApproval<T extends object>(
  tool: T,
  request: (args: unknown) => Promise<boolean>,
): T {
  const original = tool as { execute?: (...args: unknown[]) => unknown };
  if (typeof original.execute !== 'function') return tool;
  return {
    ...tool,
    execute: async (...args: unknown[]) => {
      const approved = await request(args[0]);
      if (!approved) {
        throw new HitlDeniedError('approval', 'The user declined this action');
      }
      return original.execute!.apply(tool, args);
    },
  } as T;
}
