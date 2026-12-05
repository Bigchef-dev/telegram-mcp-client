# Quickstart & Validation Guide — Telegram AG-UI Rendering

**Feature**: 005-telegram-agui-rendering
**Purpose**: Prove the feature end-to-end without a live Telegram account. All scenarios are covered
by Vitest unit/contract/integration tests; a manual Telegram smoke test is optional.

## Prerequisites

- Node.js 22+, pnpm 10 (`corepack enable` if needed).
- No real Telegram token or Mastra key is required for the automated tests.
- Optional manual smoke test: a test bot token and a Mastra server with `MISTRAL_API_KEY`.

## Setup

```bash
pnpm install
```

## Quality gates

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm audit
```

## Focused test commands

```bash
# Rendering / edit lifecycle
pnpm vitest run apps/telegram-gateway/tests/unit/renderer.spec.ts \
  apps/telegram-gateway/tests/unit/markdown.spec.ts \
  apps/telegram-gateway/tests/unit/html-chunker.spec.ts \
  apps/telegram-gateway/tests/unit/debouncer.spec.ts

# Client tools / follow-up / HITL / feedback / verbose
pnpm vitest run apps/telegram-gateway/tests/contract/client-tools.spec.ts \
  apps/telegram-gateway/tests/unit/tools-registry.spec.ts \
  apps/telegram-gateway/tests/integration/client-tools.spec.ts \
  apps/telegram-gateway/tests/unit/hitl-callbacks.spec.ts \
  apps/telegram-gateway/tests/unit/sender-feedback.spec.ts \
  apps/telegram-gateway/tests/unit/verbose.spec.ts

# Shared schemas
pnpm vitest run packages/shared/tests/contracts/telegram-outbound.spec.ts \
  packages/shared/tests/contracts/telegram-poll.spec.ts \
  packages/shared/tests/contracts/client-tools.spec.ts

# End-to-end quickstart harness
pnpm vitest run apps/telegram-gateway/tests/integration/rendering-e2e.spec.ts
```

> The harness in `apps/telegram-gateway/tests/integration/rendering-e2e.spec.ts` covers scenarios 1–8 end-to-end with `FakeSender`.

## Scenario 1 — One evolving message with activity and final formatting

1. Start a mock SSE run that emits `TOOL_CALL_START`, `TOOL_CALL_END`, several
   `TEXT_MESSAGE_CONTENT` deltas including partial Markdown, then `RUN_FINISHED`.
2. Assert exactly one `sendMessage` with the header, a collapsed `<blockquote expandable>` activity
   block, escaped streaming text and `▍`.
3. Assert the final edit removes the cursor, renders `<b>/<i>/<code>/<pre>/<a>` correctly, degrades
   tables/images/raw HTML, and sets `link_preview_options.is_disabled`.
4. Provide an answer >4 096 chars; assert the first message keeps header/activity/first chunk and the
   remaining paragraphs arrive as ordered replies with no content loss.

**Expected**: SC-001..SC-004, SC-013.

## Scenario 2 — Full poll parity

1. Invoke `telegram_send_poll` with:
   - question/description, description media, option media and an option link,
   - quiz mode with two correct IDs, explanation + explanation media,
   - `allows_revoting`, `shuffle_options`, `hide_results_until_closes`, `members_only`,
     `country_codes` (channel context).
2. Assert the grammY `sendPoll` call carries `InputPollOption[]`, `question_entities`,
   `description`/`media`, `explanation_media`, `correct_option_ids` and the advanced flags.
3. Submit invalid variants (open+close, no correct ID, out-of-range ID, audio/document option media,
   link/sticker description media, >12 options); assert no `sendPoll` is called and the error is
   explicit.

**Expected**: SC-012; [telegram-poll.md](./contracts/telegram-poll.md).

## Scenario 3 — Client tool execution and follow-up

1. Mock the agent server to emit `TOOL_CALL_*` + CUSTOM `telegram.client-tool` for
   `telegram_send_poll`, then `RUN_FINISHED` with `pendingClientTools`.
2. Assert the gateway calls `sendPoll` exactly once, captures `pollId`, records the activity result,
   and posts a follow-up `/run`.
3. Inspect the follow-up body against
   [agui-run-input.schema.json](./contracts/agui-run-input.schema.json): it must contain the
   assistant tool-call message **and** the `role:"tool"` result with `toolCallId`.
4. Replay the same `TOOL_CALL_END`/follow-up; assert no second `sendPoll`.

**Expected**: SC-006, SC-007; [client-tools.md](./contracts/client-tools.md).

## Scenario 4 — URL button

1. Invoke `telegram_attach_url_button` with a valid `https://` URL and a `tg://` URL.
2. Assert `editMessageReplyMarkup` attaches the button under the evolving message; if the tool runs
   before the message exists, assert it is queued and attached on creation.
3. Submit `javascript:`, `data:`, credential-bearing or malformed URLs; assert rejection before any
   edit.

**Expected**: [telegram-rendering.md](./contracts/telegram-rendering.md).

## Scenario 5 — HITL structured card

1. Emit a `telegram.hitl` event with `summary` + ordered `context`.
2. Assert the prompt contains the warning blockquote, action summary, context labels/values and the
   correct inline keyboard; all dynamic values escaped.
3. Tap a button from another account/chat/message; assert rejection. Tap as the initiator; assert
   `POST /hitl` and the card edit to the outcome.
4. Restart the gateway between prompt and decision (memory Redis store); assert the decision still
   resolves. Let another prompt expire; assert the expiry edit and terminal run state.

**Expected**: SC-008; [hitl-card.md](./contracts/hitl-card.md).

## Scenario 6 — Reactions and chat actions

1. Send a text message; assert `setMessageReaction(👀)` before the first token and `✅` on success.
2. Send an image requiring OCR; assert `sendChatAction("upload_photo")`; text uses `"typing"`.
3. Cancel with `/stop`; assert the reaction is removed and the header shows `(Interrompu)`.
4. Make the reaction API throw; assert the answer still proceeds.

**Expected**: SC-005; [telegram-rendering.md](./contracts/telegram-rendering.md).

## Scenario 7 — `/verbose`

1. Default: activity shows labels only, no args/durations; block is collapsed.
2. Private chat `/verbose on`: next turn shows masked/truncated args + durations; block remains
   collapsed. `/verbose off` removes detail.
3. Group/channel `/verbose on`: assert warning + Confirm/Cancel; only the requesting user can confirm;
   after confirmation, detail is visible to all participants but masked.
4. Restart; assert the preference persists.

**Expected**: SC-010; [telegram-rendering.md](./contracts/telegram-rendering.md).

## Scenario 8 — Resilience

1. Inject a slow edit followed by a newer delta; assert the newest state wins.
2. Return `400 message is not modified`; assert no failure.
3. Return `429` with `retry_after: 2`; assert edits pause, buffered deltas survive, and delivery
   completes.
4. Delete the evolving message mid-run; assert the remaining content is delivered in a new message.

**Expected**: SC-009, SC-014.

## Manual Telegram smoke test (optional)

1. Configure a test bot and a local Mastra server (see `README.md`).
2. Ask: “Crée un sondage avec une image et un lien vers la doc.”
3. Verify: one evolving message, activity block, native poll with media/link, final formatting, and a
   URL button under the answer.
4. Toggle `/verbose on` in a group; confirm the warning and masking.
5. Trigger a calendar validation; verify the structured card and that another user cannot decide.

## Traceability

| Spec | Contract / test |
|------|-----------------|
| FR-001..FR-011 | [telegram-rendering.md](./contracts/telegram-rendering.md), scenarios 1/8 |
| FR-012..FR-020 | [client-tools.md](./contracts/client-tools.md), scenarios 2/3/4 |
| FR-021..FR-025 | [hitl-card.md](./contracts/hitl-card.md), scenario 5 |
| FR-026..FR-031 | [telegram-rendering.md](./contracts/telegram-rendering.md), scenarios 1/8 |
| FR-032..FR-034 | [client-tools.md](./contracts/client-tools.md), trace assertions |
| SC-001..SC-014 | scenarios 1–8 |
