# Research & Decisions — 005-telegram-agui-rendering

All Technical Context unknowns are resolved below. No `NEEDS CLARIFICATION` remains.

## R1. Client tools in AG-UI and Mastra

- **Decision**: Represent native Telegram interactions as **client-defined AG-UI tools** in
  `RunAgentInput.tools` (name, description, JSON Schema parameters). The Mastra server exposes the
  outcome-relevant ones as `clientTools` passed to `agent.streamVNext(...)` with **no `execute`**
  function. The gateway executes the tool after `TOOL_CALL_END` and sends the result back on a
  follow-up `/run` request that includes both the assistant tool call and the tool result.
- **Rationale**: AG-UI explicitly defines client-defined tools for application-specific frontend
  behaviour; the frontend executes them and returns a `role:"tool"` message. Mastra documents that
  client-executed tools omit `execute`, and that the follow-up request must carry the assistant tool
  call plus the result. `renderOnly:true` is explicitly *not* for actions whose outcome matters
  because it auto-acknowledges with `{ acknowledged: true }` and lets the model continue.
- **Sources**: AG-UI Tools concept (https://docs.ag-ui.com/concepts/tools), Mastra `createTool`
  reference (client-executed tools / `renderOnly`), installed `@mastra/core` 0.17.1
  `AgentExecutionOptions.clientTools`.
- **Alternatives considered**: (a) Keep the server-side `telegram_outbound` tool and CUSTOM event —
  rejected because the spec replaces the outbound event path and the model would not receive the real
  poll/button result. (b) Use `renderOnly` — rejected for outcome-bearing sends; acceptable only for
  pure display tools, which this feature does not add. (c) Keep the original run open and inject a
  result through a second registry — rejected; the AG-UI/Mastra contract expects a follow-up request
  with the tool message.

## R2. Closed gateway-owned tool catalogue and schema generation

- **Decision**: Put the catalogue in `packages/shared/src/contracts/client-tools.ts`:
  `telegram_send` (generic `kind` + validated payload), `telegram_send_poll` (full poll parity),
  `telegram_attach_url_button`, plus the existing `telegram_confirm_action` and
  `telegram_select_option`. Each entry declares `mode: 'client' | 'server-suspend'`, a Zod input
  schema, an optional Zod output schema, and a generated JSON Schema for `RunAgentInput.tools`.
  Generate JSON Schema with `zod-to-json-schema`.
- **Rationale**: One source of truth for runtime validation, AG-UI advertisement and Mastra tool
  definitions; prevents drift and keeps the catalogue closed. `telegram_send` reuses the existing
  `OutboundMessageInstruction` discriminated union, so all 16 previously supported kinds stay
  reachable. The specialised poll/button tools provide ergonomic model affordances over the same
  validation path.
- **Alternatives considered**: hand-written JSON Schema (drifts); one tool per outbound kind (16
  near-duplicates, harder for the model and for validation); letting the agent declare arbitrary
  tools (violates the closed-catalogue safety boundary).

## R3. Pausing for client tools and follow-up run

- **Decision**: The Mastra server emits `TOOL_CALL_START`, `TOOL_CALL_ARGS` deltas and
  `TOOL_CALL_END` for a client tool, then a CUSTOM `telegram.client-tool` event carrying
  `{ toolCallId, name, arguments, threadId, agentId }`. It ends the run with `RUN_FINISHED` and a
  `pendingClientTools` list. The gateway validates/executes each pending call exactly once, records
  the result, and issues a follow-up `POST /run` on the same `threadId`/logical turn with:
  - the prior user message,
  - an assistant message containing the tool call(s),
  - one `role:"tool"` message per result (`toolCallId`, `content`, optional `error`).
  The follow-up reuses the same ephemeral JWT and conversation binding; the trace aggregates both
  agent runs under one logical turn.
- **Rationale**: This matches the AG-UI client-tool lifecycle and Mastra's requirement that the
  follow-up include both the assistant tool call and the tool result. Executing all calls from one
  model step in a single follow-up avoids interleaved runs and duplicate side effects.
- **Deduplication**: `client-tool:{toolCallId}:done` in Redis (short TTL) prevents a replayed
  `TOOL_CALL_END`, SSE reconnect or follow-up retry from sending twice.
- **Alternatives considered**: a dedicated `/tool-result` endpoint that resolves a suspended server
  tool (not the AG-UI/Mastra client-tool contract); keeping the stream open (needs a second registry
  and risks duplicate reasoning); using `renderOnly` (auto-acknowledges without the real result).

## R4. Two-pass rendering

- **Decision**: Add `TelegramStreamRenderer` with two explicit modes.
  - **streaming**: header `🤖 <b>{agent}</b>`, expandable activity block (capped at 1 200 chars),
    escaped plain body plus `▍`, and a visible-tail policy when the buffer exceeds the safe stream
    budget. The tail is shown with a `… [suite en cours]` marker; the full buffer is retained.
  - **final**: remove the cursor, render Markdown through `marked`'s lexer/tokenizer into a custom
    Telegram HTML renderer (`<b>`, `<i>`, `<u>`, `<s>`, `<code>`, `<pre>`, `<a>`, `<blockquote>`),
    escape all literal text, degrade tables/images/raw HTML/headings/lists to readable text, and send
    with `parse_mode:"HTML"` + `link_preview_options:{ is_disabled:true }`.
- **Rationale**: Streaming incomplete Markdown as HTML risks `400 can't parse entities`; escaping until
  a complete AST is available is safe. An AST renderer handles nesting and unsupported constructs more
  reliably than the current regex pass. Telegram's supported HTML subset is small and explicitly
  documented.
- **Chunking**: Reuse/extend the HTML-aware chunker: close open tags at a chunk boundary and reopen
  them in the next chunk; split final continuation on paragraph boundaries (`\n\n`) when possible;
  every message ≤ 4096 after entity parsing.
- **Alternatives considered**: MarkdownV2 (escaping is more fragile); regex-only rendering (current
  approach, rejected for nested/partial Markdown); sending raw Markdown (Telegram does not parse it).

## R5. Edit lifecycle and Telegram error handling

- **Decision**: Replace the ad-hoc debouncer with `StreamFlusher`:
  - `isDirty` flag + 400 ms timer (configurable 300–500 ms);
  - `editQueue = editQueue.then(...)` serialization, always rendering the newest snapshot;
  - ignore `400 Bad Request: message is not modified`;
  - on `429` read `parameters.retry_after`, pause the flusher, keep the buffer, resume in order;
  - on `message to edit not found` / deleted message, clear the message id, send a new message with
    header/activity/current body and continue;
  - `finalize()` cancels timers, awaits the queue and flushes the final state.
- **Rationale**: Specification FR-026..FR-030 and Constitution §Architectural Constraints. The current
  `Debouncer` drops a schedule if a run is in flight and has no 429/deleted-message policy.
- **Sources**: Telegram Bot API `editMessageText` (1–4096 chars after entity parsing), `sendMessage`,
  `RetryAfter`/429 semantics; `@grammyjs/transformer-throttler` for the global budget.
- **Alternatives considered**: platform throttler alone (does not guarantee newest-state-wins);
  leading-edge throttle (misses the final state).

## R6. Bot API poll parity

- **Decision**: Mirror the current Bot API 10.5 `sendPoll` contract:
  - question 1–300; options 1–12 (minimum is 1 since Bot API 10.0); option text 1–100;
  - `InputPollOption` with `text_entities` (custom emoji only) and `media`;
  - question/option entities: custom emoji only; explanation/description entities: full formatting
    including `text_link`/`url`;
  - quiz: `correct_option_ids` (monotonically increasing), `allows_multiple_answers` allowed;
  - advanced flags: `allows_revoting`, `shuffle_options`, `allow_adding_options` (not anonymous/quiz),
    `hide_results_until_closes`, `members_only` (channel only), `country_codes` (0–12, `FT` special);
  - timing: `open_period` XOR `close_date`, 5–2 628 000 s;
  - description 0–1024 + `media`; explanation 0–200 with ≤2 line feeds + `explanation_media`;
  - option media types: animation, **link**, live photo, location, photo, sticker, venue, video; no
    audio/document in options; sticker/link only in options;
  - description/explanation media types: animation, audio, document, live photo, location, photo,
    venue, video; no sticker/link.
  There is **no Bot API question media**: `sendPoll.media` is attached to `description`.
- **Rationale**: The feature explicitly requests full current platform parity. The installed
  `@grammyjs/types` 5.2 already exposes these fields, so no custom typings are required, but the shared
  Zod schema remains the runtime authority.
- **Sources**: Bot API `sendPoll`, `InputPollOption`, `InputPollOptionMedia`, `InputPollMedia`,
  `PollMedia`, `MessageEntity`, and `help.getConfig` poll limits (`poll_answers_max=12`,
  `poll_close_period_max=2628000`, `poll_countries_max=12`, `poll_answer_delete_period=300`).
- **Alternatives considered**: basic poll fields only (explicitly rejected in clarification Q3);
  media/link only without advanced flags (rejected); using MTProto for polls (out of stack).

## R7. Reactions and chat actions

- **Decision**: Extend the `Sender` port with `setMessageReaction` and `sendChatAction`.
  - receipt reaction `👀` on the user message; terminal `✅` on success, `❌` on error, remove on
    cancellation; failures are logged and ignored;
  - `sendChatAction('typing')` before the first event, `upload_photo` while OCR is processing;
    refresh every < 5 s while waiting; skip channels because Bot API does not support chat actions
    there.
- **Rationale**: Telegram clears chat actions after 5 s or on a new bot message; reactions give
  immediate acknowledgement independent of the evolving message.
- **Sources**: Bot API `setMessageReaction` (bots can set one non-paid reaction), `sendChatAction`
  (5 s, actions, channels not supported).
- **Alternatives considered**: temporary "thinking" message (spams the conversation);
  no acknowledgement (worse perceived latency).

## R8. HITL structured card and short callbacks

- **Decision**: Extend `HitlSuspensionEventSchema` with optional `summary` (≤200 chars) and `context`
  (≤6 ordered `{label,value}` pairs). The gateway renders:
  `<blockquote>⚠️ <b>Validation requise</b>\nAction : <code>{summary}</code>\nLabel: <b>value</b>…</blockquote>`
  with native inline buttons. Fall back to the existing `prompt` when the structured fields are
  absent. Add a short `callbackId` (12-char base64url) mapped in Redis to the full suspension; callback
  data is `{callbackId}:{action}[:{index}]`, guaranteed ≤64 bytes.
- **Rationale**: Structured fields avoid brittle prompt parsing and make the card testable; the
  indirection satisfies Telegram's 64-byte callback limit without exposing context.
- **Sources**: Bot API `InlineKeyboardButton.callback_data` (1–64 bytes), existing F004 HITL protocol.
- **Alternatives considered**: parse the prompt string (brittle); put JSON in callback_data (too
  large/leaky); reuse the existing full suspension id + action (works only while the id is short, but
  not extensible).

## R9. `/verbose` preference and shared-chat visibility

- **Decision**: Add a per-user `VerbosePreferenceStore` backed by Redis
  (`user:{userId}:verbose`, durable or long TTL). Default off. In private chats `/verbose on|off`
  applies immediately. In groups/channels `/verbose on` first replies with a warning and an inline
  confirmation (`verbose:{userId}:confirm|cancel`); the preference is applied only after the
  requesting user confirms. `/verbose off` applies immediately in all chat types. Verbose activity
  shows truncated arguments (≤200 chars per value, total activity still capped at 1 200) and
  durations, after masking.
- **Rationale**: Specification clarification Q5 accepts that shared chats expose verbose detail to
  all participants; a confirmation warning plus mandatory masking prevents accidental disclosure
  while preserving the chosen per-user behaviour.
- **Alternatives considered**: silently exposing detail in groups (unsafe); blocking verbose in groups
  (rejected by the user in clarification Q5); per-chat preference (different from the chosen
  per-user model).

## R10. URL buttons

- **Decision**: `telegram_attach_url_button` accepts `{ label: 1–64 chars, url: http(s) or tg:// }`.
  Validate with `URL`; reject `javascript:`, `data:`, credentials and malformed URLs before editing.
  Attach a row with `InlineKeyboard.url(label, url)` to the evolving message; if the message does not
  exist yet (tool called before the first text edit), queue the button and attach it when the message
  is created. Each call appends one row; cap at 8 rows to keep the keyboard usable.
- **Rationale**: URL buttons keep links out of the answer text and provide a large, native tap target.
  Queuing avoids losing a button when the tool runs before any assistant text.
- **Sources**: Bot API `InlineKeyboardButton.url` (HTTP or tg:// URL; `tg://user?id=` mention rules).
- **Alternatives considered**: raw URL in text (poor UX, preview noise); Web App buttons (out of
  scope per spec assumptions).

## R11. Testing strategy

- **Decision**: Vitest unit/contract/integration:
  - unit: AST renderer, escaping, HTML chunking, activity cap, stream tail, edit queue (fake timers,
    429, not-modified, deleted message), URL validation, verbose policy, poll schema refinements;
  - contract: AG-UI `TOOL_CALL_*` + client-tool CUSTOM + follow-up message shape; HITL card payload
    and short callback; reaction/chat-action calls; Bot API poll payload fixtures (valid/invalid
    media/link/advanced combinations);
  - integration: mock SSE server driving a full turn through the gateway with `FakeSender` capturing
    sends/edits/reactions/chat actions; follow-up run with a mock Mastra `/run`; HITL decision round
    trip with a memory store; long-answer continuation and 429 injection.
- **Rationale**: The feature is mostly protocol/rendering logic; hermetic tests are fast and cover the
  failure modes without a live Telegram bot.
- **Alternatives considered**: live Telegram e2e (slow/flaky, reserved for manual quickstart); snapshot
  testing only (does not cover ordering/error recovery).

## R12. Dependency and typing decisions

- **Decision**: Add `marked` (AST lexer/tokenizer) and `zod-to-json-schema` to the workspace. Keep
  `@grammyjs/types` 5.2 as the Bot API type source; it already includes the current poll fields. Use
  `zod` schemas for runtime validation and generate AG-UI JSON Schema from them.
- **Rationale**: Avoid hand-written JSON Schema drift and regex Markdown parsing; the installed grammY
  types are already aligned with Bot API 10.5.
- **Alternatives considered**: `markdown-it` (also viable; `marked` has a smaller API for
  lexer+renderer); `zod` v4 native JSON Schema (would be a larger upgrade; `zod-to-json-schema` fits
  the current version); manual schema duplication (rejected).
