---
description: "Task list for feature 002-legacy-behavior-parity"
---

# Tasks: Legacy Behavior Preservation During Workspace Rework

**Input**: Design documents from `/specs/002-legacy-behavior-parity/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: INCLUDED — the constitution's "Quality & Tests" rule requires Vitest unit + contract tests
for every **code** implementation task. Declarative/config tasks (ESLint config, Dockerfiles, Compose,
CI YAML, Renovate, manifests) are exempt and validated by pipeline gates instead.

**Organization**: Tasks are grouped by user story (P1→P5) so each is independently implementable and
testable. Paths follow the monorepo layout in plan.md.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1..US5 (user-story phase tasks only)
- **Tests** are declared before implementation and MUST fail first.

## Path Conventions

Monorepo: `packages/shared/`, `apps/telegram-gateway/`, `apps/mastra-server/`, root configs.
Tests live under each package's `tests/` directory.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Tooling and workspace scaffolding shared by all stories.

- [X] T001 [P] Verify `pnpm-workspace.yaml` declares `packages/*` and `apps/*` in `pnpm-workspace.yaml`
- [X] T002 [P] Create strict compiler options in `tsconfig.base.json` (`strict`, `noImplicitAny`, `strictNullChecks`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `esModuleInterop`)
- [X] T003 [P] Create workspace typecheck config in `tsconfig.workspace.json` including `packages/**` and `apps/**`
- [X] T004 [P] Configure per-workspace tsconfig extending the base with `@shared/*` paths in `apps/telegram-gateway/tsconfig.json`, `apps/mastra-server/tsconfig.json`, `packages/shared/tsconfig.json`
- [X] T005 [P] Remove `.eslintrc.js` and keep a single flat config in `eslint.config.mjs` (including the `@mastra/*` restricted-import rule for the gateway)
- [X] T006 [P] Configure a single Vitest runner in `vitest.config.mts` covering `packages/**/tests/**/*.spec.ts` and `apps/**/tests/**/*.spec.ts`
- [X] T007 [P] Remove the legacy Jest setup: delete `jest.config.js` and drop `jest`/`ts-jest`/`@types/jest` in `package.json`
- [X] T008 [P] Confirm Prettier config `.prettierrc` and add `format` script targeting `packages/**` and `apps/**`
- [X] T009 [P] Update `.gitignore` for `dist`, `coverage`, `data/`, `.env*`, `node_modules` in `.gitignore`
- [X] T010 [P] Add new env keys to `.env.agui.example` (`OCR_ENGINE`, `OCR_MIN_CONFIDENCE`, `OUTBOUND_MAX_PER_TURN`, `TELEGRAM_PAID_MEDIA_ENABLED`, `VOICE_GATEWAY_MODEL`)

**Checkpoint**: Tooling is single-sourced (one linter, one test runner) and the workspace compiles.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared contracts, ports, config and Nest bootstrap required by every story.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T011 [P] Define the `OutboundMessageInstruction` Zod union (16 `kind`s, `MediaRef`, `PollPayload`) in `packages/shared/src/contracts/telegram-outbound.ts`
- [X] T012 [P] Contract-test the outbound union: each `kind` validates; poll 2–12 options, `quiz ⇒ correctOptionId`, `openPeriod XOR closeDate`, `media_group` 2–10 in `packages/shared/tests/contracts/telegram-outbound.spec.ts`
- [X] T013 [P] Define the inbound/outbound `MediaFormatCatalog` in `packages/shared/src/contracts/media-catalog.ts`
- [X] T014 [P] Unit-test catalog completeness (100% of content types classified) in `packages/shared/tests/contracts/media-catalog.spec.ts`
- [X] T015 [P] Add the `OutboundDispatcher` port in `packages/shared/src/ports/outbound-dispatcher.ts`
- [X] T016 [P] Add the `OcrPort` interface in `packages/shared/src/ports/ocr.ts`
- [X] T017 [P] Add the `TranscriptionPort` interface in `packages/shared/src/ports/transcription.ts`
- [X] T018 Extend `RunTrace` with `outbound: OutboundRecord[]` in `packages/shared/src/contracts/run-trace.ts`
- [X] T019 [P] Add outbound masking tests (payload secrets redacted) in `packages/shared/tests/trace/outbound-mask.spec.ts`
- [X] T020 [P] Export all new contracts/ports from `packages/shared/src/index.ts`
- [X] T021 Add a Zod-validated `GatewayConfig` schema in `apps/telegram-gateway/src/config/env.ts`
- [X] T022 Bootstrap the Nest application context and `AppModule` in `apps/telegram-gateway/src/main.ts` and `apps/telegram-gateway/src/app.module.ts`
- [X] T023 Wire the grammY bot (with `@grammyjs/transformer-throttler`) as a Nest provider in `apps/telegram-gateway/src/bot/bot.ts` and `apps/telegram-gateway/src/app.module.ts`
- [X] T024 Wire Redis session/trace stores and `AgentTargetResolver` into the module in `apps/telegram-gateway/src/app.module.ts`

**Checkpoint**: Foundation ready — contracts compile, config validates, bot boots.

---

## Phase 3: User Story 1 - Clean checkout installs, builds and tests every workspace (Priority: P1) 🎯 MVP

**Goal**: Rework the root manifest and per-workspace manifests so a clean install builds every workspace using only declared dependencies.

**Independent Test**: From a clean checkout run install + build + lint + typecheck + test with no manual dependency additions (SC-001).

### Implementation for User Story 1

- [X] T025 [US1] Rework root `package.json` to `private: true` with workspace-only scripts (`build`, `lint`, `typecheck`, `test`, `test:cov`, `audit`, `format`, `dev`) and shared dev tooling in `package.json`
- [X] T026 [P] [US1] Declare gateway runtime/dev dependencies (NestJS, grammY, ioredis, zod, fast-json-patch, pino) in `apps/telegram-gateway/package.json`
- [X] T027 [P] [US1] Declare agent-server runtime/dev dependencies (Mastra, `@ag-ui/mastra`, `ai`, `@ai-sdk/mistral`, `@mistralai/mistralai`, zod) in `apps/mastra-server/package.json`
- [X] T028 [P] [US1] Declare shared runtime/dev dependencies (zod, pino) in `packages/shared/package.json`
- [X] T029 [US1] Introduce a pnpm catalog for duplicated versions (`zod`, `pino`, `typescript`) in `pnpm-workspace.yaml` and reference it from the manifests
- [X] T030 [US1] Remove legacy/duplicate dependencies and stale `nest start` scripts from the root `package.json` (Telegraf, unused Mastra/Nest packages at root)
- [X] T031 [US1] Update the CI workflow to run the unified install/build/lint/typecheck/test/audit commands in `.github/workflows/ci.yml`
- [X] T032 [US1] Verify a clean install then `build`, `lint`, `typecheck`, `test` succeed for every workspace; record the result against `quickstart.md` §1

**Checkpoint**: US1 delivers the manifest baseline; all later stories build on it.

---

## Phase 4: User Story 2 - Legacy bot behaviors preserved and extended to full multimodal (Priority: P2)

**Goal**: Preserve every legacy capability and add inbound image OCR + voice reuse, polls, forwards and unsupported notices.

**Independent Test**: Send every content type and confirm each is handled as documented or gets an explicit unsupported notice (SC-003, SC-007, SC-008).

### Tests for User Story 2 (write first, must fail)

- [X] T033 [P] [US2] Unit-test the inbound routing table for every content type incl. unknown ⇒ unsupported in `apps/telegram-gateway/tests/unit/media-router.spec.ts`
- [X] T034 [P] [US2] Unit-test text resolution: caption+OCR merge, empty-OCR notice, quiz poll summary in `apps/telegram-gateway/tests/unit/inbound-text-resolver.spec.ts`
- [X] T035 [P] [US2] Contract-test that every supported `kind` resolves to non-empty text in `apps/telegram-gateway/tests/contract/inbound-media.spec.ts`
- [X] T036 [P] [US2] Integration-test voice→transcription→`/run`, image→OCR→`/run`, unsupported→no `/run` in `apps/telegram-gateway/tests/integration/inbound-multimodal.spec.ts`
- [X] T037 [P] [US2] Unit-test LibSQL memory retention/clear/stats in `apps/mastra-server/tests/unit/memory.spec.ts`

### Implementation for User Story 2

- [X] T038 [P] [US2] Implement the local OCR adapter (`tesseract` with `tesseract-js` fallback, `OCR_MIN_CONFIDENCE`) in `apps/telegram-gateway/src/ingress/media/ocr.adapter.ts`
- [X] T039 [P] [US2] Implement the transcription adapter reusing the Mistral voxtral voice gateway in `apps/telegram-gateway/src/ingress/media/transcription.adapter.ts`
- [X] T040 [US2] Implement the inbound media router driven by the catalog in `apps/telegram-gateway/src/ingress/media-router.ts`
- [X] T041 [US2] Implement the text resolver (poll summary, forwarded prefix, caption+OCR) in `apps/telegram-gateway/src/ingress/text-resolver.ts`
- [X] T042 [US2] Integrate the router into `apps/telegram-gateway/src/ingress/message.handler.ts`, emitting unsupported notices
- [X] T043 [US2] Port legacy commands `/start`, `/help`, `/ping`, `/memory`, `/memory_stats`, `/clear` to grammY handlers in `apps/telegram-gateway/src/commands/`
- [X] T044 [US2] Implement retained LibSQL memory adapter + config in `apps/mastra-server/src/memory/memory.adapter.ts`
- [X] T045 [US2] Port global error handling and graceful shutdown (SIGINT/SIGTERM) in `apps/telegram-gateway/src/main.ts` and `apps/telegram-gateway/src/ingress/error-handler.ts`

**Checkpoint**: US2 works independently — every inbound type handled, nothing silently dropped.

---

## Phase 5: User Story 3 - Agent sends native rich Telegram messages through AG-UI (Priority: P3)

**Goal**: The model emits a validated `telegram.outbound` AG-UI event; the gateway sends native polls, contacts, locations, venues, dice, media, etc.

**Independent Test**: Ask for a poll/contact/location/venue/dice/album and verify each arrives natively; invalid requests produce an explicit error (SC-009..SC-012).

### Tests for User Story 3 (write first, must fail)

- [X] T046 [P] [US3] Contract-test parsing of the `CUSTOM` event `telegram.outbound` in `apps/telegram-gateway/tests/contract/outbound-event.spec.ts`
- [X] T047 [P] [US3] Unit-test guardrails: cross-conversation rejected, per-turn budget exceeded, duplicate `instructionId` ignored in `apps/telegram-gateway/tests/unit/outbound-guardrails.spec.ts`
- [X] T048 [P] [US3] Unit-test the per-kind grammY sender mapping in `apps/telegram-gateway/tests/unit/grammy-senders.spec.ts`
- [X] T049 [P] [US3] Integration-test a `CUSTOM` event ⇒ exactly one native send + one `OutboundRecord` in `apps/telegram-gateway/tests/integration/outbound-send.spec.ts`

### Implementation for User Story 3

- [X] T050 [US3] Extend the AG-UI event union with `CUSTOM` and an `isCustom` helper in `packages/shared/src/contracts/agui-events.ts`
- [X] T051 [US3] Implement `OutboundDispatcher` (schema validation + routing) in `apps/telegram-gateway/src/outbound/outbound.dispatcher.ts`
- [X] T052 [US3] Implement grammY senders for all 16 kinds in `apps/telegram-gateway/src/outbound/grammy-senders/`
- [X] T053 [US3] Implement guardrails (conversation binding, per-turn budget, idempotency, paid-media flag/HITL) in `apps/telegram-gateway/src/outbound/guardrails.ts`
- [X] T054 [US3] Consume `CUSTOM` events in the run loop and dispatch via `OutboundDispatcher` in `apps/telegram-gateway/src/ingress/run-orchestrator.ts`
- [X] T055 [US3] Append `OutboundRecord` (masked) to the run trace in `apps/telegram-gateway/src/trace/run-trace-builder.ts`
- [X] T056 [US3] Implement the Mastra outbound tool that emits the `telegram.outbound` instruction in `apps/mastra-server/src/tools/telegram-outbound.tool.ts`
- [X] T057 [US3] Expose the outbound tool to the agent in `apps/mastra-server/src/agents/base.agent.ts`
- [X] T058 [US3] Feature-detect poll `questionMedia` and gate paid media in `apps/telegram-gateway/src/outbound/grammy-senders/poll.sender.ts`

**Checkpoint**: US3 works independently — the model can cause native sends safely.

---

## Phase 6: User Story 4 - One set of quality gates covers the whole repository (Priority: P4)

**Goal**: A single quality command exercises every workspace; one runner per area; gates fail on defects.

**Independent Test**: Run the quality command and confirm it fails on a deliberately introduced defect (SC-004, SC-005).

### Implementation for User Story 4

- [X] T059 [P] [US4] Configure the aggregated quality command (lint + typecheck + test + audit) in root `package.json`
- [X] T060 [P] [US4] Add coverage configuration/thresholds to `vitest.config.mts`
- [X] T061 [US4] Ensure the CI gate runs the aggregated quality command in `.github/workflows/ci.yml`
- [X] T062 [US4] Remove any remaining Jest references/config and confirm exactly one runner per code area in `package.json`, `vitest.config.mts` and residual `src/`
- [X] T063 [US4] Verify the quality command fails on an injected defect and passes on the clean baseline, per `quickstart.md` §1

**Checkpoint**: US4 guarantees the gates are trustworthy.

---

## Phase 7: User Story 5 - Dependency hygiene is preserved (Priority: P5)

**Goal**: No undeclared or unused dependencies; security automation retained.

**Independent Test**: A dependency scan reports zero undeclared imports and zero unused declarations (SC-002, SC-006).

### Implementation for User Story 5

- [X] T064 [P] [US5] Add a dependency-scan script (depcheck or knip) and wire it into the `audit`/quality flow in `package.json`
- [X] T065 [P] [US5] Remove unused dependencies found by the scan (e.g. `ioredis-mock` vs Vitest mocks, unused Nest/Mastra packages at root) in `package.json` and workspace manifests
- [X] T066 [US5] Retain/adjust pnpm `onlyBuiltDependencies` and the audit policy (threshold + advisory exceptions for still-present packages) in `package.json`
- [X] T067 [US5] Verify zero undeclared/unused imports across `package.json` and the workspace manifests, and record the result

**Checkpoint**: US5 keeps the manifest lean and secure.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, observability and final validation across stories.

- [X] T068 [P] Update documentation (`README.md`, `claude.md`, `MASTRA.md`, `MEMORY.md`) for NestJS + grammY, OCR, outbound AG-UI and memory
- [X] T069 [P] Align `.env.example`, `.env.docker`, `docker-compose.yml`, `docker-compose.agui.yml` with the new env keys
- [X] T070 [P] Include `OutboundRecord` in OTEL export and `/inspect` output in `packages/shared/src/trace/otel.ts` and `apps/telegram-gateway/src/commands/inspect.ts`
- [X] T071 Security hardening review of `apps/telegram-gateway/src/outbound/` and `packages/shared/src/trace/mask.ts`: masking chokepoint, no cross-conversation sends, no secrets in logs
- [X] T072 Remove residual legacy `src/` from the build (exclude from tsconfig/workspace) once fully ported; keep only as reference
- [ ] T073 Run the full `quickstart.md` validation end-to-end
- [X] T074 Run the final full quality suite (`lint`, `typecheck`, `test`, `audit`, `build`) per `quickstart.md` §1

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately.
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories.
- **User Stories (Phase 3+)**: Depend on Foundational.
  - US1 (manifest) should complete first because every workspace build/install depends on it.
  - US2 and US3 can proceed in parallel once US1 + Foundational are done (different files).
  - US4 and US5 depend on US1 (and ideally US2/US3) to validate real gates.
- **Polish (Phase 8)**: Depends on the desired stories.

### User Story Dependencies

- **US1 (P1)**: After Foundational — no story dependency. **MVP.**
- **US2 (P2)**: After US1 + Foundational (needs declared deps and shared catalog/ports).
- **US3 (P3)**: After US1 + Foundational; shares `telegram-outbound` contract with US2 but is independently testable.
- **US4 (P4)**: After US1; validated best after US2/US3.
- **US5 (P5)**: After US1 and US2/US3 (needs final dependency set).

### Within Each User Story

- Tests before implementation; they MUST fail first.
- Contracts/model tasks before services; services before integration.
- Record validation at each checkpoint.

### Parallel Opportunities

- All Setup `[P]` tasks (T001–T010) run in parallel.
- Foundational `[P]` tasks (T011–T017, T019–T020) run in parallel.
- US1 manifest tasks T026/T027/T028 run in parallel.
- US2 tests T033–T037 run in parallel; adapters T038/T039 run in parallel.
- US3 tests T046–T049 run in parallel.
- US4/US5 config tasks marked `[P]`.

---

## Parallel Example: User Story 3

```bash
# Tests (write first, must fail):
Task: "Contract-test telegram.outbound CUSTOM parsing in apps/telegram-gateway/tests/contract/outbound-event.spec.ts"
Task: "Unit-test guardrails in apps/telegram-gateway/tests/unit/outbound-guardrails.spec.ts"
Task: "Unit-test grammY senders in apps/telegram-gateway/tests/unit/grammy-senders.spec.ts"

# Implementation that can run in parallel:
Task: "Implement grammY senders in apps/telegram-gateway/src/outbound/grammy-senders/"
Task: "Implement Mastra outbound tool in apps/mastra-server/src/tools/telegram-outbound.tool.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (US1): clean manifest, per-workspace deps, unified quality commands.
3. **STOP and VALIDATE**: clean install + build + lint + typecheck + test succeed.
4. Deploy/demo the safe manifest baseline.

### Incremental Delivery

1. Setup + Foundational → contract/config foundation.
2. US1 → trustworthy manifest/quality baseline (MVP).
3. US2 → full inbound multimodality (text, voice, OCR images, polls, forwards).
4. US3 → model-driven native outbound (polls, contacts, locations, media).
5. US4 → trustworthy gates; US5 → lean/secure dependencies.
6. Polish → docs, OTEL/`/inspect`, final quickstart.

### Notes

- `[P]` = different files, no dependency on an incomplete task.
- `[Story]` maps every story-phase task to its user story.
- Each story is independently completable and testable at its checkpoint.
- Commit after each task or logical group.

---

## Phase 9: Convergence

**Goal**: Close the gap between the specified Mastra-centric behavior and the current
development stub. Appended by `/speckit-converge`; no existing task was modified.

- [X] T075 CRITICAL — Replace the echo stub in `apps/mastra-server/src/main.ts` with a real Mastra-backed AG-UI run handler that instantiates `createPollAgent` with `LibSqlMemoryAdapter` memory per thread/resource, streams `TEXT_MESSAGE_CONTENT`/activity events and honours `MAX_TOKENS` per Constitution V / plan: mastra-server main (contradicts)
- [X] T076 HIGH — Add an AG-UI adapter that forwards `telegram_outbound` tool results as a `CUSTOM` event named `telegram.outbound` (validated by `OutboundMessageInstructionSchema`) so the model can trigger native sends end-to-end per FR-018 / US3/AC1 / SC-009 (missing)
- [X] T077 HIGH — Wire the retained LibSQL memory (`LibSqlMemoryAdapter`) into the agent/server lifecycle and make `/clear` clear the agent thread memory in addition to the Redis session per FR-011 (partial)
- [X] T078 MEDIUM — Implement the promised `tesseract-js` OCR fallback in `apps/telegram-gateway/src/ingress/media/ocr.adapter.ts`, or remove the `tesseract-js` option and document the system `tesseract` requirement per FR-013 / research R4 (partial)
- [X] T079 MEDIUM — Feature-detect and send poll `questionMedia` in `apps/telegram-gateway/src/outbound/grammy-senders/index.ts`, or reject such instructions with a clear message per FR-020 (partial)
- [X] T080 LOW — Surface rejected outbound instructions as explicit user-visible feedback (not only an activity line in the blockquote) per FR-021 (partial)
