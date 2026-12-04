# Data Model — 002-legacy-behavior-parity

Derived from [spec.md](./spec.md) and [research.md](./research.md). Types are strict TypeScript with
Zod runtime validation in `packages/shared/src/contracts`. `any` is forbidden. `ConversationThread`,
`RunTurn`, `RunTrace`, `SessionMessage`, `AgentTarget` and masking rules are inherited from
[001 data-model](../001-agui-mastra-core/data-model.md); only deltas are repeated here.

## Entity: OutboundMessageInstruction (discriminated union on `kind`)

Produced by the agent through AG-UI (`CUSTOM` event `telegram.outbound`), validated by the gateway.
Common fields:

| Field | Type | Rules |
|-------|------|-------|
| `kind` | enum (see below) | discriminator. |
| `instructionId` | `string` (uuid) | unique per instruction; idempotency key. |
| `traceId` | `string` | must equal the active turn `traceId`. |
| `threadId` | `string` | `^\d+:\d+$`; MUST equal the turn's thread — enforced by guardrails. |
| `replyToMessageId` | `number?` | optional quoted reply. |
| `caption` | `string?` | ≤ 1024 chars where the underlying type supports it. |
| `parseMode` | `"HTML" \| "MarkdownV2" \| null` | optional formatting. |

Kinds and their payloads:

| `kind` | Payload (`value`) | Notes |
|--------|-------------------|-------|
| `text` | `{ text: string }` | 1..4096 chars. |
| `photo` | `{ media: MediaRef }` | upload by file id/url or local buffer ref. |
| `document` | `{ media: MediaRef }` | |
| `video` | `{ media: MediaRef }` | |
| `audio` | `{ media: MediaRef }` | |
| `voice` | `{ media: MediaRef }` | |
| `animation` | `{ media: MediaRef }` | |
| `video_note` | `{ media: MediaRef }` | |
| `sticker` | `{ media: MediaRef }` | |
| `media_group` | `{ items: MediaRef[] }` | 2..10 items, homogeneous-compatible. |
| `location` | `{ latitude: number; longitude: number }` | lat −90..90, lon −180..180. |
| `venue` | `{ latitude; longitude; title; address }` | title/address non-empty. |
| `contact` | `{ phoneNumber: string; firstName: string; lastName?: string }` | E.164-ish validation. |
| `poll` | `PollPayload` | see below. |
| `dice` | `{ emoji?: string }` | default 🎲. |
| `paid_media` | `{ stars: number; media: MediaRef[] }` | feature-flagged; HITL confirmation. |

`MediaRef`: `{ source: "file_id" \| "url" \| "local"; value: string; kind: "photo" \| "video" \| "document" \| "audio" }`.

`PollPayload`:

| Field | Type | Rules |
|-------|------|-------|
| `question` | `string` | 1..300 chars. |
| `options` | `string[]` | 2..12 items, each 1..100 chars. |
| `type` | `"regular" \| "quiz"` | default `regular`. |
| `isAnonymous` | `boolean` | default `true`. |
| `allowsMultipleAnswers` | `boolean` | ignored when `type = quiz`. |
| `correctOptionId` | `number?` | REQUIRED when `type = quiz`; 0-based, `< options.length`. |
| `explanation` | `string?` | quiz only; ≤ 200 chars. |
| `openPeriod` | `number?` | 5..600 s; XOR `closeDate`. |
| `closeDate` | `number?` | unix seconds; XOR `openPeriod`. |
| `questionMedia` | `MediaRef?` | only if the platform/grammY exposes it; otherwise rejected. |

**Validation (normative)**:
- `kind` must be the correct discriminator; unknown `kind` is rejected (never forwarded).
- `threadId` MUST equal the originating conversation thread (reject otherwise).
- `poll`: 2–12 options, `quiz ⇒ correctOptionId` present, `openPeriod XOR closeDate`.
- `media_group`: 2–10 items.
- `paid_media`: only when `TELEGRAM_PAID_MEDIA_ENABLED=true`.
- Rejected instructions produce a user-visible error and **zero** native sends (FR-021).

### State transitions (one instruction)

```text
received --validate ok--> validated --send ok--> sent
received --validate fail--> rejected
validated --platform error--> failed
validated --rate limited--> throttled --retry ok--> sent
throttled --retry exhausted--> failed
```

## Entity: InboundMediaContext

Built at ingress before the AG-UI call; the gateway turns it into text.

| Field | Type | Rules |
|-------|------|-------|
| `kind` | enum: `text` \| `voice` \| `audio` \| `image` \| `poll` \| `forwarded` \| `unsupported` | routing key. |
| `telegramMessageId` | `number` | |
| `threadId` | `string` | `^\d+:\d+$`. |
| `text` | `string` | resolved text handed to the agent (may come from OCR/STT). |
| `caption` | `string?` | original caption, merged for images. |
| `media` | `{ mimeType: string; sizeBytes: number; fileId: string }?` | |
| `ocr` | `{ text: string; confidence: number }?` | image path only. |
| `transcription` | `{ text: string; language?: string }?` | voice path only. |
| `poll` | `PollSummary?` | question/options/anonymity/multi/quiz answer/totals. |

**Rules**: `kind=image` with empty/low-confidence OCR and no caption ⇒ `unsupported` notice. Every
`kind` resolves to a non-empty `text` or an explicit notice.

## Entity: MediaFormatCatalog

| Field | Type | Rules |
|-------|------|-------|
| `inbound` | `ContentTypeRule[]` | every official Telegram content type. |
| `outbound` | `OutboundKindRule[]` | every supported `kind`. |

`ContentTypeRule`: `{ type: string; path: "text" \| "voice" \| "image" \| "poll" \| "forwarded" \| "unsupported"; }`.
`OutboundKindRule`: `{ kind: string; supported: boolean; requiresFlag?: string; requiresHitl?: boolean; }`.

**Rules**: 100% of official content types classified (SC-007). Unclassified inbound types default to
`unsupported` (never crash).

## Entity: OutboundRecord (extension of RunTrace)

| Field | Type | Rules |
|-------|------|-------|
| `instructionId` | `string` | FK to the instruction. |
| `kind` | `string` | outbound kind. |
| `status` | `"sent" \| "rejected" \| "failed" \| "throttled"` | terminal. |
| `telegramMessageId` | `number?` | set on success. |
| `errorCode` | `string?` | platform error code. |
| `sentAt` | `string` (ISO-8601)? | on success. |
| `payload` | `JsonValue` (masked) | secrets redacted (001 masking rules). |

**Rules**: appended before returning; included in `/inspect` and OTEL export.

## Entity: MemoryRecord (Retained LibSQL)

| Field | Type | Rules |
|-------|------|-------|
| `threadId` | `string` | FK. |
| `resourceId` | `string` | telegram user id. |
| `content` | `string` | message text. |
| `role` | `"user" \| "assistant" \| "tool" \| "system"` | |
| `createdAt` | `string` (ISO-8601) | |

Config (retained): `lastMessages`, `semanticRecall.{enabled,topK,messageRange,threshold}`,
`workingMemory.{enabled,maxSize,ttl}`.

**Rules**: `clear` deletes the thread; memory config read from env with documented defaults.

## Entity: GatewayConfig (env, validated)

| Key | Type | Default |
|-----|------|---------|
| `TELEGRAM_BOT_TOKEN` | `string` | required |
| `AGUI_ENDPOINT` | `url` | required |
| `AGENT_ID` / `AGENT_NAME` | `string` | required |
| `REDIS_URL` | `url` | required |
| `DEBOUNCE_MS` | `number` | 400 (300..500) |
| `OUTBOUND_MAX_PER_TURN` | `number` | 5 |
| `OCR_ENGINE` | `"tesseract" \| "tesseract-js"` | `tesseract` |
| `OCR_MIN_CONFIDENCE` | `number` | 0.4 |
| `VOICE_GATEWAY_MODEL` | `string` | `voxtral-mini-latest` |
| `TELEGRAM_PAID_MEDIA_ENABLED` | `boolean` | `false` |

**Rules**: validated with Zod at bootstrap; missing required values fail fast with a clear error.

## Relationships

```text
ConversationThread 1 ──< RunTurn 1 ──1 RunTrace 1 ──< OutboundRecord
ConversationThread 1 ──< InboundMediaContext (per message)
ConversationThread 1 ──< MemoryRecord (agent recall, LibSQL)
MediaFormatCatalog ──rules──> InboundMediaContext.kind / OutboundMessageInstruction.kind
```
