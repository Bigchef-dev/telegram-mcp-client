---
description: "Task list for feature 003-declarative-system-config"
---

# Tasks: Declarative System Configuration

**Input**: Design documents from `/specs/003-declarative-system-config/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: INCLUDED — the constitution's "Quality & Tests" rule requires Vitest unit + contract tests
for every code task. Config/Docker/docs tasks are validated by the quality gates.

**Organization**: Tasks are grouped by user story (P1→P4) so each is independently implementable and
testable. Paths follow plan.md.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1..US4 (user-story phase tasks only)
- Tests are declared before their implementation and MUST fail first.

## Path Conventions

Monorepo: `packages/shared/`, `apps/telegram-gateway/`, `apps/mastra-server/`, root `config/`.
Tests live under each package's `tests/` directory.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies and scaffolding for the configuration document.

- [X] T001 [P] Add the `yaml` parser dependency to `packages/shared/package.json`
- [X] T002 [P] Create the default document `config/system.yaml` from `contracts/system-config.example.yaml`
- [X] T003 [P] Add `SYSTEM_CONFIG_PATH` and `SYSTEM_CONFIG_ALLOW_OUTSIDE` to `.env.agui.example` and `.env.docker`
- [X] T004 [P] Create the config module barrel `packages/shared/src/config/index.ts` (initial export surface)
- [X] T005 [P] Ensure the configuration document is part of runtime images by copying `config/` in `apps/telegram-gateway/Dockerfile` and `apps/mastra-server/Dockerfile`

**Checkpoint**: Dependency and document location exist; nothing validates yet.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared schema, interpolation, error contract and loader used by every story.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T006 Define the versioned Zod schema in `packages/shared/src/config/schema.ts`: `version` literal `1`; `gateway.debounceMs` integer 0..5000 default 400; `gateway.maxHistoryMessages` integer 1..1000 default 20; `gateway.ocr.enabled` boolean default false; strict objects at every level
- [X] T007 Define `AgentSettings` in `packages/shared/src/config/schema.ts`: `id` slug `^[a-z0-9][a-z0-9-]{0,63}$`, `name` 1..200, `description` ≤1000, `model` non-empty, `allowedRoles`/`mcpServers` unique strings default `[]`, `a2aPeers` default `[]` with `id` slug and `agentCardUrl` http(s)
- [X] T008 Define built-in defaults in `packages/shared/src/config/defaults.ts` (debounceMs 400, maxHistoryMessages 20, ocr.enabled false, empty role/integration/peer lists)
- [X] T009 Implement `${VAR}` interpolation with `$${VAR}` literal escape in `packages/shared/src/config/interpolation.ts`, returning referenced variable names only
- [X] T010 Define `SystemConfigError` and `ValidationIssue` (`{ path, message }`) plus ordered formatting in `packages/shared/src/config/errors.ts`, never including field values
- [X] T011 Implement a recursive deep-freeze helper in `packages/shared/src/config/freeze.ts`
- [X] T012 Implement `loadSystemConfig()` in `packages/shared/src/config/loader.ts`: resolve `path` option → `SYSTEM_CONFIG_PATH` → `config/system.yaml` → `config.yaml` → defaults; confine to `repoRoot` unless `SYSTEM_CONFIG_ALLOW_OUTSIDE=true`; parse, interpolate, validate, freeze
- [X] T013 Add cross-field refinements in `packages/shared/src/config/schema.ts`: unique `agents[].id`, `defaultAgent` must reference a declared id, `gateway.ocr.endpoint` required when `enabled` is true
- [X] T014 Export `loadSystemConfig`, `SystemConfigError` and the inferred types from `packages/shared/src/config/index.ts` and `packages/shared/src/index.ts`
- [X] T015 [P] Unit-test schema validity, required fields and types in `packages/shared/tests/config/schema.spec.ts`
- [X] T016 [P] Unit-test interpolation (resolve, missing variable, `$${VAR}` escape) in `packages/shared/tests/config/interpolation.spec.ts`
- [X] T017 [P] Unit-test loader path resolution, default fallback, confinement and freeze in `packages/shared/tests/config/loader.spec.ts`
- [X] T018 [P] Contract-test that `contracts/system-config.example.yaml` validates in `packages/shared/tests/config/example-document.spec.ts`

**Checkpoint**: Shared loader is complete and tested; consumers can start.

---

## Phase 3: User Story 1 - One declarative document drives both services (Priority: P1) 🎯 MVP

**Goal**: Gateway reads its operational parameters and Mastra exposes exactly the declared agents.

**Independent Test**: Add an agent via configuration only, restart, and confirm it is exposed while the gateway uses the declared parameters (SC-001, SC-005).

### Tests for User Story 1

- [X] T019 [P] [US1] Unit-test gateway maps `gateway.debounceMs`/`maxHistoryMessages`/`ocr` into `AppConfig` in `apps/telegram-gateway/tests/unit/system-config.spec.ts`
- [X] T020 [P] [US1] Unit-test the agent factory exposes only declared agents and their models in `apps/mastra-server/tests/unit/agent-factory.spec.ts`
- [X] T021 [P] [US1] Integration-test that both services derive an identical validated view in `packages/shared/tests/config/shared-view.spec.ts`

### Implementation for User Story 1

- [X] T022 [US1] Load the system config and merge the `gateway` section into `AppConfig` in `apps/telegram-gateway/src/config/env.ts` (secrets stay env-only)
- [X] T023 [US1] Implement `createAgentFromDefinition(definition, deps)` in `apps/mastra-server/src/agents/factory.ts` (model, instructions, outbound tool)
- [X] T024 [US1] Instantiate only the declared agents from configuration at startup in `apps/mastra-server/src/main.ts`

**Checkpoint**: US1 delivers the MVP — declaration-only agent changes.

---

## Phase 4: User Story 2 - Invalid configuration fails fast (Priority: P2)

**Goal**: Malformed documents stop startup with field-level errors and no silent typos.

**Independent Test**: Each malformed document is rejected before serving, naming every offending field (SC-002, SC-003).

### Tests for User Story 2

- [X] T025 [P] [US2] Test nested unknown keys are rejected (strict at every level) in `packages/shared/tests/config/schema-strict.spec.ts`
- [X] T026 [P] [US2] Test duplicate agent ids and unknown `defaultAgent` are rejected in `packages/shared/tests/config/cross-field.spec.ts`
- [X] T027 [P] [US2] Test error aggregation is ordered by path and contains no field values in `packages/shared/tests/config/errors.spec.ts`
- [X] T028 [P] [US2] Integration-test invalid config aborts gateway startup in `apps/telegram-gateway/tests/integration/config-fail-fast.spec.ts`
- [X] T029 [P] [US2] Integration-test invalid config aborts mastra-server startup in `apps/mastra-server/tests/integration/config-fail-fast.spec.ts`

### Implementation for User Story 2

- [X] T030 [US2] Collect and order all validation issues (no first-error-only) in `packages/shared/src/config/loader.ts` and `errors.ts`
- [X] T031 [US2] Abort startup with `SystemConfigError` before serving in `apps/telegram-gateway/src/main.ts` and `apps/mastra-server/src/main.ts`

**Checkpoint**: US2 guarantees fail-fast behavior.

---

## Phase 5: User Story 3 - Secrets and imperative logic stay out (Priority: P3)

**Goal**: No secret in the document; interpolation safe; missing variable fails by name.

**Independent Test**: Document and error output contain zero secret values; unset variable fails by name (SC-004, SC-007).

### Tests for User Story 3

- [X] T032 [P] [US3] Test a missing referenced env var fails naming the variable and never its value in `packages/shared/tests/config/interpolation-secrets.spec.ts`
- [X] T033 [P] [US3] Scan the example document and assert zero secret-like values in `packages/shared/tests/config/secret-scan.spec.ts`
- [X] T034 [P] [US3] Assert resolved values are not echoed by error formatting in `packages/shared/tests/config/errors.spec.ts`

### Implementation for User Story 3

- [X] T035 [US3] Ensure interpolation errors and validation output never include values (names only) in `packages/shared/src/config/interpolation.ts` and `errors.ts`
- [X] T036 [US3] Document the secrets-vs-configuration separation and `${VAR}` usage in `README.md`

**Checkpoint**: US3 enforces zero-trust separation.

---

## Phase 6: User Story 4 - Schema grows without changing mechanics (Priority: P4)

**Goal**: Defaults, versioning and read-only view support safe extension.

**Independent Test**: Documents omitting optional fields use defaults; the validated view is immutable; version is enforced (SC-005, SC-006).

### Tests for User Story 4

- [X] T037 [P] [US4] Test documented defaults apply when optional settings are omitted in `packages/shared/tests/config/defaults.spec.ts`
- [X] T038 [P] [US4] Test `version` must be `1` in `packages/shared/tests/config/version.spec.ts`
- [X] T039 [P] [US4] Test the validated configuration is deeply frozen in `packages/shared/tests/config/freeze.spec.ts`
- [X] T040 [P] [US4] Contract-test a minimal document (required fields only) validates in `packages/shared/tests/config/minimal-document.spec.ts`

### Implementation for User Story 4

- [X] T041 [US4] Add versioning/migration guidance as code comments in `packages/shared/src/config/schema.ts` and a README section
- [X] T042 [US4] Ensure defaults are applied by the schema (not by consumers) in `packages/shared/src/config/schema.ts`

**Checkpoint**: US4 makes the schema safely extensible.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Packaging, documentation and end-to-end validation.

- [X] T043 [P] Add configuration volume/path guidance to `docker-compose.agui.yml`
- [X] T044 [P] Update `README.md` with `config/system.yaml` usage, defaults and an example
- [X] T045 Run the `quickstart.md` validation scenarios (defaults, agents, fail-fast, interpolation, paths)
- [X] T046 Run the full quality suite: `pnpm run lint && pnpm run typecheck && pnpm run test && pnpm run audit && pnpm run build`
- [X] T047 Review that no imperative/security behavior (tool impl, card verification, rendering/SSE) is configurable in `packages/shared/src/config/schema.ts` and `README.md`, and record the check

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup — BLOCKS all stories.
- **US1 (Phase 3)**: after Foundational. **MVP.**
- **US2 (Phase 4)**: after Foundational; independent of US1 but benefits from loader.
- **US3 (Phase 5)**: after Foundational; independent.
- **US4 (Phase 6)**: after Foundational; independent.
- **Polish (Phase 7)**: after desired stories.

### User Story Dependencies

- US1, US2, US3, US4 can run in parallel after Phase 2 (distinct files/tests).

### Within Each User Story

- Tests before implementation; they MUST fail first.
- Schema/loader changes are in Phase 2; story phases add tests and consumers.

### Parallel Opportunities

- Setup `[P]` T001–T005.
- Foundational tests T015–T018 in parallel.
- US1 tests T019–T021; US2 tests T025–T029; US3 tests T032–T034; US4 tests T037–T040.
- Polish docs/compose T043–T044.

---

## Parallel Example: Phase 2

```bash
Task: "Unit-test schema validity in packages/shared/tests/config/schema.spec.ts"
Task: "Unit-test interpolation in packages/shared/tests/config/interpolation.spec.ts"
Task: "Unit-test loader path resolution in packages/shared/tests/config/loader.spec.ts"
Task: "Contract-test the example document in packages/shared/tests/config/example-document.spec.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Phase 1 Setup + Phase 2 Foundational.
2. Phase 3 US1: gateway consumes parameters, Mastra exposes declared agents.
3. **STOP and VALIDATE**: add an agent via config only and confirm it is exposed.

### Incremental Delivery

1. Foundational loader → shared validation.
2. US1 → declarative agents + gateway parameters (MVP).
3. US2 → fail-fast guarantees.
4. US3 → secrets/interpolation safety.
5. US4 → defaults, versioning, immutability.
6. Polish → Docker/docs/quickstart.

### Notes

- `[P]` = different files, no dependency on an incomplete task.
- `[Story]` maps story-phase tasks to their user story.
- Commit after each task or logical group.

---

## Phase 8: Convergence

**Goal**: Close the gap between the declared configuration model and the current runtime behavior.
Appended by `/speckit-converge`; no existing task was modified.

- [X] T048 HIGH — Allow selecting any declared agent at run time (e.g. optional `agentId` in the run request, resolved via `findAgentDefinition`, unknown ids rejected) in `apps/mastra-server/src/main.ts` per FR-012 / US1/AC1 (partial)
- [X] T049 MEDIUM — Use `gateway.ocr.provider`/`gateway.ocr.endpoint` to select the OCR adapter (remote endpoint when provided), or reject non-local providers at validation, in `apps/telegram-gateway/src/bot/bot.ts` and `apps/telegram-gateway/src/config/env.ts` per FR-005 (partial)
- [X] T050 MEDIUM — Map declared model provider prefixes (`mistral/`, …) to the right provider in `apps/mastra-server/src/agents/factory.ts`, or validate/restrict supported providers at startup per FR-006 (partial)
- [X] T051 LOW — Add a secret-shape validation guard (reject `Bearer …`, `sk-…`, JWT-looking values) in `packages/shared/src/config/schema.ts` per FR-009 (partial)
- [X] T052 LOW — Fix the stale `docker-compose.agui.yml` reference to `docker-compose.yml` in `README.md` per plan: packaging (partial)

---

## Phase 9: Convergence

**Goal**: Make MCP server configuration (stdio and HTTP/SSE) declarative and actually wired to agents.
Appended by `/speckit-converge`; no existing task was modified.
Decisions: transports = both, declaration = global catalog referenced by agents, secrets = `${VAR}` references only, scope = full wiring.

- [X] T053 HIGH — Add a `mastra.mcpServers[]` catalog to the Zod schema in `packages/shared/src/config/schema.ts` as a discriminated union on `transport`: `stdio` (`command`, `args`, `env`, optional `cwd`) and `http-sse` (`url`, optional `headers`), unique by `id`, with defaults kept empty, per FR-006 / FR-014 (missing)
- [X] T054 HIGH — Instantiate a Mastra `MCPClient` per declared server in `apps/mastra-server/src/agents/factory.ts` (or a dedicated `mcp/factory.ts`) and attach the resolved tools to each agent that lists the server id; close clients gracefully on shutdown, per Constitution V (missing)
- [X] T055 HIGH — Reject agent `mcpServers` entries that do not match a catalog `id` during config validation (cross-field zod refinement with a clear fail-fast error), per FR-013 (partial)
- [X] T056 MEDIUM — Require `${VAR}` references for MCP `env` values and `headers` values and reject literal secret-shaped values in the catalog, reusing the existing interpolation and secret guard, per FR-009 (partial)
- [X] T057 HIGH — Add tests: transport-specific schema validation, unknown-server-id rejection, secret-reference guard, and factory MCP wiring with a mocked `MCPClient` (tools attached, clients closed), per plan: testing (missing)
- [X] T058 MEDIUM — Update `config/system.yaml`, `config/system.docker.yaml`, `specs/003-declarative-system-config/contracts/system-config.example.yaml`, `data-model.md`, and `quickstart.md` with stdio and http-sse MCP examples, per FR-014 (partial)
