import { z } from 'zod';

/** Reference to media the agent wants the gateway to send. */
export const MediaRefSchema = z.object({
  source: z.enum(['file_id', 'url', 'local']),
  value: z.string().min(1),
  kind: z.enum(['photo', 'video', 'document', 'audio']),
});
export type MediaRef = z.infer<typeof MediaRefSchema>;

const MessageEntitySchema = z
  .object({
    type: z.string().min(1),
    offset: z.number().int().min(0),
    length: z.number().int().positive(),
    url: z.string().optional(),
    customEmojiId: z.string().optional(),
    language: z.string().optional(),
  })
  .passthrough();

const onlyCustomEmoji = (entities: Array<{ type: string }> | undefined): boolean =>
  !entities || entities.every((entity) => entity.type === 'custom_emoji');

const fileMedia = (type: 'animation' | 'photo' | 'video' | 'audio' | 'document') =>
  z.object({ type: z.literal(type), media: z.string().min(1) }).strict();

const locationMedia = z
  .object({
    type: z.literal('location'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    horizontalAccuracy: z.number().min(0).max(1500).optional(),
  })
  .strict();

const venueMedia = z
  .object({
    type: z.literal('venue'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    title: z.string().min(1),
    address: z.string().min(1),
  })
  .strict();

const livePhotoMedia = z
  .object({ type: z.literal('live_photo'), media: z.string().min(1), photo: z.string().min(1) })
  .strict();

/** Media accepted for a poll description or quiz explanation (no sticker/link). */
export const PollInputMediaSchema = z.discriminatedUnion('type', [
  fileMedia('animation'),
  fileMedia('photo'),
  fileMedia('video'),
  fileMedia('audio'),
  fileMedia('document'),
  livePhotoMedia,
  locationMedia,
  venueMedia,
]);
export type PollInputMedia = z.infer<typeof PollInputMediaSchema>;

/** Media accepted for a poll option (link and sticker allowed; no audio/document). */
export const PollOptionMediaSchema = z.discriminatedUnion('type', [
  fileMedia('animation'),
  fileMedia('photo'),
  fileMedia('video'),
  z.object({ type: z.literal('link'), url: z.string().url() }).strict(),
  livePhotoMedia,
  locationMedia,
  venueMedia,
  z.object({ type: z.literal('sticker'), media: z.string().min(1) }).strict(),
]);
export type PollOptionMedia = z.infer<typeof PollOptionMediaSchema>;

export const PollOptionInputSchema = z
  .object({
    text: z.string().min(1).max(100),
    textEntities: z.array(MessageEntitySchema).optional(),
    media: PollOptionMediaSchema.optional(),
  })
  .strict();
export type PollOptionInput = z.infer<typeof PollOptionInputSchema>;

/** Full Bot API 10.5 poll/quiz payload. */
export const PollPayloadSchema = z
  .object({
    question: z.string().min(1).max(300),
    questionEntities: z.array(MessageEntitySchema).optional(),
    options: z.array(PollOptionInputSchema).min(1).max(12),
    type: z.enum(['regular', 'quiz']).default('regular'),
    isAnonymous: z.boolean().default(true),
    allowsMultipleAnswers: z.boolean().default(false),
    allowsRevoting: z.boolean().optional(),
    shuffleOptions: z.boolean().optional(),
    allowAddingOptions: z.boolean().optional(),
    hideResultsUntilCloses: z.boolean().optional(),
    membersOnly: z.boolean().optional(),
    countryCodes: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(12)
      .optional(),
    correctOptionIds: z.array(z.number().int().min(0)).optional(),
    explanation: z.string().max(200).optional(),
    explanationEntities: z.array(MessageEntitySchema).optional(),
    explanationMedia: PollInputMediaSchema.optional(),
    description: z.string().max(1024).optional(),
    descriptionEntities: z.array(MessageEntitySchema).optional(),
    descriptionMedia: PollInputMediaSchema.optional(),
    openPeriod: z.number().int().min(5).max(2628000).optional(),
    closeDate: z.number().int().min(0).optional(),
    isClosed: z.boolean().optional(),
  })
  .strict()
  .superRefine((poll, ctx) => {
    if (poll.type === 'quiz' && (poll.correctOptionIds?.length ?? 0) === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'correctOptionIds is required for a quiz poll',
        path: ['correctOptionIds'],
      });
    }
    if (poll.correctOptionIds) {
      for (let i = 0; i < poll.correctOptionIds.length; i += 1) {
        const value = poll.correctOptionIds[i]!;
        if (value >= poll.options.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'correctOptionIds must reference existing options',
            path: ['correctOptionIds', i],
          });
        }
        if (i > 0 && value <= poll.correctOptionIds[i - 1]!) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'correctOptionIds must be strictly increasing',
            path: ['correctOptionIds', i],
          });
        }
      }
      if (!poll.allowsMultipleAnswers && poll.correctOptionIds.length !== 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'a single-answer quiz must have exactly one correct option',
          path: ['correctOptionIds'],
        });
      }
    }
    if (poll.openPeriod !== undefined && poll.closeDate !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'openPeriod and closeDate are mutually exclusive',
        path: ['closeDate'],
      });
    }
    if (poll.allowAddingOptions && (poll.isAnonymous || poll.type === 'quiz')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'allowAddingOptions is not supported for anonymous polls or quizzes',
        path: ['allowAddingOptions'],
      });
    }
    if (poll.explanation && poll.type !== 'quiz') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'explanation is only supported for quizzes',
        path: ['explanation'],
      });
    }
    if (poll.explanation && (poll.explanation.match(/\n/g)?.length ?? 0) > 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'explanation supports at most 2 line feeds',
        path: ['explanation'],
      });
    }
    if (!onlyCustomEmoji(poll.questionEntities)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'only custom_emoji entities are allowed in the question',
        path: ['questionEntities'],
      });
    }
    poll.options.forEach((option, index) => {
      if (!onlyCustomEmoji(option.textEntities)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'only custom_emoji entities are allowed in option text',
          path: ['options', index, 'textEntities'],
        });
      }
    });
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
 * Validated instruction the agent sends to the gateway through the closed
 * client-tool catalogue. Local media is rejected by the dispatcher.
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
