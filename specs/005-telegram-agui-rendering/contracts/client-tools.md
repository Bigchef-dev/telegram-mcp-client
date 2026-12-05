# Contract — Closed Client-Tool Catalogue

**Feature**: 005-telegram-agui-rendering
**Protocol**: AG-UI `RunAgentInput.tools` + tool-call events + follow-up `POST /run`
**Runtime schema**: `packages/shared/src/contracts/client-tools.ts`
**Related**: [telegram-poll.md](./telegram-poll.md), [hitl-card.md](./hitl-card.md)

## Purpose

Define the only client-provided tools the agent may call, how they are advertised, how the gateway
executes native sends, and how results are returned to Mastra. The catalogue is **closed** and owned by
the gateway; agents select from it but cannot add arbitrary executable tools.

## Catalogue

| Tool | Mode | Purpose | Input | Output |
|------|------|---------|-------|--------|
| `telegram_send` | `client` | Generic native send for every previously supported outbound kind | `{ kind: OutboundKind, payload: object }` | `{ status, telegramMessageId?, pollId?, errorCode? }` |
| `telegram_send_poll` | `client` | Ergonomic poll/quiz send with full Bot API 10.5 parity | `PollPayload` (see [telegram-poll.md](./telegram-poll.md)) | `{ status, telegramMessageId?, pollId?, errorCode? }` |
| `telegram_attach_url_button` | `client` | Attach a URL button under the evolving answer | `{ label: 1-64, url: http(s)/tg:// }` | `{ status: "attached", telegramMessageId }` |
| `telegram_confirm_action` | `server-suspend` | Human approval before a sensitive action | `{ prompt, detail?, summary?, context? }` | `{ approved: boolean }` |
| `telegram_select_option` | `server-suspend` | Human selection | `{ prompt, options: 2-10, summary?, context? }` | `{ value: string }` |

`telegram_send` uses the existing `OutboundMessageInstructionSchema` after injecting
`instructionId`, `traceId` and `threadId`; the payload is validated before any Telegram call. Its
`kind` covers text, photo, document, video, audio, voice, animation, video note, sticker, media group,
location, venue, contact, poll, dice and paid media (the latter still gated by the existing flag/HITL).

## AG-UI tool definition

The gateway sends the catalogue in `RunAgentInput.tools`:

```json
{
  "name": "telegram_send_poll",
  "description": "Send a native Telegram poll or quiz...",
  "parameters": {
    "type": "object",
    "properties": {
      "question": { "type": "string", "minLength": 1, "maxLength": 300 },
      "options": { "type": "array", "minItems": 1, "maxItems": 12 }
    },
    "required": ["question", "options"]
  }
}
```

- `parameters` is generated from the shared Zod schema with `zod-to-json-schema`.
- The server validates the requested tool names against the closed catalogue and the agent's
  authorization (`hitlTools` for `server-suspend`; native tools are available to local agents).
- Unknown/unauthorized tool names cause a 400 at `/run`; they are never executed.

## Native client-tool lifecycle

```text
Agent server                         Gateway
-----------                         -------
TOOL_CALL_START  ---------------->  activity: running
TOOL_CALL_ARGS   ---------------->  accumulate/validate arguments
TOOL_CALL_END    ---------------->  activity: pending
CUSTOM telegram.client-tool ----->  enqueue PendingClientTool
RUN_FINISHED { pendingClientTools } -> execute each tool once
                                     activity: done/error
POST /run { messages: [user, assistant tool call, tool result] }
```

### Event shapes

```json
{ "type": "TOOL_CALL_START", "toolCallId": "call_1", "toolCallName": "telegram_send_poll" }
{ "type": "TOOL_CALL_ARGS",  "toolCallId": "call_1", "delta": "{\"question\":\"...\"}" }
{ "type": "TOOL_CALL_END",   "toolCallId": "call_1" }
```

```json
{
  "type": "CUSTOM",
  "name": "telegram.client-tool",
  "value": {
    "toolCallId": "call_1",
    "name": "telegram_send_poll",
    "arguments": { "question": "...", "options": ["A", "B"] },
    "threadId": "123:456",
    "agentId": "calendar"
  }
}
```

```json
{
  "type": "RUN_FINISHED",
  "threadId": "123:456",
  "runId": "run_1",
  "pendingClientTools": [
    { "toolCallId": "call_1", "name": "telegram_send_poll", "arguments": { "...": "..." } }
  ]
}
```

A normal run has `pendingClientTools: []` (or omits the field).

## Follow-up run

The gateway executes all pending calls from one model step, then sends one follow-up `/run` on the
same `threadId`/logical turn:

```json
{
  "threadId": "123:456",
  "runId": "run_1",
  "messages": [
    { "id": "m1", "role": "user", "content": "Fais un sondage" },
    {
      "id": "m2",
      "role": "assistant",
      "content": "",
      "toolCalls": [
        { "id": "call_1", "name": "telegram_send_poll", "args": { "question": "...", "options": ["A", "B"] } }
      ]
    },
    {
      "id": "m3",
      "role": "tool",
      "toolCallId": "call_1",
      "toolName": "telegram_send_poll",
      "content": "{\"status\":\"sent\",\"telegramMessageId\":42,\"pollId\":\"538...\"}"
    }
  ],
  "tools": [ /* same catalogue definitions */ ]
}
```

- The assistant tool-call message **and** the tool result are both required; Mastra's client-tool
  continuation ignores a request carrying only the result.
- `error` on the tool message marks a failure and is shown to the model.
- The follow-up reuses the same JWT and conversation binding; the trace aggregates both agent runs
  under the same logical turn.
- The follow-up is not started until every pending call has a result (success or error).
- If the gateway cannot execute a tool (validation, permission, platform error), it still sends a
  tool message with `error` so the agent can recover; it never leaves the turn hanging.

## Idempotency

- Dedupe key: `client-tool:{toolCallId}:done` in Redis with a short TTL.
- A replayed `TOOL_CALL_END`, reconnect or follow-up retry returns the stored result and does not
  send a second native message.
- The gateway records `instructionId`/`toolCallId` in the RunTrace for audit.

## Authorization and safety

- Every tool call must match the active `threadId` and `agentId`.
- Native sends are bound to the originating chat; a foreign target is rejected.
- URL buttons accept only HTTP(S)/`tg://`; reject credentials, `javascript:`, `data:`, malformed URLs.
- Poll payloads are validated against [telegram-poll.md](./telegram-poll.md) before send.
- `paid_media` remains gated by `TELEGRAM_PAID_MEDIA_ENABLED` and the existing confirmation flow.
- Tool arguments are masked before trace persistence; verbose display is masked and truncated.
- The gateway remains a pure AG-UI client: it executes only this closed catalogue, never arbitrary
  agent tools.

## Errors

A tool run returns one of:

```json
{ "status": "sent" | "attached", "telegramMessageId": 42, "pollId": "..." }
{ "status": "rejected", "errorCode": "cross-conversation" }
{ "status": "throttled", "errorCode": "429: retry after 3" }
{ "status": "failed", "errorCode": "Bad Request: ..." }
```

The user sees an activity entry (`✅`/`⛔`) and, for failures, an actionable message. The model sees
the same result as a tool message with `error` when applicable.

## Legacy path removal

The `telegram.outbound` CUSTOM event is no longer accepted. It produces:

- no native message;
- a user-visible notice that the path is unsupported;
- a RunTrace rejection record.

No dual-send or transition flag remains.
