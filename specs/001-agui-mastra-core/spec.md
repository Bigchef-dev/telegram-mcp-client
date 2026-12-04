# Feature Specification: AG-UI ↔ Mastra Core Bridge

**Feature Branch**: `001-agui-mastra-core`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Foundation for communication between Telegram (grammY) and a Mastra server exposed via the AG-UI protocol, including shared ports/contracts, observability (`/inspect`, `RunTrace`) and the monorepo industrialization baseline (CI/CD, quality, dependencies)."

## Clarifications

### Session 2026-12-04

- Q: Who may retrieve a trace via `/inspect <trace_id>`? → A: Any authenticated user may retrieve any trace by its `trace_id`, justified by the deployment model "one bot = one Telegram token = one conversation" (one conversation per bot).
- Q: How should a stale concurrency lock (crashed run / restarted process) be handled? → A: Automatic lock expiry via TTL (configurable, default ~5 min) so it self-heals without intervention.
- Q: How should the conversation `threadId` be derived? → A: `threadId` = chat id + user id (composite); bots operate in private messages (PM) only.
- Q: How should AG-UI state deltas (`STATE_DELTA`) be handled? → A: Persist deltas in the Redis session **and** include the resulting state snapshot in the `RunTrace`.
- Q: Should a run have a maximum duration before automatic cancellation? → A: Configurable maximum duration (default ~5 min) → automatic cancellation with a timeout status; the lock TTL is kept slightly higher than this duration.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Converse with the Mastra agent via Telegram (Priority: P1)

A user sends a text message in a Telegram conversation. The system starts a run against the configured Mastra agent, displays in real time the activity of tools and delegations in a collapsible block within a single message, then streams the agent's response into that same message.

**Why this priority**: This is the core value of the product. Without this journey, no other use case (stop, inspect) has any substance.

**Independent Test**: Send a text message to a configured agent and verify that a single evolving message appears, that tool calls are displayed while running, and that the final response is streamed to completion in the Telegram thread.

**Acceptance Scenarios**:

1. **Given** an authenticated Telegram user and a configured Mastra agent, **When** they send a text message, **Then** a single evolving message appears with the agent header, the activity block fills in real time, and the response is streamed without rate-limit errors.
2. **Given** a run in progress, **When** activity events (`ACTIVITY_*`) and tool start/end events (`TOOL_CALL_START`/`TOOL_CALL_END`) arrive, **Then** they appear in the collapsible block in an ordered and readable way.
3. **Given** a final response whose body exceeds the Telegram message limit (4096 characters), **When** the stream completes, **Then** the content is rendered fully and cleanly (edited main message + continuation messages), with no truncated or lost content.
4. **Given** bursts of streaming events, **When** the rendering updates, **Then** edits are debounced (≥ 400 ms) and no rate-limit (429) error occurs.

---

### User Story 2 - Cleanly interrupt an active run (Priority: P2)

While a response is streaming, the user sends the `/stop` command. The system immediately cuts the connection to the Mastra server and displays a clear interruption status in Telegram.

**Why this priority**: User control is essential for UX and cost management; it interrupts a run that goes wrong or runs too long.

**Independent Test**: Start a long run, send `/stop`, and verify that the streaming connection is interrupted immediately (< ~1 s) and that an interruption status is displayed.

**Acceptance Scenarios**:

1. **Given** a run currently streaming, **When** the user sends `/stop`, **Then** the streaming connection to Mastra is cancelled immediately and the message shows a clean interruption status.
2. **Given** no active run, **When** the user sends `/stop`, **Then** the system replies with a neutral notification stating that no run is in progress (no error).
3. **Given** an interrupted run, **When** the interruption completes, **Then** the thread's concurrency lock is released and a new message can start a new run.

---

### User Story 3 - Inspect an execution trace (Priority: P3)

A user sends `/inspect` (or `/inspect <trace_id>`) to retrieve the execution trace (`RunTrace`) of the last exchange, or of a specific exchange, as a downloadable JSON file, purged of secrets.

**Why this priority**: Enables debugging and analysis of exchanges; high diagnostic value but not blocking for daily use.

**Independent Test**: After at least one exchange, send `/inspect`, receive a downloadable `.json` file containing the full trace, and verify that no secret (token, key) appears in it.

**Acceptance Scenarios**:

1. **Given** at least one exchange in the conversation, **When** the user sends `/inspect` without an argument, **Then** they receive a JSON file of the last exchange's trace.
2. **Given** an existing trace identifier, **When** the user sends `/inspect <trace_id>`, **Then** they receive the corresponding JSON file.
3. **Given** an unknown or expired trace identifier, **When** the user sends `/inspect <trace_id>`, **Then** the system replies with an explicit "trace not found or expired" message.
4. **Given** a trace containing payloads that may hold secrets, **When** it is generated, **Then** secrets are masked before persistence and before any export.

---

### User Story 4 - Repository quality & delivery baseline (Priority: P4)

The team has an industrialized baseline: strict quality rules, unit and contract tests, non-root containerized images, quality and image-delivery CI/CD pipelines, and grouped dependency updates.

**Why this priority**: A necessary foundation to guarantee reliable and secure deliveries, but it supports the first three journeys rather than being direct user value.

**Independent Test**: Run the quality pipeline locally/CI (`lint`, `typecheck`, `test`, security audit) and verify it passes; build non-root images and verify they start and pass the vulnerability scan.

**Acceptance Scenarios**:

1. **Given** the configured repository, **When** a contributor opens a merge request, **Then** the quality pipeline (`lint`, `typecheck`, `test`, high-severity audit, secret detection) runs and blocks on failure.
2. **Given** valid source code, **When** the images are built, **Then** they use multi-stage non-root builds and start the expected service.
3. **Given** a new version of a grouped dependency (`@mastra/*`, `@ag-ui/*`, `grammy`), **When** Renovate/Dependabot opens an update, **Then** CI triggers automatically.
4. **Given** a built image, **When** it is scanned, **Then** no unresolved high/critical vulnerability is published.

---

### Edge Cases

- **Telegram rate limit (429)**: bursts of edits → rendering must debounce and retry per the throttler strategy without losing events.
- **Response body > 4096 characters**: full rendering via the main message + continuations, without splitting in the middle of an HTML entity.
- **New message during an active run (lock held)**: the system rejects the new turn with an explicit "busy" message; the user can use `/stop` to release it, then resend.
- **Stale lock (crashed run / restart)**: the lock expires automatically after its TTL (default ~5 min), allowing a new run to start without intervention.
- **Run exceeding the maximum duration**: beyond the configurable delay (default ~5 min), the run is cancelled automatically, recorded with a timeout status, and the lock is released.
- **Redis unavailable at run start**: fail closed — the run is refused with a clear error message; no run executes without a lock/history.
- **Interrupted stream (network/Mastra unavailable)**: the system displays a clear error status and releases the lock.
- **Unknown/malformed AG-UI events**: ignored or logged without breaking the rendering or the run.
- **Empty or non-text message (image, sticker, file)**: explicitly ignored (out of scope), with no visible error.
- **`/inspect` with no trace available**: explicit "no trace available" message.
- **Expired trace (20 h TTL exceeded)**: `/inspect` replies "trace not found or expired".
- **Agent target resolution failure**: clear error message, no run started.
- **Special HTML characters** in user content or tool payloads: escaped to preserve valid HTML rendering.

## Requirements *(mandatory)*

### Functional Requirements

**Ingestion & routing (Telegram Ingress)**

- **FR-001**: The system MUST ingest text messages (`message:text`) and the `/start`, `/stop`, `/inspect` commands.
- **FR-002**: The system MUST explicitly ignore non-text messages and exclude (out of F001 scope) inline buttons (F003) and multi-user `/agents` routing (F002).
- **FR-003**: The system MUST respond to `/start` with a welcome message presenting basic usage.

**Run & streaming (Mastra AG-UI Egress)**

- **FR-004**: The system MUST, upon receiving a text message, start a streaming run against the AG-UI endpoint of the configured target agent.
- **FR-005**: The system MUST generate a unique trace identifier per turn and propagate it to the Mastra server (HTTP tracing header) and into the persisted trace.
- **FR-006**: The system MUST consume the AG-UI SSE event stream and handle `ACTIVITY_*`, `TOOL_CALL_START`, `TOOL_CALL_END` and `TEXT_MESSAGE_CONTENT` events.
- **FR-007**: The system MUST render the response in a single evolving Telegram message, with the header `🤖 <b>{agentName}</b>`.
- **FR-008**: The system MUST display live activity in a collapsible block (`<blockquote expandable>`) listing activity and tool start/end events. (Constitution Principle III's `subagentVisibility: "attributed"` attribution applies to A2A delegations and is deferred with A2A to F002.)
- **FR-009**: The system MUST stream the response body (`TEXT_MESSAGE_CONTENT`) into this single message, debouncing edits at a minimum interval of 400 ms.
- **FR-010**: The system MUST, if the response body exceeds 4096 characters, edit the main message with the first 4096 characters and then send continuation messages for the rest, without truncation or content loss.
- **FR-011**: The system MUST apply Telegram egress rate limiting to avoid 429 errors, with retries per the throttler policy.
- **FR-012**: The system MUST provide a mechanism (system instruction / generation parameters) encouraging concise responses, to limit how often the single-message limit is exceeded.
- **FR-013**: The system MUST escape/sanitize user content and tool payloads injected into the Telegram HTML rendering.

**User control**

- **FR-014**: The system MUST, on `/stop`, cancel the current streaming connection immediately and display a clean interruption status in Telegram.
- **FR-015**: The system MUST display a neutral notification if `/stop` is received with no active run.
- **FR-016**: The system MUST, when a run is active on a thread and a new message arrives, reject the new turn with an explicit "busy" message, inviting the user to use `/stop` to cancel.

**Concurrency & session state**

- **FR-017**: The system MUST lock per-conversation concurrency (`threadId`) via the `CoreSessionStore` port (`acquireLock`/`releaseLock`), and release the lock at the end, on interruption, or on run error.
- **FR-018**: The system MUST persist the recent message history (`getHistory`/`appendMessages`) with a configurable depth (default: 20 messages).
- **FR-019**: The system MUST, if the state store (Redis) is unavailable at run start, fail closed: refuse the run and display a clear error message.
- **FR-033**: The system MUST derive the `threadId` as a composite identifier `chat id + user id`, within the private-message (PM) scope only, and use it for locking, history, and "last trace" resolution.
- **FR-034**: The system MUST automatically expire the concurrency lock via a configurable TTL (default: ~5 minutes), so that a crashed run or restart releases the thread without manual intervention.
- **FR-035**: The system MUST bound the run duration with a configurable maximum delay (default: ~5 minutes); on expiry, the run is cancelled and its status recorded as timeout. The lock TTL MUST be configured slightly higher than this maximum delay to avoid lock expiry mid-run.

**Observability & traces**

- **FR-020**: The system MUST persist a `RunTrace` per turn, containing: trace identifier, conversation identifier (`threadId`), agent identifier, start/end timestamps, duration, status (success / interruption / timeout / error), ordered list of AG-UI events, tool payloads (masked) and the resulting state snapshot.
- **FR-021**: The system MUST automatically mask secrets (tokens, API keys, sensitive identifiers) in traces before persistence and before any export.
- **FR-022**: The system MUST, on `/inspect [trace_id]`, return the requested `RunTrace` — or by default the last trace of the conversation — as a downloadable `.json` file in Telegram.
- **FR-023**: The system MUST explicitly reply with "trace not found or expired" for an unknown/expired identifier and "no trace available" when no trace exists.
- **FR-024**: The system MUST apply trace retention based on a 20-hour TTL.
- **FR-036**: The system MUST allow any authenticated user to retrieve any trace via its `trace_id`, consistent with the "one bot = one Telegram token = one conversation" model (one conversation per bot); no cross-user trace isolation is required in F001.
- **FR-037**: The system MUST persist state deltas (`STATE_DELTA`) in the Redis session and include the resulting state snapshot in the `RunTrace`.

**Ports & shared contracts**

- **FR-025**: The system MUST expose an `AgentTargetResolver` port for resolving the target agent, with a default static implementation read from the environment configuration, designed to be replaced by an identity resolver (F002) without modifying callers.
- **FR-026**: The system MUST define strict typed contracts for AG-UI events, trace data and agent configurations, without resorting to the `any` type.

**Repository quality & industrialization**

- **FR-027**: The system MUST provide a strict ESLint configuration forbidding the `any` type and forbidden cross-package imports within the monorepo.
- **FR-028**: The system MUST provide a static type check (`tsc --noEmit`) and a Vitest test workspace covering at least: the debouncer/HTML parser (unit) and the streaming contract with a mock Mastra SSE (contract).
- **FR-029**: The system MUST provide multi-stage non-root containerized images for the gateway service and the Mastra service, plus local orchestration (gateway, Mastra, Redis) via Docker Compose.
- **FR-030**: The system MUST provide a CI quality pipeline running `lint`, `typecheck`, `test`, dependency audit (`--audit-level=high`) and secret detection, blocking on failure.
- **FR-031**: The system MUST provide an OCI image build/publish pipeline to ghcr.io, with a vulnerability scan (Trivy) before publication.
- **FR-032**: The system MUST provide a Renovate/Dependabot configuration with grouped updates for `@mastra/*`, `@ag-ui/*` and `grammy`.

### Key Entities

- **Conversation Thread**: a Telegram conversation identified by a composite `threadId` (`chat id + user id`, in PM only); holds the concurrency lock (with TTL) and the recent message history. Relation: 1..N Runs.
- **Run / Turn**: an agentic execution triggered by a message; produces a trace and a status (success / interruption / timeout / error). Relation: 1 trace.
- **RunTrace**: an execution record — trace identifier, `threadId`, agent identifier, timestamps, duration, status, ordered AG-UI events, tool payloads (masked) and the resulting state snapshot. Retention 20 h.
- **AG-UI Event**: a stream event (activity, tool start/end, text content, state delta) consumed, rendered and — for state deltas — applied to the Redis session.
- **Tool Call Record**: the record of a tool call (name, masked input/output, status) aggregated into the `RunTrace`.
- **Agent Target**: the target agent resolved via `AgentTargetResolver` (static/env for F001).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user sends a message and sees activity begin to display in under 2 seconds, then receives the streamed response to completion, with **0 rate-limit (429) errors** observed on a reference scenario.
- **SC-002**: A `/stop` interrupts the streaming connection in **under 1 second** and displays an interruption status in 100% of tested cases.
- **SC-003**: An `/inspect` command returns, for 100% of runs completed within 20 h, a downloadable JSON file matching the expected trace.
- **SC-004**: **0 secrets** (token, key, sensitive identifier) appear in any exported trace across all dedicated leak tests.
- **SC-005**: The quality pipeline passes fully (lint, typecheck, unit + SSE contract tests, high-severity audit, secret detection) on the main branch.
- **SC-006**: The containerized images start in non-root mode and the vulnerability scan reports **no unresolved high/critical vulnerability** before publication.
- **SC-007**: 100% of implementation tasks from planning include their tests (unit/contract) and pass `lint` + `typecheck` + `audit`.
- **SC-008**: A response exceeding 4096 characters is rendered fully (no character lost) in 100% of test cases.
- **SC-009**: After a simulated abrupt interruption (run crash), the bot becomes able to accept a new message without a restart, at the latest after the lock TTL, in 100% of test cases.

## Assumptions

- The `docs/meta-plan.md` file cited as a reference is not present in the repository at the time of writing; the observability and industrialization principles are derived from the feature description and the project constitution.
- F001 targets a **single agent** resolved statically via the environment configuration; multi-user resolution and JWT identity are out of scope (F002).
- Inline buttons and `callback_query` interactions are out of scope (F003).
- Non-text messages (images, files, stickers) are out of scope for F001.
- Telegram rendering uses HTML; the 4096-character per-message limit is a Telegram platform constraint.
- The reference debounce interval is 400 ms (acceptable range 300–500 ms per the constitution).
- The state store and history rely on Redis; Redis unavailability leads to a fail-closed outcome.
- The injected history is configurable, defaulting to the 20 most recent messages.
- Trace retention is fixed at a 20-hour TTL.
- The image publication registry target is GitHub Container Registry (ghcr.io).
- A mechanism encouraging concise responses is expected (system instruction / generation parameters), complementing long-response handling.
- Secrets are identified via configurable patterns/a list (API tokens, keys, sensitive headers).
- The F001 deployment follows the "one bot = one Telegram token = one conversation" model; bots operate only in private messages (PM). The `threadId` is composite (`chat id + user id`).
- Any authenticated user of the conversation may retrieve any trace via its `trace_id` (no cross-user isolation in F001, consistent with the single-conversation model).
- The concurrency lock TTL is configurable, default ~5 minutes; it is kept slightly higher than the maximum run duration.
- The maximum run duration is configurable, default ~5 minutes, with automatic cancellation and a timeout status.
- State deltas (`STATE_DELTA`) are persisted in the Redis session and the resulting state snapshot is included in the `RunTrace`.
