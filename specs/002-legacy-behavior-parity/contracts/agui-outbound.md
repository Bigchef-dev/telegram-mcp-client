# Contract — AG-UI Outbound Telegram Messages

**Feature**: 002-legacy-behavior-parity
**Schema**: [agui-telegram-send.schema.json](./agui-telegram-send.schema.json)
**Model**: `OutboundMessageInstruction` in [data-model.md](../data-model.md)

## Purpose

Define how the agent asks the Telegram gateway to send a **native** Telegram message without the
gateway importing any agent SDK. This is the outbound half of the AG-UI boundary (Constitution
Principle I).

## Wire format

The agent server emits an AG-UI **`CUSTOM`** event on the existing SSE stream:

```jsonc
{
  "type": "CUSTOM",
  "name": "telegram.outbound",
  "value": {
    "kind": "poll",
    "instructionId": "9f1c2e6a-...",
    "traceId": "trc_...",
    "threadId": "123456:789",
    "poll": {
      "question": "Which feature next?",
      "options": ["AG-UI", "A2A", "MCP"],
      "type": "regular",
      "isAnonymous": true,
      "allowsMultipleAnswers": true
    }
  }
}
```

Field name under `value`: the discriminated payload key equals `kind` (for example `kind:"poll"`
⇒ `value.poll`), except common fields. See the JSON Schema for the authoritative shape.

## Gateway dispatch semantics

1. **Parse & validate** `value` with the shared Zod `OutboundMessageInstruction` schema.
   Invalid ⇒ emit a user-visible error, record `status:"rejected"`, send nothing.
2. **Conversation binding**: require `threadId` to equal the active turn's thread. Any other target
   ⇒ reject (never send cross-conversation).
3. **Feature flags / HITL**: `paid_media` requires `TELEGRAM_PAID_MEDIA_ENABLED=true` and the inline
   confirmation flow; `questionMedia` is sent only if the platform exposes it.
4. **Rate-limit budget**: count sends per turn (`OUTBOUND_MAX_PER_TURN`); exceeding ⇒ reject with a
   notice.
5. **Dispatch** to the grammY sender for `kind`, wrapping the call with the throttler.
6. **Record** an `OutboundRecord` (`sent`/`failed`/`throttled`) on the `RunTrace`; mask payloads.
7. **Errors**: platform/validation errors surface a clear Telegram message; never a silent drop.

## Ordering

Outbound events are processed in arrival order relative to the streamed text. The gateway MAY batch
consecutive `media_group` items but MUST preserve the agent's ordering.

## Idempotency

`instructionId` is unique per instruction. A duplicate `instructionId` in the same run is ignored
(prevents double sends on SSE reconnect).

## Security

- The gateway MUST NOT accept a target other than the originating conversation.
- Payloads are masked before trace persistence using the 001 masking rules.
- `paid_media` is gated (flag + HITL).

## Test obligations

- Schema contract test: each `kind` validates; malformed payloads fail.
- Guardrail test: cross-conversation target is rejected.
- Integration test: a `CUSTOM` event results in exactly one native send and one `OutboundRecord`.
- Idempotency test: duplicated `instructionId` sends once.
