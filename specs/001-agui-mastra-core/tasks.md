---
description: "Task list for feature 001-agui-mastra-core"
---

# Tasks: AG-UI ↔ Mastra Core Bridge

**Input**: Design documents from `/specs/001-agui-mastra-core/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: INCLUDED — FR-028 and the constitution's "Quality & Tests" rule require Vitest unit +
contract tests for every **code** implementation task. Declarative/config tasks (ESLint config,
Dockerfiles, Compose, CI YAML, Renovate) are validated by the pipeline gates T052/T053 per
constitution v1.2.0.

**Organization**: Tasks are grouped by user story (P1→P4) so each is independently implementable and
testable. Paths follow the monorepo layout in plan.md (`packages/shared`, `apps/telegram-gateway`,
`apps/mastra-server`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1, US2, US3, US4 (user-story phase tasks only)
- All descriptions include exact file paths

## Path Conventions

Monorepo: `packages/shared/`, `apps/telegram-gateway/`, `apps/mastra-server/`, root `docker-compose.agui.yml`,
`.github/workflows/`. Tests live under each package's `tests/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Workspace scaffolding and tooling shared by all stories.

- [x] T001 Create pnpm workspace root config in `pnpm-workspace.yaml` and root `package.json` (scripts: `lint`, `typecheck`, `test`, `audit`, `build`)
- [x] T002 [P] Create strict shared compiler options in `tsconfig.base.json` (`strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`, `noUnusedLocals`)
- [x] T003 [P] Scaffold `packages/shared` (`packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`)
- [x] T004 [P] Scaffold `apps/telegram-gateway` (`apps/telegram-gateway/package.json`, `apps/telegram-gateway/tsconfig.json`, `apps/telegram-gateway/src/main.ts`)
- [x] T005 [P] Scaffold `apps/mastra-server` (`apps/mastra-server/package.json`, `apps/mastra-server/tsconfig.json`, `apps/mastra-server/src/main.ts`)
- [x] T006 [P] Configure strict ESLint flat config in `eslint.config.js` (`@typescript-eslint/no-explicit-any` error; `no-restricted-imports` blocking `@mastra/*` **and** `@ag-ui/mastra` in `apps/telegram-gateway/src/**`)
- [x] T007 [P] Configure Vitest workspace in `vitest.workspace.ts` and per-package `vitest.config.ts` files

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared contracts, ports, and core infrastructure required by ALL user stories.

**⚠️ CRITICAL**: No user story work begins until this phase completes.

- [x] T008 [P] Define AG-UI event Zod contracts in `packages/shared/src/contracts/agui-events.ts` (discriminated union: `ACTIVITY_*`, `TOOL_CALL_START`, `TOOL_CALL_END`, `TEXT_MESSAGE_CONTENT`, `STATE_DELTA`; unknown events tolerated)
- [x] T009 [P] Define `RunTrace` Zod schema in `packages/shared/src/contracts/run-trace.ts` matching `contracts/run-trace.schema.json` (`threadId` pattern `^\d+:\d+$`; `status` enum `success|interrupted|timeout|error`)
- [x] T010 [P] Define agent config + `AgentTarget` Zod schema in `packages/shared/src/contracts/agent.ts`
- [x] T011 [P] Define SPI port interfaces in `packages/shared/src/ports/{agent-target-resolver,core-session-store,trace-store}.ts` exactly per `contracts/ports.md`
- [x] T012 [P] Implement secret masking utility in `packages/shared/src/trace/mask.ts` (redact keys `/authorization|api[-_]?key|token|secret|password|cookie/i` and values `Bearer …`, `sk-…`, JWT; replacement `"[REDACTED]"`; deep copy) with unit test `packages/shared/tests/trace/mask.spec.ts`
- [x] T013 [P] Implement OTEL export mapping in `packages/shared/src/trace/otel.ts` (RunTrace → OTLP-JSON span tree) with unit test `packages/shared/tests/trace/otel.spec.ts`
- [x] T014 [P] Implement env config loader in `apps/telegram-gateway/src/config/env.ts` validated by Zod (`TELEGRAM_BOT_TOKEN`, `AGUI_ENDPOINT`, `AGENT_ID`, `AGENT_NAME`, `REDIS_URL`, `HISTORY_DEPTH=20`, `RUN_MAX_DURATION_MS=300000`, `LOCK_TTL_MS=330000`, `DEBOUNCE_MS=400`)
- [x] T015 [P] Implement pino logger in `packages/shared/src/logging/logger.ts` (fields `trace_id`/`thread_id`; never log secrets)
- [x] T016 Implement Redis client + `CoreSessionStore` in `apps/telegram-gateway/src/session/redis-core-session-store.ts` (`SET NX PX` acquire, Lua compare-and-delete release, `getHistory`/`appendMessages`, `applyStateDelta` via `fast-json-patch`, `getState`) — depends T011
- [x] T017 [P] Unit-test lock semantics in `apps/telegram-gateway/tests/unit/session-store.spec.ts` (ioredis-mock: acquire/release ownership, TTL expiry) — depends T016
- [x] T018 Implement static `AgentTargetResolver` in `apps/telegram-gateway/src/agui/static-agent-resolver.ts` (reads env) — depends T010, T014
- [x] T019 Implement AG-UI client adapter in `apps/telegram-gateway/src/agui/client.ts` (`@ag-ui/client` POST `RunAgentInput`, `X-Trace-Id` header, async iterator over SSE, `AbortSignal`) — depends T008, T011
- [x] T020 Implement Mastra server bootstrap in `apps/mastra-server/src/main.ts` (`@ag-ui/mastra` agent from env; concise-response system instruction e.g. "keep answers under ~1500 characters unless asked otherwise"; `maxTokens: 1024`) — depends T010, T014
- [x] T021 Create mock Mastra SSE server harness in `apps/telegram-gateway/tests/contract/mock-sse-server.ts` (ordered `TOOL_CALL_START → ACTIVITY → TEXT_MESSAGE_CONTENT×N → TOOL_CALL_END → STATE_DELTA → RUN_FINISHED`) — depends T008

**Checkpoint**: Foundation ready — all user stories can now proceed.

---

## Phase 3: User Story 1 - Streaming conversation (Priority: P1) 🎯 MVP

**Goal**: A text message starts a Mastra run; a single evolving HTML message shows live tool activity in
a collapsible block and streams the response (with clean 4096-char handling), without 429 errors.

**Independent Test**: Send a text message against the mock SSE server; verify one evolving message with
header, live activity block, streamed body, and full rendering of a >4096-char response.

### Tests for User Story 1

- [x] T022 [P] [US1] Unit-test debouncer in `apps/telegram-gateway/tests/unit/debouncer.spec.ts` (400 ms coalescing, final flush, max-wait)
- [x] T023 [P] [US1] Unit-test HTML escape + 4096 chunker in `apps/telegram-gateway/tests/unit/html-chunker.spec.ts` (never splits an HTML entity/tag; full content preserved)
- [x] T024 [P] [US1] Contract-test streaming in `apps/telegram-gateway/tests/contract/streaming.spec.ts` (tool activity rendered, body streamed, `STATE_DELTA` applied) using T021

### Implementation for User Story 1

- [x] T025 [P] [US1] Implement debouncer in `apps/telegram-gateway/src/egress/debouncer.ts`
- [x] T026 [P] [US1] Implement HTML escaping + 4096-aware chunker in `apps/telegram-gateway/src/egress/html.ts`
- [x] T027 [US1] Implement single evolving message renderer in `apps/telegram-gateway/src/egress/renderer.ts` (header `🤖 <b>{agentName}</b>`, `<blockquote expandable>` activity, streamed body; `sendMessage` then debounced `editMessageText`; continuation messages when body > 4096) — depends T025, T026
- [x] T028 [US1] Implement `message:text` ingress handler in `apps/telegram-gateway/src/ingress/message.handler.ts` (composite `threadId` `chatId:userId`; acquire lock; "busy" reply if held; ignore non-text; fail-closed on Redis error) — depends T016, T018, T019, T027
- [x] T029 [US1] Implement run orchestrator in `apps/telegram-gateway/src/ingress/run-orchestrator.ts` (map `ACTIVITY_*`/`TOOL_CALL_*`/`TEXT_MESSAGE_CONTENT` → renderer; `STATE_DELTA` → session; history `getHistory`/`appendMessages`) — depends T028
- [x] T030 [US1] Configure grammY bot + `@grammyjs/transformer-throttler` in `apps/telegram-gateway/src/bot/bot.ts` (429 retry honoring `retry_after`; provide a command-registration helper; register `message:text` ingress + `/start`; later stories register `/stop`, `/inspect`, `/whoami` via the same helper) — depends T014, T028, T031
- [x] T031 [US1] Implement `/start` command in `apps/telegram-gateway/src/commands/start.ts` (welcome + basic usage)
- [x] T032 [US1] Integration-test US1 in `apps/telegram-gateway/tests/integration/us1-streaming.spec.ts` (mock Bot API + mock SSE; message → rendered single evolving message)

**Checkpoint**: US1 delivers the MVP — streaming conversation works independently.

---

## Phase 4: User Story 2 - Clean interruption (Priority: P2)

**Goal**: `/stop` aborts the SSE connection immediately and shows a clean interruption status; run
timeout auto-cancels; lock is released.

**Independent Test**: Start a slow run, send `/stop`; verify SSE abort < 1 s, interruption status, and
lock released (a new message can start a run). Verify timeout auto-cancel path.

### Tests for User Story 2

- [x] T033 [P] [US2] Contract-test abort in `apps/telegram-gateway/tests/contract/stop.spec.ts` (abort closes SSE promptly; status `interrupted`; lock released)

### Implementation for User Story 2

- [x] T034 [US2] Implement abort registry in `apps/telegram-gateway/src/agui/abort-registry.ts` (per-`threadId` `AbortController`; `RUN_MAX_DURATION_MS` timer) — depends T019
- [x] T035 [US2] Implement and register `/stop` command in `apps/telegram-gateway/src/commands/stop.ts` (abort, release lock, clean status; neutral notice if no active run) — depends T034, T016
- [x] T036 [US2] Integrate timeout path in `apps/telegram-gateway/src/ingress/run-orchestrator.ts` (auto-cancel → status `timeout`, release lock) — depends T029, T034
- [x] T037 [US2] Integration-test US2 in `apps/telegram-gateway/tests/integration/us2-stop.spec.ts` (stop mid-stream; stop with no run; timeout; **SC-009 crash recovery**: simulate a killed run, then accept a new message after the lock TTL without restart and assert the lock is released)

**Checkpoint**: US1 + US2 function together; US2 is independently verifiable.

---

## Phase 5: User Story 3 - Inspect trace (Priority: P3)

**Goal**: Every turn persists a secret-masked `RunTrace`; `/inspect [trace_id]` returns a downloadable
JSON; `/whoami` shows diagnostics.

**Independent Test**: After an exchange, `/inspect` returns a schema-valid, secret-free JSON; `/inspect
<id>` and `<bogus>` behave per contract; `/whoami` shows identity + last traceId.

### Tests for User Story 3

- [x] T038 [P] [US3] Contract-test `RunTrace` in `apps/telegram-gateway/tests/contract/run-trace.spec.ts` (schema-valid, `seq` strictly increasing, masked, 0 secrets per masking rules)
- [x] T039 [P] [US3] Unit-test `RunTrace` builder masking in `apps/telegram-gateway/tests/unit/run-trace-builder.spec.ts` (layered masking: builder-level payload secrets redacted before save; complements util T012 and contract T038)

### Implementation for User Story 3

- [x] T040 [US3] Implement `RunTrace` builder in `apps/telegram-gateway/src/trace/run-trace-builder.ts` (assemble from ordered events + derived `toolCalls` + `stateSnapshot`; apply masking before returning) — depends T009, T012, T019
- [x] T041 [US3] Implement Redis `TraceStore` in `apps/telegram-gateway/src/trace/redis-trace-store.ts` (`save` with 20 h TTL; `get`; `getLast` via `thread:{threadId}:traces` index) — depends T011, T016, T040
- [x] T042 [US3] Implement and register `/inspect` command in `apps/telegram-gateway/src/commands/inspect.ts` (arg or last; send `trace-{id}.json` document; "Trace not found or expired."; "No trace available.") — depends T041
- [x] T043 [US3] Implement and register `/whoami` command in `apps/telegram-gateway/src/commands/whoami.ts` (identity, roles, `agentId`, last `traceId`) — depends T016, T018, T041
- [x] T044 [US3] Integration-test US3 in `apps/telegram-gateway/tests/integration/us3-inspect.spec.ts` (inspect last/by id/bogus/none; assert secret-free; **FR-036**: any authenticated user can fetch any trace by id — no per-user isolation filter)
- [x] T045 [US3] Persist a `RunTrace` for every terminal status in `apps/telegram-gateway/src/ingress/run-orchestrator.ts` (success/interrupted/timeout/error → build + save) — depends T040, T041, T036

**Checkpoint**: US1 + US2 + US3 are all independently functional.

---

## Phase 6: User Story 4 - Quality & delivery baseline (Priority: P4)

**Goal**: Non-root multi-stage images, local Compose stack, CI quality + image pipelines, and grouped
dependency updates.

**Independent Test**: Run quality pipeline locally/CI; build non-root images, verify startup and
Trivy-clean; confirm Renovate grouping.

- [x] T046 [P] [US4] Create multi-stage non-root `apps/telegram-gateway/Dockerfile`
- [x] T047 [P] [US4] Create multi-stage non-root `apps/mastra-server/Dockerfile`
- [x] T048 [P] [US4] Create `docker-compose.agui.yml` (gateway, mastra, redis) with declarative env injection
- [x] T049 [P] [US4] Create `.github/workflows/ci.yml` (`lint`, `typecheck`, `test`, `pnpm audit --audit-level=high`, gitleaks secret scan; block on failure)
- [x] T050 [P] [US4] Create `.github/workflows/images.yml` (build matrix → Trivy scan → push `ghcr.io` on main/tags)
- [x] T051 [P] [US4] Create `renovate.json` grouping `@mastra/*`, `@ag-ui/*`, `grammy`
- [x] T052 [US4] Verify `.github/workflows/ci.yml` + `eslint.config.js` + `tsconfig.base.json` enforce the quality gate (no `any`, no `@mastra/*` in gateway, strict tsc) — manual run of `pnpm lint && pnpm typecheck && pnpm test && pnpm audit --audit-level=high`
- [x] T053 [US4] Validate images in `docker-compose.agui.yml`: non-root user, service startup, Trivy scan reports no unresolved high/critical

**Checkpoint**: Delivery baseline green and reproducible.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [x] T054 [P] Add structured `trace_id`/`thread_id` logging across gateway hot paths (`apps/telegram-gateway/src/ingress/*`, `apps/telegram-gateway/src/agui/*`) using T015
- [x] T055 [P] Create `.env.example` at repo root documenting all workspace env vars (T014 set)
- [x] T056 [P] Update `README.md` with monorepo apps, commands, and links to `specs/001-agui-mastra-core/quickstart.md`
- [x] T057 Run the full `quickstart.md` scenario suite end-to-end and fix gaps
- [x] T058 Final constitution compliance review: gateway has no `@mastra/*` imports, masking chokepoint single path, debounce 400 ms, `LOCK_TTL_MS > RUN_MAX_DURATION_MS`, `/whoami` present

---

## Dependencies & Execution Order

### Phase dependencies

```text
Setup (T001–T007)
   └─> Foundational (T008–T021)
          ├─> US1 (T022–T032)  🎯 MVP
          │      ├─> US2 (T033–T037)
          │      └─> US3 (T038–T045)
          └─> US4 (T046–T053)   [can run in parallel with US1 once Setup done]
Polish (T054–T058) after US1–US4 significant progress
```

### Key dependency notes

- T016 (CoreSessionStore) is the backbone for US1 (T028), US2 (T035), US3 (T041/T043).
- US2 depends on US1's run orchestrator (T029) and the AG-UI adapter (T019).
- US3 trace persistence (T045) depends on US2 timeout path (T036) to record all terminal statuses.
- US4 depends only on Setup; it does not block US1–US3.

### Within-story order

Tests (write first, expect fail) → models/contracts already in Foundational → services → wiring →
integration test.

---

## Parallel Execution Examples

- **Setup**: T002, T003, T004, T005, T006, T007 in parallel after T001.
- **Foundational**: T008–T015 in parallel; then T016 → T017; T018/T019/T020/T021 in parallel after T008/T014.
- **US1**: T022, T023, T024 in parallel; T025, T026 in parallel; then T027 → T028 → T029; T030/T031 parallel.
- **US2**: T033 early; T034 → T035 → T036 → T037.
- **US3**: T038, T039 parallel; T040 → T041 → T042/T043 parallel → T044 → T045.
- **US4**: T046–T051 all in parallel; T052/T053 sequential validation.

---

## Implementation Strategy

### MVP first (User Story 1 only)

1. Complete Setup (T001–T007) and Foundational (T008–T021).
2. Deliver US1 (T022–T032) → a working streaming Telegram↔Mastra conversation.
3. Validate via `quickstart.md` Scenario 1; demo.

### Incremental delivery

1. MVP (US1) → validate → demo.
2. Add US2 (`/stop`, timeout) → validate Scenario 2.
3. Add US3 (`RunTrace`, `/inspect`, `/whoami`) → validate Scenario 3.
4. Add US4 (Docker/CI/Renovate) → validate Scenarios 4–5 (resilience + delivery).
5. Polish (T054–T058) and final compliance review.

### Format validation

All tasks use `- [ ] Txxx [P?] [US?] description with file path`. Setup/Foundational/Polish tasks carry
no story label; US phase tasks carry `[US1]`–`[US4]`.
