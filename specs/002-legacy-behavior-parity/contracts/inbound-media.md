# Contract — Inbound Media Routing (Telegram → AG-UI)

**Feature**: 002-legacy-behavior-parity
**Model**: `InboundMediaContext` in [data-model.md](../data-model.md)

## Purpose

Define how the Telegram gateway turns every incoming Telegram message into **text** (or an explicit
notice) before calling the AG-UI `POST /run` endpoint. AG-UI carries text only; OCR and transcription
are ingress adapters behind ports.

## Routing table (official Telegram content types)

| Telegram content | `kind` | Path |
|------------------|--------|------|
| `text` | `text` | pass through |
| `voice` | `voice` | `TranscriptionPort` (Mistral voxtral) |
| `audio` | `audio` | `TranscriptionPort` |
| `photo` | `image` | `OcrPort` (local OCR) |
| `document` (image mime) | `image` | `OcrPort` |
| `animation` | `unsupported` | notice |
| `video` / `video_note` | `unsupported` | notice (future: frame OCR) |
| `sticker` | `unsupported` | notice |
| `contact` | `unsupported` | notice (outbound only) |
| `location` / `venue` | `unsupported` | notice (outbound only) |
| `dice` | `unsupported` | notice |
| `poll` | `poll` | render to descriptive text |
| forwarded message | `forwarded` | prefix context, then normal path |
| `game`, `story`, `paid_media`, `invoice`, `successful_payment`, `new_chat_members`, other | `unsupported` | notice |

> The catalogue MUST cover 100% of the current official content types; unknown types default to
> `unsupported` and never crash (SC-007).

## Text resolution

1. `voice`/`audio`: transcribe; if empty ⇒ error notice.
2. `photo`/image `document`: OCR; merge `caption` + OCR text; if both empty/low-confidence ⇒ explicit
   "no readable text" notice.
3. `poll`: produce a structured summary (question, options with indices, anonymous/public,
   single/multiple, totals, and the correct answer for quizzes).
4. forwarded: prepend "The user forwarded this message: …".
5. `unsupported`: reply with the supported-types guidance (no agent call).

## Contract shape (handed to AG-UI)

The gateway sends `RunAgentInput` whose single user message content is the resolved `text`, with
`threadId = "{chatId}:{userId}"` and the `X-Trace-Id` header. The `InboundMediaContext` itself stays
internal to the gateway but is linked to the turn for tracing.

## Failure semantics

| Failure | Behaviour |
|---------|-----------|
| OCR yields no text and no caption | explicit notice, no agent call |
| transcription gateway down/timeout | explicit error, bot keeps serving |
| media too large | explicit notice |
| unsupported type | guidance notice |

## Test obligations

- Unit: routing table maps every content type to a `kind`; unknown ⇒ `unsupported`.
- Unit: caption + OCR merge, empty-OCR notice, quiz poll summary.
- Contract: resolved text is non-empty for every supported `kind`.
- Integration: a voice message triggers transcription then a `/run` call; an image triggers OCR then
  `/run`; an unsupported type triggers no `/run` call.
