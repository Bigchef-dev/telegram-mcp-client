# Data Model — Telegram AG-UI Rendering & Native Interaction Experience

All runtime entities are validated with strict Zod schemas (no `any`). Telegram-facing constraints are
taken from the official Bot API; see [telegram-api-capabilities.md](./contracts/telegram-api-capabilities.md)
and [telegram-poll.md](./contracts/telegram-poll.md).

## TurnRenderState

The live state of one logical conversational turn.

| Field | Type | Rules |
|-------|------|-------|
| `turnId` | string | Stable identifier for the logical turn (the current `trace_id`); reused by follow-up runs. |
| `threadId` | string | `"{chatId}:{userId}"`; binds history, lock, trace and native sends. |
| `agentId` / `agentName` | string | Active agent; header is rendered from `agentName`. |
| `phase` | enum | `streaming` → `finalizing` → `complete` \| `interrupted` \| `error`. |
| `activity` | `ActivityStep[]` | Ordered; capped at 1 200 rendered characters. |
| `textBuffer` | string | Full answer text; never truncated in memory, only in the visible stream/final split. |
| `visibleBody` | string | Escaped tail (streaming) or first final chunk. |
| `sourceMessageId` | number? | User message id used for receipt/terminal reactions. |
| `chatType` | enum | `private` \| `group` \| `supergroup` \| `channel`; controls chat actions and `/verbose` warning. |
| `messageId` | number? | Evolving Telegram message id; `null` after deletion/creation failure. |
| `continuations` | `ContinuationPart[]` | Ordered follow-up messages for content beyond 4 096 chars. |
| `verbose` | boolean | Snapshot of the user's `/verbose` preference for this turn. |
| `renderOutcome` | `RenderRecord?` | Final render/edit/reaction/chat-action summary for the trace. |

**Transitions**

```text
streaming --RUN_FINISHED--> finalizing --final edit/chunks--> complete
streaming --abort/timeout/error--> interrupted/error (final header variant)
streaming --client tool completes--> pause (pending tool results) --> streaming (follow-up run)
```

## ActivityStep

| Field | Type | Rules |
|-------|------|-------|
| `stepId` | string | `toolCallId` or activity sequence id; unique within the turn. |
| `label` | string | Concise tool/activity name; escaped before rendering. |
| `status` | enum | `running` \| `pending` \| `done` \| `error`. |
| `agentAttribution` | string? | Delegating/sub-agent name when known (`subagentVisibility: attributed`). |
| `argumentsSummary` | string? | Only when `/verbose` is on; masked and truncated (≤200 chars per value). |
| `durationMs` | number? | Only when `/verbose` is on. |

Icons: `⚙️ running`, `⏳ pending`, `✅ done`, `⛔ error`. The block is an expandable Telegram
blockquote, collapsed by default; `/verbose` never changes its collapse state.

## ClientToolDefinition

Closed catalogue entry, shared by gateway and agent server.

| Field | Type | Rules |
|-------|------|-------|
| `name` | string | One of `telegram_send`, `telegram_send_poll`, `telegram_attach_url_button`, `telegram_confirm_action`, `telegram_select_option`. |
| `mode` | enum | `client` (gateway executes) \| `server-suspend` (Mastra/HITL executes and waits). |
| `description` | string | Model-facing description, ≤500 chars. |
| `inputSchema` | Zod schema | Runtime validation; JSON Schema generated for `RunAgentInput.tools[].parameters`. |
| `outputSchema` | Zod schema? | Result shape returned to the agent on the follow-up request. |
| `authorization` | enum/flag | Native send tools available to every local agent; HITL tools only when declared in `hitlTools`. |

## ClientToolCall

| Field | Type | Rules |
|-------|------|-------|
| `toolCallId` | string | From `TOOL_CALL_START`; unique per model step; dedupe key. |
| `name` | ClientToolName | Must exist in the catalogue and be authorized for the agent. |
| `arguments` | unknown | Parsed/validated against the definition; masked in traces. |
| `state` | enum | `pending` → `executing` → `succeeded` \| `failed` \| `skipped`. |
| `startedAt` / `endedAt` | ISO timestamp | Duration for activity/trace. |
| `attempt` | integer | Incremented on retry; a successful attempt stops retries. |

## ClientToolResult

| Field | Type | Rules |
|-------|------|-------|
| `toolCallId` | string | References the call. |
| `name` | ClientToolName | Catalogue entry. |
| `content` | string | Human/model-readable result (e.g. `{ "status":"sent", "pollId":"123" }`). |
| `error` | string? | Present only on failure; AG-UI tool-message error field. |
| `telegramMessageId` | number? | Native message created by the tool. |
| `pollId` | string? | Native poll id for `telegram_send_poll`. |
| `status` | enum | `sent` \| `attached` \| `failed` \| `rejected` \| `throttled`. |

## PendingClientTool

A client tool emitted by the agent server and awaiting gateway execution.

| Field | Type | Rules |
|-------|------|-------|
| `toolCallId` | string | Required. |
| `name` | string | Must be a `mode:"client"` catalogue entry. |
| `arguments` | unknown | Validated before execution. |
| `threadId` / `agentId` | string | Conversation binding; must match the active turn. |
| `runId` | string | Agent run that emitted the call. |
| `sequence` | integer | Order within the model step. |

The `RUN_FINISHED` event carries `pendingClientTools: PendingClientTool[]` (empty for normal runs).
The gateway executes them in order, then starts one follow-up run.

## ToolTranscriptEntry (session history extension)

The follow-up request must replay the assistant tool call and the tool result.

| Field | Type | Rules |
|-------|------|-------|
| `id` | string | Stable message id for Mastra/AI-SDK deduplication. |
| `role` | enum | `user` \| `assistant` \| `system` \| `tool`. |
| `content` | string | Text or JSON string for tool results. |
| `toolCallId` | string? | Required for `role:"tool"`. |
| `toolName` | string? | Required for `role:"tool"`. |
| `toolCalls` | `{id,name,args}[]?` | Present on the assistant message that requested client tools. |
| `error` | string? | AG-UI tool failure marker. |
| `timestamp` | ISO timestamp | History ordering. |

## ContinuationPart

| Field | Type | Rules |
|-------|------|-------|
| `index` | integer | 1-based after the original message. |
| `messageId` | number | Telegram message id returned by `sendMessage`. |
| `content` | string | Telegram-safe HTML; ≤4 096 characters after entity parsing. |
| `splitAt` | enum | `paragraph` \| `line` \| `hard` (fallback only). |

## ValidationPrompt (HITL)

Extends the existing suspension payload.

| Field | Type | Rules |
|-------|------|-------|
| `suspensionId` | string | Server-generated; authoritative correlation id. |
| `callbackId` | string | 12-char base64url; Redis `hitl:cb:{callbackId}` → suspensionId; callback data `"{callbackId}:{action}[:{index}]"` ≤64 bytes. |
| `kind` | enum | `confirm` \| `select` \| `a2a-input`. |
| `prompt` | string | 1–3 000 chars; fallback text. |
| `summary` | string? | ≤200 chars; shown as the action line. |
| `context` | `{label,value}[]?` | ≤6 pairs; label ≤40, value ≤200; escaped. |
| `options` | string[]? | 2–10 for `select` only. |
| `threadId` / `agentId` | string | Conversation/agent binding. |
| `userId` / `chatId` / `messageId` | string/number | Initiating user and prompt message; callbacks must match all three. |
| `expiresAt` | ISO timestamp | Enforced by Redis TTL and the HITL registry. |
| `decision` | enum? | `approve` \| `deny` \| `select` \| `expired`. |

**Transitions**: `pending` → `approved` \| `denied` \| `expired`; a decision removes the keyboard and
edits the card to the outcome. Only the initiating user/chat/message can decide.

## VerbosePreference

| Field | Type | Rules |
|-------|------|-------|
| `userId` | string | Telegram user id. |
| `enabled` | boolean | Default `false`. |
| `updatedAt` | ISO timestamp | Audit/debug. |
| `pendingConfirmation` | boolean? | True after `/verbose on` in a group/channel until the user confirms. |

**Transitions**

```text
off --/verbose on (private)--> on
off --/verbose on (group/channel)--> pendingConfirmation --confirm--> on
pendingConfirmation --cancel/expiry--> off
on --/verbose off--> off
```

## ReactionState

| Field | Type | Rules |
|-------|------|-------|
| `sourceMessageId` | number | User message; absent → skip reactions. |
| `stage` | enum | `received` (`👀`) \| `success` (`✅`) \| `error` (`❌`) \| `removed`. |
| `applied` | boolean | False when the platform refuses; rendering continues. |

## ChatActionState

| Field | Type | Rules |
|-------|------|-------|
| `chatId` | string | Target. |
| `action` | enum | `typing` \| `upload_photo` (OCR). |
| `lastSentAt` | ISO timestamp | Refresh before the 5 s expiry. |
| `supported` | boolean | False for channels (Bot API limitation). |

## RenderRecord / RunTrace extensions

`RunTrace` gains:

| Field | Type | Rules |
|-------|------|-------|
| `clientTools` | `ClientToolResult[]` | One entry per executed client tool; masked arguments. |
| `render` | `RenderRecord?` | Edit count, final chunk count, tail truncation, cursor removed, deleted-message recovery. |
| `reactions` | `ReactionRecord[]` | Stage + applied; no message content. |
| `chatActions` | `ChatActionRecord[]` | Action + timestamp; no message content. |
| `verbose` | boolean | Whether verbose detail was rendered for the turn. |

Existing `toolCalls`, `outbound`, `hitl` and `a2a` records remain; `outbound` is populated by client
tool results rather than the removed CUSTOM event path.

## Relationships

- One `TurnRenderState` has many `ActivityStep`, max one evolving `messageId`, and many
  `ContinuationPart`.
- One `ClientToolCall` produces exactly one `ClientToolResult` and appends one `ToolTranscriptEntry`
  pair (assistant tool call + tool result) to the session history.
- One `ValidationPrompt` has one `callbackId`, one originating user/chat/message and one decision.
- One `VerbosePreference` belongs to one Telegram user and is read at turn start.
- One `RunTrace` aggregates the logical turn, including follow-up agent runs and native interactions.

## Validation rules (summary)

- Every dynamic text/attribute is escaped before HTML composition.
- Activity block ≤1 200 chars; answer body reserve ≥2 000 chars; every Telegram message ≤4 096 chars
  after entity parsing.
- Callback data ≤64 bytes; short `callbackId` mapping is mandatory.
- Poll: 1–12 options (Bot API), question 1–300, option 1–100, explanation 0–200 with ≤2 line feeds,
  description 0–1024, `correct_option_ids` monotonic, `open_period` XOR `close_date` within
  5–2 628 000 s, `members_only`/`country_codes` channel-only, `allow_adding_options` not
  anonymous/quiz.
- URL buttons: HTTP(S) or `tg://` only; no credentials; label 1–64; max 8 rows.
- Client tool names must exist in the closed catalogue and be authorized for the agent.
- HITL decisions must match user + chat + message; expired decisions are rejected.
