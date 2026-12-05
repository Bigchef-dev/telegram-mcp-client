# Feature Specification: Telegram AG-UI Rendering & Native Interaction Experience

**Feature Branch**: `005-telegram-agui-rendering`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: "Deux passes de rendu Telegram pour les flux AG-UI : texte streamé échappé avec en-tête d'agent et bloc d'activité repliable, rendu Markdown final sûr pour Telegram, outils clients pour les envois natifs (sondages, boutons URL), cycle d'édition fiable, cartes HITL, réactions et indicateurs de saisie, et commande `/verbose` par utilisateur."

## Clarifications

### Session 2026-12-05

- Q: Which scope should this feature cover? → A: All three blocks — two-pass rendering, client-side tool routing, and the five UX improvements.
- Q: How should native Telegram sends be triggered after this feature? → A: Client-declared tools replace the legacy `telegram.outbound` CUSTOM event as the only supported path.
- Q: What are the default UX behaviors? → A: Receipt reactions are ON by default; `/verbose` is OFF by default.
- Q: How should native Telegram sends be exposed as client tools? → A: A closed, gateway-owned catalogue with one generic `telegram_send` tool (kind + validated payload) plus specialised `telegram_send_poll` and `telegram_attach_url_button` tools.
- Q: Where should the structured content of a human-validation card come from? → A: Optional typed summary and context fields on the existing suspension payload, with the current prompt text as fallback.
- Q: Which poll/quiz capabilities must the specialised poll tool support? → A: Full current platform parity, including description media, option media and links, quiz explanation media, description, and the newer advanced flags. Platform note: the Bot API has no question media; `sendPoll.media` is attached to the description.
- Q: How should `/verbose` affect the collapsible activity block? → A: Detail-only: it adds truncated arguments and durations, but does not change the block's collapse state or whether it exists.
- Q: In group chats, should `/verbose` show tool arguments and durations to every participant? → A: Yes — the per-user preference applies in all chat types, so verbose detail is visible to all participants in group/channel chats; sensitive values remain masked and the gateway warns before enabling it there.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Follow an agent's work in one evolving message (Priority: P1)

A user sends a request. The bot immediately shows one message containing the active agent's name, a collapsible activity block listing tool calls and delegations with running/done/error indicators, and the answer appearing progressively with a discreet cursor. The activity block remains an expandable block, collapsed by default and expanded only by explicit user action. When the run finishes, the cursor disappears, the answer is rendered with the formatting Telegram supports, and any remaining content is delivered in ordered continuation messages without loss.

**Why this priority**: This is the core user experience. It provides transparency into MCP/A2A activity while avoiding message spam, and it ensures every agent answer is readable and safely formatted.

**Independent Test**: Ask an agent a question that triggers several tools and produces a long, formatted answer. Observe one evolving message, live activity updates, a clean final rendering, and ordered continuation messages.

**Acceptance Scenarios**:

1. **Given** a run has started, **When** the first stream event arrives, **Then** exactly one message is created for the turn with the agent header, and subsequent deltas update that same message.
2. **Given** tool calls or delegations occur, **When** their events arrive, **Then** the activity block lists each step with its current status and, when applicable, the responsible agent, and the block remains collapsed by default.
3. **Given** the answer contains partial Markdown, **When** it streams, **Then** the user sees readable escaped text plus a cursor and never an error caused by an incomplete formatting tag.
4. **Given** the run finishes, **When** the final render occurs, **Then** the cursor is removed and supported Markdown constructs (emphasis, code, preformatted blocks, links) are rendered while unsupported constructs degrade to readable text.
5. **Given** the final answer exceeds the platform message limit, **When** it is delivered, **Then** the original message keeps the header, activity block and first portion, and the remainder is sent as ordered replies split at paragraph boundaries with no content loss.
6. **Given** the streamed answer exceeds the visible budget before completion, **When** the user watches the stream, **Then** the most recent tail remains visible with a continuation marker and no buffered content is discarded.

---

### User Story 2 - Trigger native Telegram interactions from the agent (Priority: P1)

The agent can call client tools exposed by the gateway to send native Telegram interactions, such as a votable poll/quiz or a link button under its answer. The gateway executes the tool immediately, records the outcome in the activity block, returns a structured result to the agent, and lets the run continue without asking the user to send another message. Raw outbound events are no longer a supported send path.

**Why this priority**: Native polls and buttons are fundamentally better than text fallbacks. Consolidating sends behind client tools removes ambiguity and prevents duplicate or malformed messages.

**Independent Test**: Ask for a poll with several options and for a link button. Verify each arrives natively, the agent receives the result, and an unsupported legacy outbound request is rejected without sending anything.

**Acceptance Scenarios**:

1. **Given** a poll tool is exposed and invoked, **When** its tool call ends, **Then** exactly one native votable poll is sent, the agent receives a result containing the platform poll identifier, and the activity block records success.
2. **Given** a poll request includes description media, option media or links, a quiz explanation media, and advanced flags, **When** it is valid for the platform, **Then** all supported capabilities are preserved; **When** it is invalid, **Then** no poll is sent and the error is explicit.
3. **Given** a link-button tool is invoked with a valid HTTP(S) or Telegram URL, **When** it executes, **Then** a URL button is attached under the current answer and the activity block records success.
4. **Given** a non-blocking client tool, **When** it executes, **Then** its result is returned to the agent in the same conversation and the run continues automatically.
5. **Given** a legacy outbound event, **When** it reaches the gateway, **Then** no native message is sent, the user sees an explicit unsupported-path notice, and the rejection is recorded.
6. **Given** a client tool call fails or receives invalid input, **When** the failure is handled, **Then** the agent receives an error result, the user sees actionable feedback, and the run does not crash.

---

### User Story 3 - Validate sensitive actions with a clear, safe prompt (Priority: P2)

When the agent needs confirmation or a selection, the user receives a structured validation card: a warning header, a short summary of the action and its context, and native inline buttons. Only the user who initiated the turn can decide. The pending decision survives a service restart, expires predictably, and resumes or terminates the run with a clear outcome.

**Why this priority**: Sensitive actions must be trustworthy and auditable. A malformed or spoofable prompt undermines the human-in-the-loop guarantee.

**Independent Test**: Trigger a confirmation and a selection, attempt a decision from another account, restart the gateway while a decision is pending, and let another request expire.

**Acceptance Scenarios**:

1. **Given** a blocking validation tool is invoked, **When** the prompt is shown, **Then** it contains a formatted warning block, the action summary, relevant context, and inline decision buttons, and the run is suspended.
2. **Given** a prompt is pending, **When** a user other than the initiator taps a button, **Then** the decision is rejected and the initiator can still decide.
3. **Given** the gateway restarts while a decision is pending, **When** the initiator decides after restart, **Then** the decision is still accepted and the run resumes.
4. **Given** a pending prompt expires, **When** the user attempts to decide, **Then** the prompt is marked expired and the run reaches a predictable terminal state.

---

### User Story 4 - Know immediately that the bot is working (Priority: P3)

As soon as an accepted message is picked up, the bot reacts to it and shows a relevant chat action. The reaction and header then reflect success, interruption or failure when the run ends, while the activity block remains available for diagnosis.

**Why this priority**: Immediate feedback reduces uncertainty and duplicate messages, especially during OCR or long tool chains.

**Independent Test**: Send a normal text request, an image requiring OCR, and a request cancelled with `/stop`; observe reactions, chat actions and final header states.

**Acceptance Scenarios**:

1. **Given** an accepted user message, **When** the gateway begins processing, **Then** a receipt reaction is applied before the first model token is shown.
2. **Given** image OCR is in progress, **When** the chat action is shown, **Then** it indicates an upload/processing state; otherwise it indicates typing.
3. **Given** the run succeeds, **When** it finishes, **Then** the receipt reaction is replaced by a success reaction and the header keeps the normal agent state.
4. **Given** the run is cancelled or fails, **When** it ends, **Then** the header shows an interrupted or error state and the activity block remains readable.
5. **Given** the platform refuses a reaction, **When** the refusal occurs, **Then** the response still proceeds without showing a user-facing failure.

---

### User Story 5 - Control diagnostic verbosity per user (Priority: P4)

A user can toggle `/verbose` on or off. With verbosity off (the default), the activity block shows only concise step names. With verbosity on, subsequent turns also show truncated tool arguments and durations, with sensitive values masked. The preference persists for that user across turns and restarts. In group or channel chats the activity block is shared, so the user is warned that verbose detail will be visible to all participants before it is enabled.

**Why this priority**: Debugging agents and A2A delegations requires more detail, but most users should not see noisy or sensitive internals.

**Independent Test**: Toggle `/verbose on`, run a tool-heavy turn, inspect detail and masking, toggle off, and verify the preference survives a restart.

**Acceptance Scenarios**:

1. **Given** the default preference, **When** a run produces activity, **Then** only concise step names are shown, without arguments or durations.
2. **Given** `/verbose on`, **When** subsequent runs produce activity, **Then** truncated arguments and durations are shown.
3. **Given** `/verbose off`, **When** the next run starts, **Then** diagnostic detail is no longer shown.
4. **Given** tool arguments contain secrets or personal data, **When** they are displayed or traced, **Then** the sensitive values are masked.
5. **Given** the preference is stored, **When** the service restarts, **Then** the user's choice is preserved.
6. **Given** a group or channel chat, **When** the user enables `/verbose`, **Then** the gateway warns that all participants will see the detail and applies the preference only after confirmation, with sensitive values masked.

---

### Edge Cases

- The first stream event is delayed beyond the chat-action lifetime: the action is refreshed while the user waits.
- The answer contains raw HTML, tables, images or other unsupported Markdown constructs: they degrade to readable text instead of causing a Telegram rejection.
- A formatting construct is split across streaming deltas: streaming must remain safe, and the final render must correct it.
- The final message is exactly at the platform limit, contains emoji or multi-byte characters, or splits inside a code block or link: every resulting message stays valid and no content is lost.
- Telegram reports that a message was not modified: the gateway treats it as success and continues.
- Telegram asks the gateway to retry after a delay: edits pause and resume without losing buffered text.
- An edit is slower than a newer one: a stale edit never overwrites a newer state.
- The evolving message is deleted by the user mid-run: remaining content is delivered in a new message rather than silently lost.
- The agent header plus activity block consume most of the message budget: activity detail is truncated so the answer remains the priority.
- The platform does not support expandable block quotations: the activity block falls back to a readable non-expandable form.
- A native send tool is invoked twice for the same tool call: only one native message is produced.
- A client tool is unknown or undeclared: the agent receives an error result and the user sees an explicit notice.
- A legacy outbound event arrives: it is rejected, never sent, and recorded.
- A validation callback payload would exceed the platform's callback limit: the prompt uses an indirection so the payload stays within the limit.
- A validation decision arrives from the wrong user, chat or message: it is rejected without affecting the initiator.
- A pending validation expires during a restart: the user is told it expired and the run ends predictably.
- Verbose arguments contain secrets, very long strings, or nested structures: output is masked and truncated safely.
- A user enables `/verbose` in a group or channel chat: the gateway warns that all participants will see the detail, then applies the preference with masking.

## Requirements *(mandatory)*

### Functional Requirements

**Turn rendering**

- **FR-001**: The gateway MUST drive exactly one evolving Telegram message per conversational turn, containing the active agent header, the activity block and the streamed answer.
- **FR-002**: The activity block MUST be collapsible by default and MUST list each tool call or delegation with a running, done or error indicator, plus the responsible agent when known.
- **FR-003**: During streaming, the gateway MUST render dynamically escaped plain text with a visible in-progress indicator and MUST NOT interpret incomplete Markdown or raw agent text as Telegram formatting. When the buffered answer exceeds the visible budget, the gateway MUST show the most recent tail with a continuation marker while retaining the full text for the final render.
- **FR-004**: At run completion, the gateway MUST render the full answer using only Telegram-supported formatting, escaping dynamic text and degrading unsupported constructs to readable text.
- **FR-005**: If the final answer exceeds the platform message limit, the gateway MUST keep the header, activity block and first portion in the original message and deliver the remainder in ordered reply messages split at paragraph boundaries, with no content loss.
- **FR-006**: The header MUST reflect the turn state: normal while running, success on completion, interrupted on cancellation, and error on failure.
- **FR-007**: The gateway MUST show a chat action before the first stream event and refresh it while the user is waiting; the action MUST reflect OCR/upload work when applicable.
- **FR-008**: The gateway MUST apply a receipt reaction to the accepted user message and replace it with a terminal reaction on success, or remove it/reflect failure on cancellation/error; reaction failures MUST NOT block the response.
- **FR-009**: The gateway MUST provide a per-user `/verbose` toggle, defaulting to off, that controls whether activity entries include truncated tool arguments and durations. It MUST NOT change whether the activity block exists or its collapsed/expanded state. The preference applies in all chat types; when it is enabled in a group or channel chat, the gateway MUST warn that the detail will be visible to all participants before applying it.
- **FR-010**: Activity detail MUST be capped at 1,200 characters, and the header plus activity block MUST leave at least 2,000 characters of the message budget for the answer; excess activity detail MUST be truncated with a clear marker.
- **FR-011**: Streaming and final rendering MUST NOT exceed the platform message limit, and any split MUST preserve valid formatting and ordering.

**Client tools and native interactions**

- **FR-012**: The gateway MUST expose a closed, gateway-owned catalogue of client tools for the run, MUST publish their validated schemas to the agent, and MUST reject calls to tools outside that catalogue with an actionable error result.
- **FR-013**: Blocking validation tools MUST present a native validation prompt and MUST NOT execute the underlying action until an authorized decision is received or the prompt expires.
- **FR-014**: Non-blocking client tools MUST execute immediately when their tool call completes, and their structured result MUST be returned to the agent by starting a follow-up run on the same conversation thread with the result expressed as a tool-role message, preserving trace and conversation binding.
- **FR-015**: The client-tool catalogue MUST include a generic `telegram_send` tool that carries an outbound kind plus a validated payload, a specialised poll/quiz tool, and a specialised URL-button tool; every previously supported outbound message kind MUST be reachable through the catalogue.
- **FR-016**: The legacy outbound-event path MUST be removed as a supported send mechanism in this feature, without a transition flag; any such event MUST be rejected with an explicit user-visible notice and MUST NOT produce a native message.
- **FR-017**: Each accepted native send MUST execute exactly once per tool call, even if a tool result is replayed or a stream reconnects.
- **FR-018**: URL buttons MUST accept only safe HTTP(S) or Telegram URLs; unsafe or malformed URLs MUST be rejected before any message is modified.
- **FR-019**: Poll/quiz sends MUST validate the question, option count, correct-answer configuration, timing, description, advanced access/shuffle/revoting/open-answer flags, and media/link placements against platform limits, and MUST surface invalid input as an error result plus user-visible feedback. The poll tool MUST preserve the platform's current capabilities for description media, option media and links, and quiz explanation media; the Bot API exposes no question media, so `questionMedia` is not part of the supported payload.
- **FR-020**: Every tool execution and native send outcome MUST be recorded in the turn trace, with secrets and sensitive values masked.

**Human-in-the-loop**

- **FR-021**: A blocking validation prompt MUST be rendered as a structured card containing a warning header, a concise action summary, ordered label/value context fields and native inline buttons. The gateway MUST use the optional typed summary/context fields when supplied and MUST fall back to the existing prompt text when they are absent.
- **FR-022**: Validation decisions MUST be accepted only from the Telegram user, chat and message that originated the prompt.
- **FR-023**: Pending validation correlation MUST survive a gateway restart for its configured lifetime and MUST expire predictably.
- **FR-024**: Callback payloads MUST remain within the platform's callback-data limit by storing correlation data outside the callback and referencing it with a short identifier.
- **FR-025**: A completed, rejected or expired validation MUST resume or terminate the run with a clear user-visible outcome.

**Edit lifecycle and resilience**

- **FR-026**: Streamed edits MUST be coalesced within a configurable interval between 300 and 500 milliseconds and MUST occur only when new content is pending.
- **FR-027**: Edits MUST be serialized so that an older state can never overwrite a newer state.
- **FR-028**: A platform response indicating that the message was not modified MUST be treated as success.
- **FR-029**: When the platform requests a retry delay, the gateway MUST pause edits for the requested duration, preserve buffered deltas, and resume in order.
- **FR-030**: If the evolving message no longer exists, the gateway MUST stop editing it and deliver the remaining content in a new message.
- **FR-031**: The gateway MUST preserve the constitution's per-conversation concurrency guarantees; streaming and tool execution MUST NOT allow two turns to mutate the same conversation concurrently.

**Observability and privacy**

- **FR-032**: The turn trace MUST record rendering outcomes, tool executions, validation decisions and native-send outcomes, purged of secrets and sensitive personal data.
- **FR-033**: Verbose activity output and error messages MUST NOT expose tokens, credentials, message contents or personal data. Because verbose detail is visible to every participant in group/channel chats, masking MUST be applied before the detail is rendered, regardless of the requesting user's authorization.
- **FR-034**: The gateway MUST remain a pure AG-UI client: it executes presentation and native Telegram interactions only, without importing agent SDKs or duplicating agent business logic.

### Key Entities

- **Turn Render State**: The live state of one conversational turn: active agent identity, activity steps, buffered answer text, current phase (streaming/finalizing/complete/interrupted/error) and delivery state.
- **Activity Step**: One tool call or delegation shown to the user: concise label, status, responsible agent (when known), optional truncated arguments and optional duration.
- **Client Tool Declaration**: An entry in the closed, gateway-owned catalogue exposed to the agent for the run, with its validated schema and whether it executes immediately or requires human validation.
- **Tool Execution Record**: The auditable outcome of one client-tool call: identity, name, status, structured result or error, timing and associated native message identifier.
- **Validation Prompt**: A pending human decision: correlation identifier, initiating user/chat/message, optional typed action summary and context fields, optional fallback prompt text, options, expiration and lifecycle state.
- **Render Preference**: A user's `/verbose` choice, persisted independently of any single turn.
- **Continuation Part**: An ordered follow-up message carrying content that did not fit in the evolving message.
- **Native Send Outcome**: The result of a poll, button or other native interaction: status, platform message identifier, error reason (if any) and trace correlation.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of conversational turns show exactly one evolving message; no turn produces duplicate streaming messages.
- **SC-002**: A corpus of at least 100 partial and final Markdown samples produces zero Telegram formatting/parse rejections attributable to streaming or final rendering.
- **SC-003**: 100% of responses longer than the platform message limit are delivered completely and in order, with every message at or below the limit and no lost content.
- **SC-004**: 100% of tool calls and delegations appear in the activity block with the correct terminal status, and the block is collapsed by default.
- **SC-005**: At least 95% of accepted user messages receive a receipt reaction within 2 seconds, and terminal reactions appear within 2 seconds of run completion.
- **SC-006**: 100% of non-blocking client-tool calls execute exactly once and return a result to the agent in the same conversation.
- **SC-007**: 100% of legacy outbound events are rejected, produce zero native messages, and are recorded.
- **SC-008**: 100% of validation decisions from non-initiating users, chats or messages are rejected; 100% of valid decisions survive a restart within the configured lifetime.
- **SC-009**: Under injected slow edits and retry-after responses, 100% of final answers are delivered completely and no stale edit overwrites a newer state.
- **SC-010**: `/verbose` is off by default; toggling it changes detail on the next turn, persists across restarts, warns before enabling in group/channel chats, and produces zero exposed secret values in the tested corpus, including shared-chat scenarios.
- **SC-011**: At least 90% of test users can identify which agent is active and what the current step is without expanding the activity block.
- **SC-012**: 100% of valid poll and URL-button requests arrive as native Telegram interactions, including requested poll media, option links, description and advanced flags; 100% of invalid requests produce an explicit error and no malformed message.
- **SC-013**: The final renderer supports emphasis, inline code, preformatted blocks and links, and sends zero unsupported formatting tags in the tested corpus.
- **SC-014**: When the evolving message is deleted mid-run, 100% of the remaining answer is still delivered.

## Assumptions

- This feature builds on the existing streaming, outbound and human-validation capabilities. It removes the legacy `telegram.outbound` event as a supported send path; no dual-send behavior or transition flag remains.
- The generic `telegram_send` payload reuses the existing strictly validated outbound instruction shape (kind plus kind-specific payload), so validation and trace masking stay consistent with the replaced path.
- The activity block is capped at 1,200 characters and the answer body keeps at least 2,000 characters of the message budget; if the header and activity still exceed the budget, activity detail is truncated first.
- The Telegram platform supports HTML parse mode, expandable block quotations, inline keyboards, chat actions and message reactions. On older platform versions, expandable quotations degrade gracefully to a readable non-expandable block.
- The stream edit interval is configurable within the constitution's 300–500 ms range, with 400 ms as the default.
- Receipt and terminal reactions are enabled by default: a receipt reaction (for example 👀) on acceptance, a success reaction (for example ✅) on completion, and removal or a failure reaction on cancellation/error. If the platform or chat forbids reactions, the gateway continues silently.
- A URL button is attached to the evolving message; if the tool executes before that message exists, the button is queued and attached as soon as the message is created.
- `/verbose` is stored per Telegram user, defaults to off, and is expected to survive service restarts through the existing session store. It only controls the detail shown inside the activity block; the block remains expandable and collapsed by default. The preference applies in all chat types, so in shared chats its detail is visible to every participant; masking and the enabling warning are mandatory safeguards.
- The client-tool catalogue is closed and owned by the gateway; the agent selects from it but cannot add arbitrary executable tools. The generic `telegram_send` tool accepts an outbound kind plus a validated payload, while `telegram_send_poll` and `telegram_attach_url_button` are specialised entry points over the same validation path.
- The canonical client tool for link buttons is `telegram_attach_url_button`; the earlier working name `telegram_attach_link_button` is not a second supported tool.
- Web App buttons are not part of this feature; only URL buttons are required.
- Poll/quiz sends target the platform's current capabilities and limits, including description media, option media and links, quiz explanation media, and the advanced access/shuffle/revoting/open-answer flags. The Bot API has no question media; the internal field is `descriptionMedia`. Unsupported combinations are rejected rather than silently degraded.
- Continuation messages are ordinary ordered replies; they are not threaded under the original message.
- The activity block is collapsed by default. `/verbose` changes detail only, not whether the block exists or whether it is expanded.
- The existing per-conversation lock and trace-redaction policy remain in force.
- Validation prompts use the existing suspension protocol and correlation storage, extended with optional typed summary and context fields; the existing prompt text remains a backward-compatible fallback. This feature changes presentation and lifecycle guarantees, not the underlying business authorization model.
- If the evolving message is deleted, the gateway may continue in a new message; recreating the deleted message is not required.
