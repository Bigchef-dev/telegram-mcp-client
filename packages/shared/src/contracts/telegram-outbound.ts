import { z } from 'zod';

/** Reference to media the agent wants the gateway to send. */
export const MediaRefSchema = z.object({
  source: z.enum(['file_id', 'url', 'local']),
  value: z.string().min(1),
  kind: z.enum(['photo', 'video', 'document', 'audio']),
});
export type MediaRef = z.infer<typeof MediaRefSchema>;

/** Platform poll capabilities (2–12 options, quiz with correct answer, timing). */
export const PollPayloadSchema = z
  .object({
    question: z.string().min(1).max(300),
    options: z.array(z.string().min(1).max(100)).min(2).max(12),
    type: z.enum(['regular', 'quiz']).default('regular'),
    isAnonymous: z.boolean().default(true),
    allowsMultipleAnswers: z.boolean().default(false),
    correctOptionId: z.number().int().min(0).optional(),
    explanation: z.string().max(200).optional(),
    openPeriod: z.number().int().min(5).max(600).optional(),
    closeDate: z.number().int().nonnegative().optional(),
    questionMedia: MediaRefSchema.optional(),
  })
  .superRefine((poll, ctx) => {
    if (poll.type === 'quiz' && poll.correctOptionId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'correctOptionId is required for a quiz poll',
        path: ['correctOptionId'],
      });
    }
    if (poll.correctOptionId !== undefined && poll.correctOptionId >= poll.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'correctOptionId must reference an existing option',
        path: ['correctOptionId'],
      });
    }
    if (poll.openPeriod !== undefined && poll.closeDate !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'openPeriod and closeDate are mutually exclusive',
        path: ['closeDate'],
      });
    }
  });
export type PollPayload = z.infer<typeof PollPayloadSchema>;

const base = {
  instructionId: z.string().min(1),
  traceId: z.string().min(1),
  threadId: z.string().regex(/^\d+:\d+$/),
  replyToMessageId: z.number().int().positive().optional(),
  caption: z.string().max(1024).optional(),
  parseMode: z.enum(['HTML', 'MarkdownV2']).nullable().optional(),
};

const singleMedia = (kind: 'photo' | 'document' | 'video' | 'audio' | 'voice' | 'animation' | 'video_note' | 'sticker') =>
  z.object({ ...base, kind: z.literal(kind), media: MediaRefSchema });

/**
 * Validated instruction the agent sends to the gateway through the AG-UI
 * `CUSTOM` event named `telegram.outbound`. Local media is rejected.
 */
export const OutboundMessageInstructionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('text'), text: z.string().min(1).max(4096) }),
  singleMedia('photo'),
  singleMedia('document'),
  singleMedia('video'),
  singleMedia('audio'),
  singleMedia('voice'),
  singleMedia('animation'),
  singleMedia('video_note'),
  singleMedia('sticker'),
  z.object({
    ...base,
    kind: z.literal('media_group'),
    items: z.array(MediaRefSchema).min(2).max(10),
  }),
  z.object({
    ...base,
    kind: z.literal('location'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  z.object({
    ...base,
    kind: z.literal('venue'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    title: z.string().min(1),
    address: z.string().min(1),
  }),
  z.object({
    ...base,
    kind: z.literal('contact'),
    phoneNumber: z.string().regex(/^\+?[0-9]{6,15}$/),
    firstName: z.string().min(1),
    lastName: z.string().optional(),
  }),
  z.object({ ...base, kind: z.literal('poll'), poll: PollPayloadSchema }),
  z.object({ ...base, kind: z.literal('dice'), emoji: z.string().min(1).max(8).optional() }),
  z.object({
    ...base,
    kind: z.literal('paid_media'),
    stars: z.number().int().min(1),
    media: z.array(MediaRefSchema).min(1),
  }),
]);
export type OutboundMessageInstruction = z.infer<typeof OutboundMessageInstructionSchema>;

export const OUTBOUND_KINDS = [
  'text',
  'photo',
  'document',
  'video',
  'audio',
  'voice',
  'animation',
  'video_note',
  'sticker',
  'media_group',
  'location',
  'venue',
  'contact',
  'poll',
  'dice',
  'paid_media',
] as const;
export type OutboundKind = (typeof OUTBOUND_KINDS)[number];

export const parseOutboundInstruction = (raw: unknown): OutboundMessageInstruction =>
  OutboundMessageInstructionSchema.parse(raw);
