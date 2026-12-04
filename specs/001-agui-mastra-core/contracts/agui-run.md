# Contract: Mastra AG-UI Run (gateway → mastra-server)

The gateway is a pure AG-UI client. It POSTs a `RunAgentInput` and consumes an SSE stream of
`BaseEvent`s.

## Request

```http
POST {endpoint}
Content-Type: application/json
Accept: text/event-stream
X-Trace-Id: <traceId>
Authorization: <optional from AgentTarget; NEVER logged>
```

Body (`RunAgentInput`, minimal F001 subset):

```json
{
  "threadId": "<chatId>:<userId>",
  "runId": "<uuid>",
  "messages": [{ "id": "...", "role": "user", "content": "hello" }],
  "state": { },
  "tools": [],
  "context": []
}
```

- `threadId`: composite (Clarification Q3).
- `runId`/`traceId`: unique per turn (FR-005).
- `messages`: last N history messages (default 20, FR-018).

## Response (SSE)

`Content-Type: text/event-stream`; each event `data: <BaseEvent JSON>`.

Handled event types (F001): `ACTIVITY_*`, `TOOL_CALL_START`, `TOOL_CALL_END`, `TEXT_MESSAGE_CONTENT`,
`STATE_DELTA`. Unknown/malformed events are ignored/logged without breaking the stream (FR-006).

Contract test target: a mock SSE server emits the sequence `TOOL_CALL_START → ACTIVITY_DELTA →
TEXT_MESSAGE_CONTENT (xN) → TOOL_CALL_END → STATE_DELTA → RUN_FINISHED`, asserting the gateway
renders tool activity, streams body, applies state, and records a `RunTrace`. Also asserts that an
`AbortSignal` abort (from `/stop` or timeout) closes the connection promptly.

## Error modes

| Condition | Expected behavior |
|-----------|-------------------|
| Non-2xx response | abort run, status `error`, clear error status, release lock |
| Stream ends unexpectedly | status `error` (or `interrupted` if user abort), release lock |
| Timeout (`RUN_MAX_DURATION_MS`) | abort, status `timeout`, release lock |
| Redis unavailable at start | do not POST; fail closed with user error (FR-019) |
