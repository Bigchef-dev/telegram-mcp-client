# Contract: Telegram Commands & Ingress (gateway)

## Ingress

- Accept only `message:text`. Non-text (image/sticker/file) is ignored (FR-002).
- Derive `threadId = "{ctx.chat.id}:{ctx.from.id}"` (PM only).
- Generate `traceId` per turn; acquire per-thread lock (fail-closed on Redis error, FR-019); if lock
  held → reply "busy" (FR-016).

## Commands

| Command | Args | Behavior | Ref |
|---------|------|----------|-----|
| `/start` | — | Welcome + basic usage | FR-003 |
| `/stop` | — | Abort current run (AbortController), clean interruption status; neutral notice if none | FR-014/015 |
| `/inspect` | `[trace_id]` | Send masked RunTrace JSON as downloadable file (requested or last of conversation) | FR-022 |
| `/whoami` | — | Show resolved identity (chat/user id), roles, connected agentId, last traceId | Constitution R13 |

## Rendering (single evolving message)

HTML mode. Layout:

```html
🤖 <b>{agentName}</b>
<blockquote expandable>{activity lines: ACTIVITY_*, TOOL_CALL_START/END}</blockquote>
{streamed response body}
```

- First render: `sendMessage`; updates: `editMessageText` debounced ≥ 400 ms (target 400).
- Body > 4096: main message holds first chunk; continuation messages carry the rest (no truncation).
- All dynamic content HTML-escaped (FR-013).

## `/inspect` responses

| Condition | Reply |
|-----------|-------|
| Argument found | send `trace-{traceId}.json` document |
| No argument, trace exists | send last trace JSON |
| No trace at all | "No trace available." |
| Trace id unknown/expired | "Trace not found or expired." |
