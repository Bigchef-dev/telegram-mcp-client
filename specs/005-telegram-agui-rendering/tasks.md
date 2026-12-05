---

description: "Task list for Telegram AG-UI rendering and native interactions"
---

# Tasks: Telegram AG-UI Rendering & Native Interaction Experience

**Input**: Design documents from `/specs/005-telegram-agui-rendering/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Included. The project constitution requires Vitest unit/contract tests for every code task, and the spec/plan define rendering, client-tool, HITL, feedback and verbose test obligations.

**Organization**: Tasks are grouped by user story so each story can be implemented and tested independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: `[US1]`…`[US5]` for user-story phases only
- Every task includes an exact repository-relative file path

## Path Conventions

- Monorepo: `packages/shared/`, `apps/telegram-gateway/`, `apps/mastra-server/`
- Tests: `packages/shared/tests/`, `apps/telegram-gateway/tests/`, `apps/mastra-server/tests/`
- Feature docs: `specs/005-telegram-agui-rendering/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the two small dependencies and shared limits/test scaffolding used by every story.

- [X] T001 Add `zod-to-json-schema` 3.25 to `packages/shared/package.json` and `marked` 18.x to `apps/telegram-gateway/package.json`, then run `pnpm install` to update `pnpm-lock.yaml`.
- [X] T002 Create shared Telegram limits in `packages/shared/src/contracts/telegram-limits.ts`: `MAX_MESSAGE_LENGTH=4096`, `ACTIVITY_MAX_CHARS=1200`, `ANSWER_RESERVE_CHARS=2000`, `STREAM_SAFETY_MARGIN=200`, `CALLBACK_MAX_BYTES=64`; export them from `packages/shared/src/index.ts`.
- [X] T003 [P] Extend `apps/telegram-gateway/tests/helpers.ts` with a `FakeSender` that captures `editMessageReplyMarkup`, `sendChatAction` and `setMessageReaction`, plus `MemUserPreferenceStore` and `testConfig` values for `sourceMessageId`, `chatType` and `verbose`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared contracts and ports that MUST exist before any user story.

**⚠️ CRITICAL**: No user-story implementation can start until this phase is complete.

> **TDD note**: write the shared contract tests in T013 first (red), then implement T004–T012 (green).

- [X] T004 [P] Create the closed client-tool catalogue in `packages/shared/src/contracts/client-tools.ts`: `telegram_send`, `telegram_send_poll`, `telegram_attach_url_button`, `telegram_confirm_action`, `telegram_select_option`; each with `mode: "client" | "server-suspend"`, description, Zod input/output schemas, and a `toJsonSchema()` helper using `zod-to-json-schema`; export `CLIENT_TOOL_NAMES`, `isClientToolName`, `clientToolDefinition` and `ClientToolDefinition`.
- [X] T005 [P] Extend `packages/shared/src/contracts/agui-events.ts` with `TOOL_CALL_ARGS`, `ToolCallArgsEvent`, `isToolCallArgs`, `TELEGRAM_CLIENT_TOOL_EVENT='telegram.client-tool'`, `isClientToolEvent`, and optional `pendingClientTools` typing on a run-finished event guard.
- [X] T006 [P] Extend `packages/shared/src/contracts/telegram-outbound.ts` with the full Bot API 10.5 poll payload: `questionEntities`, `PollOptionInput[]` with `textEntities`/`media`, `descriptionMedia`, `explanationMedia`, `allowsRevoting`, `shuffleOptions`, `allowAddingOptions`, `hideResultsUntilCloses`, `membersOnly`, `countryCodes`, `correctOptionIds`, `isClosed`; add the option/description media unions and `OutboundSendResult` with `pollId`; validate every rule in `contracts/telegram-poll.md`.
- [X] T007 Extend `packages/shared/src/contracts/run-trace.ts` with `ClientToolResultSchema`, `RenderRecordSchema`, `ReactionRecordSchema`, `ChatActionRecordSchema` and the new `RunTrace` arrays; update `packages/shared/src/trace/mask.ts` and `packages/shared/tests/trace/outbound-mask.spec.ts` to mask tool arguments, HITL context and poll metadata.
- [X] T008 [P] Extend `packages/shared/src/hitl/protocol.ts` with optional `summary` (≤200) and `context` (`≤6` ordered `{label ≤40, value ≤200}`) and keep the existing `prompt` fallback; export the updated schema/type and update `packages/shared/src/hitl/catalog.ts` if the catalogue needs shared HITL names.
- [X] T009 [P] Extend `packages/shared/src/ports/core-session-store.ts` `SessionMessage` with `id`, `toolCallId`, `toolName`, `toolCalls` and `error`; update `apps/telegram-gateway/src/session/redis-core-session-store.ts` and `apps/telegram-gateway/tests/helpers.ts` (MemSessionStore) to persist/replay the structured transcript.
- [X] T010 [P] Create `packages/shared/src/ports/user-preference-store.ts` and `apps/telegram-gateway/src/session/redis-user-preference-store.ts` for per-user `/verbose` (`user:{userId}:verbose`, default false, durable or long TTL); export the port from `packages/shared/src/index.ts`.
- [X] T011 [P] Extend `apps/telegram-gateway/src/egress/sender.ts` and `packages/shared/src/ports/telegram-interactions.ts` with `editMessageReplyMarkup`, `sendChatAction`, `setMessageReaction`, `link_preview_options` and `reply_markup` support; update `apps/telegram-gateway/src/bot/bot.ts` `createGrammySender`.
- [X] T012 Extend `packages/shared/src/contracts/agent.ts` so `AgentTarget.tools` accepts the AG-UI `ClientToolDefinition[]` (or a validated name list) instead of only `string[]`, and update `apps/telegram-gateway/src/auth/resolver.ts` plus `packages/shared/src/access/policy.ts` to expose the closed catalogue + authorized HITL tools.
- [X] T013 Add shared contract tests for T004–T012 in `packages/shared/tests/contracts/client-tools.spec.ts`, `packages/shared/tests/contracts/telegram-poll.spec.ts`, `packages/shared/tests/contracts/run-trace.spec.ts` and `packages/shared/tests/hitl/protocol.spec.ts`; ensure they fail before implementation where applicable.

**Checkpoint**: Shared schemas, ports, sessions and Telegram interaction surface are ready; user stories can start.

---

## Phase 3: User Story 1 — Follow an agent's work in one evolving message (Priority: P1) 🎯 MVP

**Goal**: Stream escaped text with the agent header, capped collapsible activity and cursor; final-render Markdown through an AST; split long answers into ordered continuation messages.

**Independent Test**: Drive a mock SSE stream with tools and a long Markdown answer; assert one evolving message, activity statuses, no parse errors, final Telegram-safe HTML and ordered chunks with no loss.

### Tests for User Story 1

- [X] T014 [P] [US1] Add unit tests in `apps/telegram-gateway/tests/unit/markdown-ast.spec.ts` for supported/unsupported Markdown, escaping, nested emphasis, code blocks, links, tables/images/raw HTML and paragraph boundaries.
- [X] T015 [P] [US1] Add unit tests in `apps/telegram-gateway/tests/unit/activity-block.spec.ts` for icons `⚙️/⏳/✅/⛔`, agent attribution, the 1 200-character cap, `/verbose` detail, masking and unchanged collapse state.
- [X] T016 [P] [US1] Add unit tests in `apps/telegram-gateway/tests/unit/stream-flusher.spec.ts` for 300–500 ms coalescing, serialized edits (newest wins), `message is not modified`, 429 `retry_after`, deleted-message recovery and finalize.
- [X] T017 [P] [US1] Add contract tests in `apps/telegram-gateway/tests/contract/rendering.spec.ts` for the streaming → final sequence, cursor removal, `link_preview_options.is_disabled`, long-answer continuation and interrupted/error headers.

### Implementation for User Story 1

- [X] T018 [P] [US1] Implement `apps/telegram-gateway/src/egress/markdown-ast.ts` with `marked` lexer/tokenizer and a Telegram HTML renderer (`<b>`, `<i>`, `<u>`, `<s>`, `<code>`, `<pre>`, `<a>`, `<blockquote>`), escaping all text and degrading unsupported constructs.
- [X] T019 [P] [US1] Implement `apps/telegram-gateway/src/egress/activity-block.ts` with status icons, optional `[agent]` attribution, 1 200-character cap, `/verbose` arguments/durations, masking and a `truncated` marker.
- [X] T020 [P] [US1] Implement `apps/telegram-gateway/src/egress/stream-flusher.ts` with the serialized edit queue, dirty flag, 400 ms timer, 429 pause, not-modified handling, deleted-message recovery and finalization.
- [X] T021 [US1] Extend `apps/telegram-gateway/src/egress/html.ts` with final HTML-aware chunking that preserves open tags, entities and link/code boundaries and splits at paragraph boundaries when possible (depends T018).
- [X] T022 [US1] Rewrite `apps/telegram-gateway/src/egress/renderer.ts` as `TelegramStreamRenderer` with `streaming`/`final` modes, header states, visible-tail truncation (`… [suite en cours]`), activity cap, cursor, final AST render and continuation messages (depends T018–T021).
- [X] T023 [US1] Extend `apps/telegram-gateway/src/ingress/run-orchestrator.ts` to map `TOOL_CALL_START`/`TOOL_CALL_ARGS`/`TOOL_CALL_END` and `ACTIVITY_*` into activity steps with running/done/error statuses and call `finalize()` exactly once (depends T022).
- [X] T024 [US1] Update `apps/telegram-gateway/src/ingress/message.handler.ts` to construct `TelegramStreamRenderer` with `sourceMessageId`, `chatType`, `agentName`, `debounceMs` and the per-user verbose flag (default false until US5), and pass the final status (depends T022).
- [X] T025 [US1] Run the US1 unit/contract tests plus `pnpm typecheck`; fix failures and confirm the MVP scenario in `specs/005-telegram-agui-rendering/quickstart.md` scenario 1.

**Checkpoint**: US1 is independently demonstrable: one message, activity, safe stream, final formatting and long-answer continuation.

---

## Phase 4: User Story 2 — Trigger native Telegram interactions from the agent (Priority: P1)

**Goal**: Execute a closed catalogue of native client tools in the gateway, send exactly once, and continue the agent with a follow-up run carrying the assistant tool call and the tool result.

**Independent Test**: Mock `TOOL_CALL_*` + `telegram.client-tool` for a poll and a URL button; assert native sends, `pollId`, activity status, one follow-up `/run` with `role:"tool"` messages, dedupe and legacy `telegram.outbound` rejection.

### Tests for User Story 2

- [X] T026 [P] [US2] Add contract tests in `apps/telegram-gateway/tests/contract/client-tools.spec.ts` for the tool catalogue definitions, `telegram.client-tool` event, `pendingClientTools`, follow-up body against `contracts/agui-run-input.schema.json`, and legacy-path rejection.
- [X] T027 [P] [US2] Add unit tests in `apps/telegram-gateway/tests/unit/tools-registry.spec.ts` for closed-catalogue validation, unknown/unauthorized tools, URL validation, exactly-once dedupe and error results.
- [X] T028 [P] [US2] Add full poll schema tests in `packages/shared/tests/contracts/telegram-poll.spec.ts` for valid media/link/advanced combinations and every invalid combination in `contracts/telegram-poll.md`.
- [X] T029 [P] [US2] Add grammY poll sender tests in `apps/telegram-gateway/tests/unit/grammy-poll-sender.spec.ts` asserting `InputPollOption[]`, `question_entities`, `description`/`media`, `explanation_media`, `correct_option_ids`, advanced flags and returned `pollId`.
- [X] T030 [P] [US2] Add integration tests in `apps/telegram-gateway/tests/integration/client-tools.spec.ts` for a native poll, URL button queue/attach, follow-up result and failed-tool recovery.

### Implementation for User Story 2

- [X] T031 [P] [US2] Implement `apps/mastra-server/src/tools/client-tools.ts` with Mastra client-tool definitions for `telegram_send`, `telegram_send_poll` and `telegram_attach_url_button` (input/output schemas, **no `execute`**) and HITL tool definitions kept server-suspend.
- [X] T032 [US2] Extend `apps/mastra-server/src/main.ts`: accept AG-UI tool definitions, validate them against the closed catalogue, pass native entries via `streamVNext(..., { clientTools })`, emit `TOOL_CALL_ARGS`/`TOOL_CALL_END` + `CUSTOM telegram.client-tool`, add `pendingClientTools` to `RUN_FINISHED`, and route follow-up requests containing `role:"tool"` messages into `streamVNext` (depends T031).
- [X] T033 [US2] Update `apps/mastra-server/src/agents/factory.ts` and `apps/mastra-server/src/tools/telegram-outbound.tool.ts`: remove the server-side `telegram_outbound`/`telegram_send_poll` execute path and `onOutbound` CUSTOM emission; keep the agent instructions pointing at the catalogue tools.
- [X] T034 [P] [US2] Implement `apps/telegram-gateway/src/tools/tools-registry.ts`: parse/validate tool arguments, execute `telegram_send`/`telegram_send_poll` via the outbound dispatcher, record results, and dedupe on `client-tool:{toolCallId}:done`.
- [X] T035 [P] [US2] Implement `apps/telegram-gateway/src/tools/url-button.ts`: validate HTTP(S)/`tg://` URLs, attach via `editMessageReplyMarkup`, queue before the evolving message exists, and cap at 8 rows.
- [X] T036 [P] [US2] Extend `apps/telegram-gateway/src/outbound/grammy-senders/index.ts` for full poll parity: `InputPollOption[]`, question/option/description/explanation entities, description media, option media/link, explanation media, `correct_option_ids`, advanced flags, and return `pollId` from `message.poll.id`.
- [X] T037 [US2] Extend `apps/telegram-gateway/src/ingress/run-orchestrator.ts` to collect `pendingClientTools`, execute via T034/T035 under the active lock, build the assistant tool-call + tool-result transcript, and start the follow-up run on the same `threadId`/logical turn (depends T034–T036).
- [X] T038 [US2] Update `apps/telegram-gateway/src/ingress/message.handler.ts` to append the structured tool transcript to session history, reuse the same per-thread lock across follow-ups, and stop when no pending tools remain (depends T037).
- [X] T039 [US2] Extend `apps/telegram-gateway/src/trace/run-trace-builder.ts` to record client tool calls/results, `pollId`, native message ids and legacy-outbound rejections, with masking (depends T007, T037).
- [X] T040 [US2] Remove/repurpose the legacy `telegram.outbound` handler in `apps/telegram-gateway/src/ingress/run-orchestrator.ts` and update `apps/telegram-gateway/tests/contract/outbound-event.spec.ts` to assert rejection, no native send, user notice and trace record.
- [X] T041 [US2] Run US2 unit/contract/integration tests plus `pnpm typecheck`; confirm quickstart scenarios 2–4.

**Checkpoint**: US2 is independently demonstrable: native poll/button, exactly-once execution, follow-up tool result, no legacy sends.

---

## Phase 5: User Story 3 — Validate sensitive actions with a clear, safe prompt (Priority: P2)

**Goal**: Render a structured HITL card with summary/context and native buttons; enforce initiating-user/chat/message authorization, short callback ids, restart survival and expiry.

**Independent Test**: Emit a `telegram.hitl` event with summary/context; assert the card, keyboard, wrong-user rejection, decision round trip, restart survival and expiry.

### Tests for User Story 3

- [X] T042 [P] [US3] Add contract tests in `apps/telegram-gateway/tests/contract/hitl-card.spec.ts` for the structured payload, escaped card HTML, context order, confirm/select keyboards and fallback prompt.
- [X] T043 [P] [US3] Extend `apps/telegram-gateway/tests/unit/hitl-callbacks.spec.ts` for short `callbackId` mapping (≤64 bytes), wrong user/chat/message rejection, restart survival and expiry.

### Implementation for User Story 3

- [X] T044 [P] [US3] Extend HITL tool inputs and suspension emission: `apps/mastra-server/src/tools/hitl.tool.ts` accepts optional `summary`/`context`, and `apps/mastra-server/src/main.ts` includes them in `telegram.hitl` (depends T008).
- [X] T045 [US3] Extend `apps/telegram-gateway/src/hitl/store.ts` with `callbackId`, `summary` and `context`; rewrite `apps/telegram-gateway/src/hitl/callbacks.ts` to render the blockquote card, use `{callbackId}:{action}[:{index}]`, enforce user/chat/message/expiry, and edit to the outcome (depends T008, T011).
- [X] T046 [US3] Update `apps/telegram-gateway/src/ingress/run-orchestrator.ts` and `apps/telegram-gateway/src/ingress/message.handler.ts` to pass the structured HITL event to the presenter and keep the evolving answer/activity intact (depends T045).
- [X] T047 [US3] Run US3 contract/unit tests plus `pnpm typecheck`; confirm quickstart scenario 5.

**Checkpoint**: HITL cards are safe, structured, restart-safe and independently testable.

---

## Phase 6: User Story 4 — Know immediately that the bot is working (Priority: P3)

**Goal**: Add receipt/terminal reactions and chat actions (typing/upload_photo), including cancellation/error states and channel limitations.

**Independent Test**: Send text, OCR and `/stop`; assert reactions and chat actions, terminal header state and silent reaction failures.

### Tests for User Story 4

- [X] T048 [P] [US4] Add unit tests in `apps/telegram-gateway/tests/unit/sender-feedback.spec.ts` for `setMessageReaction` stages, `sendChatAction` actions, channel skip and ignored failures.
- [X] T049 [P] [US4] Add integration tests in `apps/telegram-gateway/tests/integration/feedback.spec.ts` for receipt before the first token, success/error/cancel reactions and OCR `upload_photo`.

### Implementation for User Story 4

- [X] T050 [US4] Implement `apps/telegram-gateway/src/ingress/feedback.ts` (or extend `message.handler.ts`) with `👀` receipt, `✅` success, `❌` error, remove-on-cancel, 5-second chat-action refresh and channel skip (depends T011).
- [X] T051 [US4] Wire feedback into `apps/telegram-gateway/src/ingress/message.handler.ts` and `apps/telegram-gateway/src/egress/renderer.ts`: pass `sourceMessageId`/`chatType`, choose `upload_photo` for OCR, and set terminal header/reaction states (depends T050).
- [X] T052 [US4] Run US4 unit/integration tests plus `pnpm typecheck`; confirm quickstart scenario 6.

**Checkpoint**: Users get immediate, non-blocking feedback without affecting the answer.

---

## Phase 7: User Story 5 — Control diagnostic verbosity per user (Priority: P4)

**Goal**: `/verbose` default off, per-user persistence, private immediate toggle, group/channel warning + confirmation, masked/truncated activity detail.

**Independent Test**: Toggle `/verbose` in private and group chats; assert default off, detail only, warning/confirm in groups, masking, persistence and unchanged collapse state.

### Tests for User Story 5

- [X] T053 [P] [US5] Add unit tests in `apps/telegram-gateway/tests/unit/verbose.spec.ts` for preference default/persistence, private immediate apply, group confirmation and masking/truncation.
- [X] T054 [P] [US5] Add contract tests in `apps/telegram-gateway/tests/contract/verbose.spec.ts` for the `/verbose` command responses, short callback data and only-initiator confirmation.

### Implementation for User Story 5

- [X] T055 [US5] Implement the Redis preference store in `apps/telegram-gateway/src/session/redis-user-preference-store.ts` against `packages/shared/src/ports/user-preference-store.ts` (depends T010).
- [X] T056 [US5] Implement `apps/telegram-gateway/src/commands/verbose.ts` with `/verbose`, `/verbose on`, `/verbose off`, private immediate apply, group/channel warning + Confirm/Cancel, and callback `verbose:{userId}:confirm|cancel` (≤64 bytes) (depends T055).
- [X] T057 [US5] Register `/verbose` and its callback in `apps/telegram-gateway/src/bot/bot.ts`; update `apps/telegram-gateway/src/commands/help.ts` (depends T056).
- [X] T058 [US5] Pass the verbose flag into `apps/telegram-gateway/src/ingress/message.handler.ts` and `apps/telegram-gateway/src/egress/activity-block.ts`, ensuring arguments are masked/truncated and collapse state is unchanged (depends T056, T019).
- [X] T059 [US5] Run US5 unit/contract tests plus `pnpm typecheck`; confirm quickstart scenario 7.

**Checkpoint**: Verbose diagnostics work per user without changing the activity block's existence/collapse state.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, trace coverage, full regression and quickstart validation.

- [X] T060 [P] Update `README.md` and `config/system.yaml` documentation for the closed tool catalogue, `/verbose`, activity/answer limits, HITL card and the removed `telegram.outbound` path; keep secrets as `${VAR}` references only.
- [X] T061 [P] Extend `apps/telegram-gateway/tests/contract/run-trace.spec.ts` and `packages/shared/tests/trace/outbound-mask.spec.ts` for client tools, render records, reactions/chat actions, HITL context and poll metadata; assert no secrets are persisted.
- [X] T062 [P] Add a full quickstart harness in `apps/telegram-gateway/tests/integration/rendering-e2e.spec.ts` covering scenarios 1–8 with the mock SSE server and `FakeSender`.
- [X] T063 Remove obsolete `telegram.outbound` implementation/tests or convert them to the rejection contract; update `apps/telegram-gateway/src/ingress/run-orchestrator.ts` imports and `apps/mastra-server/src/agents/factory.ts` tool registration.
- [X] T064 Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm audit`; fix all failures and record the commands/results in the PR description.
- [X] T065 Validate `specs/005-telegram-agui-rendering/quickstart.md` scenarios 1–8 against the implementation and update any stale command/path.
- [X] T066 Final traceability pass: map FR-001…FR-034 and SC-001…SC-014 to tests/contracts in `specs/005-telegram-agui-rendering/tasks.md` or the PR notes; confirm no `NEEDS CLARIFICATION` or placeholder remains.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Starts immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **US1 (Phase 3)**: Depends on Foundational; MVP.
- **US2 (Phase 4)**: Depends on Foundational; integrates with US1 renderer/message lifecycle for full follow-up rendering.
- **US3 (Phase 5)**: Depends on Foundational + US1 message lifecycle.
- **US4 (Phase 6)**: Depends on Foundational + US1 renderer/message lifecycle.
- **US5 (Phase 7)**: Depends on Foundational + US1 activity block.
- **Polish (Phase 8)**: Depends on all desired stories.

### User Story Dependencies

- **US1 (P1)**: No dependency on other stories after Foundational. Delivers the MVP.
- **US2 (P1)**: Can start after Foundational; its integration tasks T037/T038 depend on US1 T022/T023.
- **US3 (P2)**: Can start after Foundational; T046 depends on US1 T022/T023.
- **US4 (P3)**: Can start after Foundational; T051 depends on US1 T022/T023.
- **US5 (P4)**: Can start after Foundational; T058 depends on US1 T019/T022.

### Within Each Story

- Write/extend the listed tests first and confirm they fail.
- Shared contracts/ports before services.
- Services before integration/wiring.
- Story test/validation task last.
- Commit after each task or logical group.

### Parallel Opportunities

- Setup: T003 can run parallel with T001/T002 once manifests are touched.
- Foundational: T004, T005, T006, T008, T009, T010, T011, T012 touch different files and can run in parallel; T007 depends on T004/T006; T013 follows.
- US1: tests T014–T017 in parallel; implementations T018–T020 in parallel; T021/T022 follow; T023/T024 follow.
- US2: tests T026–T030 in parallel; T031/T034/T035/T036 in parallel; T032 follows T031; T033 independent; T037 follows T034–T036; T038/T039/T040 follow T037.
- US3: T042/T043 in parallel; T044/T045 in parallel; T046 follows.
- US4: T048/T049 in parallel; T050 then T051.
- US5: T053/T054 in parallel; T055 then T056/T057; T058 follows T056/T019.

---

## Parallel Example: User Story 1

```bash
# Tests first (different files)
Task: "Add markdown AST unit tests in apps/telegram-gateway/tests/unit/markdown-ast.spec.ts"
Task: "Add activity block unit tests in apps/telegram-gateway/tests/unit/activity-block.spec.ts"
Task: "Add stream flusher unit tests in apps/telegram-gateway/tests/unit/stream-flusher.spec.ts"
Task: "Add rendering contract tests in apps/telegram-gateway/tests/contract/rendering.spec.ts"

# Independent implementations
Task: "Implement markdown-ast.ts"
Task: "Implement activity-block.ts"
Task: "Implement stream-flusher.ts"
```

## Parallel Example: User Story 2

```bash
# Tests
Task: "Add client-tool contract tests in apps/telegram-gateway/tests/contract/client-tools.spec.ts"
Task: "Add tools-registry unit tests in apps/telegram-gateway/tests/unit/tools-registry.spec.ts"
Task: "Add poll schema tests in packages/shared/tests/contracts/telegram-poll.spec.ts"
Task: "Add grammY poll sender tests in apps/telegram-gateway/tests/unit/grammy-poll-sender.spec.ts"

# Independent implementations
Task: "Implement Mastra client tool definitions in apps/mastra-server/src/tools/client-tools.ts"
Task: "Implement gateway tools-registry.ts"
Task: "Implement url-button.ts"
Task: "Extend grammy poll sender"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational (contracts/ports/tests).
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: run US1 tests and quickstart scenario 1.
5. Deploy/demo the single evolving message renderer.

### Incremental Delivery

1. Setup + Foundational → shared contracts ready.
2. US1 → safe progressive rendering (MVP).
3. US2 → native polls/buttons + follow-up tool results.
4. US3 → structured HITL cards.
5. US4 → reactions/chat actions.
6. US5 → `/verbose`.
7. Polish → docs, trace coverage, full quality suite.

### Parallel Team Strategy

- One developer owns shared contracts/ports (Phase 2).
- After Phase 2:
  - Developer A: US1 rendering/edits.
  - Developer B: US2 Mastra client tools + gateway execution (integration after US1 renderer).
  - Developer C: US3 HITL card + US5 verbose.
  - Developer D: US4 feedback + integration tests.
- Integrate follow-up/client-tool tests after US1 T022/T023.

---

## Notes

- `[P]` tasks use different files and can run in parallel.
- Every code task includes or is paired with Vitest unit/contract tests per the constitution.
- No task may reintroduce `telegram.outbound` or execute an arbitrary agent tool.
- Keep `questionMedia` out of the Bot API poll payload; use `descriptionMedia`.
- Verify tests fail before implementation, and commit after each logical group.


## Traceability

| Requirements | Primary evidence |
|---|---|
| FR-001..FR-011 (streaming/final render) | `apps/telegram-gateway/tests/unit/renderer.spec.ts`, `tests/unit/markdown-ast.spec.ts`, `tests/unit/stream-flusher.spec.ts`, `tests/contract/rendering.spec.ts`, `tests/integration/rendering-e2e.spec.ts` |
| FR-012..FR-020 (client tool catalogue/follow-up) | `packages/shared/tests/contracts/client-tools.spec.ts`, `tests/unit/tools-registry.spec.ts`, `tests/integration/client-tools.spec.ts`, `tests/unit/grammy-poll-sender.spec.ts` |
| FR-021..FR-025 (HITL cards) | `tests/unit/hitl-callbacks.spec.ts`, `packages/shared/tests/contracts/telegram-poll.spec.ts`, `tests/contract/run-trace.spec.ts` |
| FR-026..FR-031 (activity/feedback) | `tests/unit/activity-block.spec.ts`, `tests/unit/sender-feedback.spec.ts`, `tests/integration/feedback.spec.ts` |
| FR-032..FR-034 (trace/poll metadata) | `tests/contract/run-trace.spec.ts`, `packages/shared/tests/trace/outbound-mask.spec.ts` |
| SC-001..SC-014 | `tests/integration/rendering-e2e.spec.ts` scenarios 1–8 plus the focused suites above |
