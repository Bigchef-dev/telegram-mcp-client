# Data Model — 001-agui-mastra-core

Derived from `spec.md` Key Entities and Functional Requirements. Types are TypeScript (strict), and
runtime validation uses Zod schemas in `packages/shared/src/contracts`. No `any` is permitted.

## Entity: ConversationThread

Represents a Telegram conversation slice (PM-only in F001).

| Field | Type | Rules |
|-------|------|-------|
| `threadId` | `string` | Composite `"{chatId}:{userId}"`; primary key for lock/history/trace index. |
| `agentId` | `string` | Resolved via `AgentTargetResolver` at run start. |
| `lock` | `{ ownerRunId: string; expiresAt: number } \| null` | Redis `SET NX PX`; TTL configurable (default 5 min). |
| `state` | `JsonValue` | Current agent state after applying `STATE_DELTA` (RFC 6902). |
| `updatedAt` | `string` (ISO-8601) | Last write timestamp. |

**Validation**: `threadId` matches `^\d+:\d+$`. Lock `expiresAt > now` while held.

**State transitions (lock)**:
`FREE --acquire(null)--> LOCKED` ; `LOCKED --release/abort/timeout--> FREE` ;
`LOCKED --TTL expires--> FREE` (self-heal).

## Entity: RunTurn

An agentic execution triggered by one user message.

| Field | Type | Rules |
|-------|------|-------|
| `runId` | `string` (uuid) | Unique per turn. |
| `traceId` | `string` | Generated at ingress; propagated as `X-Trace-Id`; unique per turn. |
| `threadId` | `string` | FK → ConversationThread. |
| `agentId` | `string` | Resolved target agent. |
| `status` | `"running" \| "success" \| "interrupted" \| "timeout" \| "error"` | Terminal set excludes `running`. |
| `startedAt` / `endedAt` | ISO-8601 | `endedAt >= startedAt`. |
| `durationMs` | `number` | `endedAt - startedAt`; >= 0. |

**Transitions**: `running → success | interrupted | timeout | error`.

## Entity: RunTrace

Persisted execution record (Redis `trace:{traceId}`, TTL 20 h).

| Field | Type | Rules |
|-------|------|-------|
| `traceId` | `string` | == RunTurn.traceId. |
| `threadId` | `string` | FK. |
| `agentId` | `string` | Resolved agent id. |
| `startedAt` / `endedAt` | ISO-8601 | |
| `durationMs` | `number` | >= 0. |
| `status` | `"success" \| "interrupted" \| "timeout" \| "error"` | Terminal status. |
| `events` | `AgUiEvent[]` | Ordered (by arrival seq). Secrets masked. |
| `toolCalls` | `ToolCallRecord[]` | Derived/aggregated; payloads masked. |
| `stateSnapshot` | `JsonValue \| null` | Result of applying `STATE_DELTA`. |
| `masking` | `{ applied: boolean; fields: string[] }` | Audit of what was redacted (paths only, never values). |

**Validation**: `secret` scan (R9 patterns) MUST find 0 matches after masking. `events` seq strictly
increasing. Retention 20 h enforced by Redis `EXPIRE`.

## Entity: AgUiEvent (union)

Discriminated union validated by Zod; only the following are handled in F001; others are ignored/logged.

| `type` | Key fields |
|--------|-----------|
| `ACTIVITY_*` (e.g. `ACTIVITY_SNAPSHOT`/`ACTIVITY_DELTA`) | `messageId?`, `activityType`, `content` |
| `TOOL_CALL_START` | `toolCallId`, `toolCallName` |
| `TOOL_CALL_END` | `toolCallId`, `result?` (masked) |
| `TEXT_MESSAGE_CONTENT` | `messageId`, `delta` |
| `STATE_DELTA` | `delta` (RFC 6902 patch array) |
| `RUN_*` / `TEXT_MESSAGE_START|END` etc. | tolerated, minimally processed |

**Rule**: Unknown or malformed events MUST NOT break processing (logged at `warn`).

## Entity: ToolCallRecord

| Field | Type | Rules |
|-------|------|-------|
| `toolCallId` | `string` | |
| `name` | `string` | |
| `input` | `JsonValue` (masked) | no secrets. |
| `output` | `JsonValue` (masked) | no secrets. |
| `status` | `"running" \| "success" \| "error"` | |
| `startedAt` / `endedAt` | ISO-8601 | |

## Entity: AgentTarget

| Field | Type | Rules |
|-------|------|-------|
| `agentId` | `string` | non-empty. |
| `agentName` | `string` | display name for header. |
| `endpoint` | `string`(URL) | AG-UI HTTP endpoint. |
| `headers` | `Record<string,string>` | may include auth; NEVER logged. |

Produced by `AgentTargetResolver` (static/env in F001).

## Entity: SessionMessage (history)

| Field | Type | Rules |
|-------|------|-------|
| `role` | `"user" \| "assistant" \| "system" \| "tool"` | |
| `content` | `string` | |
| `timestamp` | ISO-8601 | |

History depth configurable (default 20). Stored as a Redis list per `threadId`.

## Masking rules (normative)

- Redact keys matching (`/authorization|api[-_]?key|token|secret|password|cookie/i`).
- Redact values matching (`/^Bearer\s+/`, `/^sk-[A-Za-z0-9]{16,}/`, JWT `^eyJ[\w-]+\.[\w-]+\.[\w-]+$`).
- Replacement token: `"[REDACTED]"`.
- Applied before persistence and export (single chokepoint in `packages/shared/trace`).

## Relationships

```text
ConversationThread 1 ──< RunTurn 1 ──1 RunTrace
ConversationThread 1 ──< SessionMessage (history, N most recent)
RunTrace 1 ──< AgUiEvent (ordered)
RunTrace 1 ──< ToolCallRecord (derived from events)
AgentTargetResolver ──> AgentTarget (per run)
```
