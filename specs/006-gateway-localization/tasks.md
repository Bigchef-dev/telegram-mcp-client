---
description: "Task list for Gateway Message Localization (analysis-remediated)"
---

# Tasks: Gateway Message Localization

**Input**: Design documents from `/specs/006-gateway-localization/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/translation-catalogue.md, contracts/language-command.md, quickstart.md

**Tests**: REQUIRED. The project constitution (Development & Quality Workflow) mandates Vitest unit and contract tests for every code implementation task. Tests are written first and must fail before implementation.

**Organization**: Tasks are grouped by user story so each story is independently implementable and testable.

**Remediation note**: This revision resolves the `/speckit-analyze` findings: C1 (tests for env/store/generic-error/startup), C2 (`MemUserPreferenceStore`), G1 (`run-outbound-unsupported`), G2 (group per-user test), G3 (mid-session test), I1 (US1 scope narrowed), I2 (T048 dependency), I3 (T042 dependency), A1 (enumerated catalogue keys).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1 / US2 / US3 / US4 (maps to spec.md user stories)
- Every task names an exact file path.

## Path Conventions

- Monorepo root: `/home/math/Documents/telegram-mcp-client`
- Gateway app: `apps/telegram-gateway/`
- Shared package: `packages/shared/`
- Tests: `apps/telegram-gateway/tests/{unit,contract,integration}/`
- Fluent resources: `apps/telegram-gateway/locales/`

## Message ID rules (apply to every catalogue task)

- Keys are **kebab-case and dot-free** (`[a-z][a-z0-9-]*`); dots are reserved for Fluent attributes.
- `html: true` entries contain static Telegram HTML; callers HTML-escape (`&`,`<`,`>`) dynamic values.
- Plural/gender use Fluent select expressions; no `if/else` in code.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the Fluent engine dependency and the translation resource directory.

- [X] T001 Add `"@grammyjs/i18n": "^1.1.2"` to the `dependencies` in `apps/telegram-gateway/package.json`, then run `pnpm install` to update `pnpm-lock.yaml` (no other runtime dependency added).
- [X] T002 Create the translation resource directory and starter files `apps/telegram-gateway/locales/en.ftl` and `apps/telegram-gateway/locales/fr.ftl` with namespace section comments and a shared `system-unexpected-error` key (default locale `en`). Files must be valid Fluent syntax.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Translation engine, declarative config, persisted preference, and locale threading — required by ALL user stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T003 Add a `LanguageSettingsSchema` (`defaultLocale: string`, locale-id pattern `^[a-z]{2}(-[A-Z]{2})?$`, default `'en'`) and nest it as `language` under `GatewaySettingsSchema` in `packages/shared/src/config/schema.ts`; export the inferred type.
- [X] T004 [P] Add `language: { defaultLocale: 'en' }` to `DEFAULT_SYSTEM_CONFIG.gateway` in `packages/shared/src/config/defaults.ts` so the typed default config stays valid. Depends on T003.
- [X] T005 [P] In `apps/telegram-gateway/src/config/env.ts`, add `DEFAULT_LOCALE: string` and `LOCALES_DIR: string` to `AppConfig`; in `loadConfig` map `DEFAULT_LOCALE` from `system.config.gateway.language.defaultLocale` and resolve `LOCALES_DIR` to an absolute path via `fileURLToPath(new URL('../../locales', import.meta.url))` (independent of process cwd). Depends on T003.
- [X] T006 [P] Extend the `UserPreferenceStore` interface in `packages/shared/src/ports/user-preference-store.ts` with `getLanguage(userId: string): Promise<string | null>` and `setLanguage(userId: string, locale: string): Promise<void>`.
- [X] T007 Implement `getLanguage`/`setLanguage` in `apps/telegram-gateway/src/session/redis-user-preference-store.ts` using Redis key `user:{userId}:language` with **no TTL** (survives restart). Depends on T006.
- [X] T008 Extend the in-memory test double `MemUserPreferenceStore` in `apps/telegram-gateway/tests/helpers.ts` to implement `getLanguage` (default `null`) and `setLanguage` (in-memory map), so strict typecheck keeps passing after the port change. Depends on T006.
- [X] T009 Implement `TranslationService` in `apps/telegram-gateway/src/i18n/translation.ts` (exported from `apps/telegram-gateway/src/i18n/index.ts`): construct an `I18n` with `defaultLocale` and `fluentBundleOptions: { useIsolating: false }`; expose `locales`, `defaultLocale`, `hasLocale`, `resolveLocale({ preference, clientLanguage })`, `t(locale, key, vars)`, `bind(locale)`. `resolveLocale` order: preference (if registered) → client language exact then base (`fr-FR`→`fr`) → default → `en`. Loading uses `i18n.loadLocalesDir(LOCALES_DIR)`; startup validation MUST throw a clear error when the directory is empty, the default locale is not loaded, or a file fails to parse. Depends on T003, T004, T005.
- [X] T010 [P] Unit tests for `TranslationService` in `apps/telegram-gateway/tests/unit/translation.spec.ts`: exact/base language match, preference precedence, default fallback, unsupported (`de`) → default, and missing-key guard. Depends on T009.
- [X] T011 [P] Unit test in `apps/telegram-gateway/tests/integration/config-fail-fast.spec.ts` (extend) asserting `loadConfig` maps `gateway.language.defaultLocale` to `DEFAULT_LOCALE` and yields an absolute-existing `LOCALES_DIR`. Depends on T005.
- [X] T012 [P] Unit test in `apps/telegram-gateway/tests/unit/session-preference-store.spec.ts` (new) asserting `RedisUserPreferenceStore.getLanguage` returns `null` when unset and `setLanguage` writes `user:{id}:language` with no TTL. Depends on T007.
- [X] T013 Wire `TranslationService` into `apps/telegram-gateway/src/app.module.ts` (`GatewayService.start`): build it once from config, fail fast on error, pass it into `createBot`. Depends on T005, T009.
- [X] T014 Extend `BotDeps` and `createBot` in `apps/telegram-gateway/src/bot/bot.ts` to accept `TranslationService`; per update resolve the locale for the **triggering user** (`preferences.getLanguage(userId)` + `ctx.from?.language_code`) and bind `t`. Thread `locale` and `t` into `CommandContext` (`apps/telegram-gateway/src/commands/types.ts`), `TextContext` and `InboundContext` (`apps/telegram-gateway/src/ingress/message.handler.ts`). Depends on T007, T009, T013.

**Checkpoint**: Engine, config, preference, test double and locale threading are ready; user stories can begin.

---

## Phase 3: User Story 1 - Bot answers in the user's own language (Priority: P1) 🎯 MVP

**Goal**: `/start`, `/help`, `/ping` and the run-in-progress runtime notice render in the user's Telegram language, with clean fallback to the default for unsupported languages. (Safety prompts and errors are delivered by US2; they are **not** part of US1's scope.)

**Independent Test**: Accounts set to Français, English and Deutsch invoke `/start`, `/help`, `/ping` and trigger the run-in-progress notice; each message appears in the expected language (`de` → default), with no raw key or mixed-language text. Changing the client language mid-session changes the next reply (no restart).

### Tests for User Story 1

- [X] T015 [P] [US1] Unit test in `apps/telegram-gateway/tests/unit/commands-locale.spec.ts` asserting `createStartCommand`, `createHelpCommand`, `createPingCommand` use `ctx.t(...)` and render in `fr` and `en` via a bound translator.
- [X] T016 [P] [US1] Integration test in `apps/telegram-gateway/tests/integration/localization-us1.spec.ts` with a captured grammY API: French, English and unsupported (`de`) users run `/start`, `/help`, `/ping` and the run-in-progress path; assert language, default fallback, and that changing `from.language_code` between two updates changes the next reply (FR-015).
- [X] T017 [P] [US1] Integration test in `apps/telegram-gateway/tests/integration/localization-group.spec.ts` proving FR-017/SC-010: in a group, two users with different client languages each receive replies in their own resolved language with zero mixed-language messages.

### Implementation for User Story 1

- [X] T018 [US1] Add catalogue entries `cmd-start`, `cmd-help`, `cmd-ping`, `run-in-progress` to `apps/telegram-gateway/locales/en.ftl` and `apps/telegram-gateway/locales/fr.ftl` (kebab-case, dot-free).
- [X] T019 [P] [US1] Localize `apps/telegram-gateway/src/commands/start.ts` and `apps/telegram-gateway/src/commands/help.ts` to use `ctx.t('cmd-start' | 'cmd-help')`. Depends on T018.
- [X] T020 [P] [US1] Localize `apps/telegram-gateway/src/commands/ping.ts` to use `ctx.t('cmd-ping')`. Depends on T018.
- [X] T021 [US1] Localize the run-in-progress notice in `apps/telegram-gateway/src/ingress/message.handler.ts` (`ctx.t('run-in-progress')`), preserving the existing lock logic and ordering. Depends on T014, T018.

**Checkpoint**: MVP — the bot speaks the user's language on welcome, help, the connectivity reply and the busy notice.

---

## Phase 4: User Story 2 - Every deterministic surface is consistently localized (Priority: P1)

**Goal**: All remaining gateway-generated text — command replies, HITL cards/buttons/toasts, media notices, run failures, the outbound-rejection notice, renderer status text, agent/verbose callbacks and the generic error — is localized with no hardcoded user-facing sentence left.

**Independent Test**: Drive each surface (commands, HITL, media, failures, legacy outbound rejection, callbacks, generic error) in `fr` and `en`; every string is translated, escaping/authorization/ordering are unchanged, and a grep audit finds no hardcoded user-facing sentences outside `locales/`.

### Tests for User Story 2

- [X] T022 [P] [US2] Unit test in `apps/telegram-gateway/tests/unit/media-router.spec.ts` (update) asserting the router returns `noticeKey` (`media-unsupported`, `media-no-ocr`, `media-no-transcription`) instead of raw sentences.
- [X] T023 [P] [US2] Unit test in `apps/telegram-gateway/tests/unit/hitl-callbacks.spec.ts` (update) asserting card fallback, approve/reject labels, outcome toasts and expiry/authorization messages are translated per the record `locale`, and that the initiating-user restriction is unchanged.
- [X] T024 [P] [US2] Unit test in `apps/telegram-gateway/tests/unit/renderer.spec.ts` (update) asserting header state suffixes (`renderer-interrupted`, `renderer-error`) and the tail marker (`renderer-tail`) are translated.
- [X] T025 [P] [US2] Unit test in `apps/telegram-gateway/tests/unit/run-errors.spec.ts` (update) asserting `run-failed`, `run-timeout`, and the legacy **`run-outbound-unsupported`** notice are translated.
- [X] T026 [P] [US2] Unit test in `apps/telegram-gateway/tests/unit/bot-catch.spec.ts` (new) asserting `bot.catch` replies with `system-unexpected-error` in the resolved locale (covers T037).

### Implementation for User Story 2

- [X] T027 [US2] Add these enumerated catalogue keys to `apps/telegram-gateway/locales/en.ftl` and `apps/telegram-gateway/locales/fr.ftl` (one owner for all US2 keys; no wildcards):
  `cmd-memory`, `cmd-memory-stats`, `cmd-clear-success`, `cmd-clear-failed`, `cmd-clear-partial`, `cmd-stop-stopped`, `cmd-stop-none`, `cmd-inspect-none`, `cmd-inspect-not-found`, `cmd-whoami` (html), `cmd-agents-list`, `cmd-agents-selected`, `cmd-agents-denied`, `cmd-agents-denied-assistant`, `agents-selected-toast`, `agents-not-allowed-toast`, `cmd-verbose-usage`, `cmd-verbose-state`, `cmd-verbose-set`, `cmd-verbose-warning`, `verbose-confirm-enable`, `verbose-cancel`, `verbose-unchanged`, `verbose-cancelled`, `verbose-invalid`, `verbose-save-failed`, `verbose-enabled-toast`, `verbose-disabled-toast`, `media-unsupported`, `media-no-ocr`, `media-no-transcription`, `run-state-unavailable`, `run-denied`, `run-choose-agent`, `run-failed`, `run-timeout`, `run-outbound-unsupported`, `renderer-interrupted`, `renderer-error`, `renderer-tail`, `hitl-summary-fallback`, `hitl-approve`, `hitl-reject`, `hitl-approved`, `hitl-declined`, `hitl-selected`, `hitl-expired`, `hitl-not-authorised`, `hitl-no-longer-valid`, `hitl-apply-failed`, `hitl-network-error`.
- [X] T028 [P] [US2] Localize `apps/telegram-gateway/src/commands/memory.ts`, `apps/telegram-gateway/src/commands/memory-stats.ts`, `apps/telegram-gateway/src/commands/clear.ts`, `apps/telegram-gateway/src/commands/stop.ts`, `apps/telegram-gateway/src/commands/inspect.ts` via `ctx.t(...)` with variables. Depends on T027.
- [X] T029 [P] [US2] Localize `apps/telegram-gateway/src/commands/whoami.ts` using `cmd-whoami` (HTML) and HTML-escape dynamic values before passing them as Fluent variables. Depends on T027.
- [X] T030 [P] [US2] Localize `apps/telegram-gateway/src/commands/agents.ts` (list/selected/denied and `handleAgentCallback` toasts/edits) via `ctx.t(...)`. Depends on T027.
- [X] T031 [P] [US2] Localize `apps/telegram-gateway/src/commands/verbose.ts` (usage/state/warning/confirm/cancel/invalid/save-failed and callback toasts) via `ctx.t(...)`. Depends on T027.
- [X] T032 [US2] Change `apps/telegram-gateway/src/ingress/media-router.ts` to return `noticeKey` (and no translated sentence) in `RoutedInbound`, and translate it in `apps/telegram-gateway/src/ingress/message.handler.ts` using the bound `t`. Depends on T014, T027.
- [X] T033 [US2] Localize the remaining replies in `apps/telegram-gateway/src/ingress/message.handler.ts`: `run-state-unavailable`, `run-denied`, `run-choose-agent`, `run-failed`. Depends on T014, T027.
- [X] T034 [P] [US2] Add a bound translator to `runTurn`/inputs in `apps/telegram-gateway/src/ingress/run-orchestrator.ts` and translate `run-failed`, `run-timeout`, and the legacy `run-outbound-unsupported` message (line ~211) — do not translate the activity step label `telegram.outbound (unsupported)` (tool label, FR-013). Depends on T027.
- [X] T035 [P] [US2] Add `translate` to `RendererOptions` in `apps/telegram-gateway/src/egress/renderer.ts` and translate header state suffixes (`renderer-interrupted`, `renderer-error`) and the tail marker (`renderer-tail`). Depends on T027.
- [X] T036 [US2] Add `locale: string` to `HitlRecord` in `apps/telegram-gateway/src/hitl/store.ts`, persist it in `apps/telegram-gateway/src/hitl/callbacks.ts`, add `t(locale, key, vars)` to `HitlControllerDeps`, and translate the T027 HITL keys (`hitl-summary-fallback`, `hitl-approve`, `hitl-reject`, `hitl-approved`, `hitl-declined`, `hitl-selected`, `hitl-expired`, `hitl-not-authorised`, `hitl-no-longer-valid`, `hitl-apply-failed`, `hitl-network-error`) — HTML-escape dynamic values in the card. Preserve Redis correlation, initiating-user restriction and expiry checks. Depends on T027.
- [X] T037 [US2] Localize the generic error handler in `apps/telegram-gateway/src/bot/bot.ts` (`bot.catch`) using `system-unexpected-error` resolved from `error.ctx` language + preference. Depends on T014, T027.

**Checkpoint**: Every deterministic surface is localized; functional behavior (authorization, escaping, splitting, ordering) is unchanged.

---

## Phase 5: User Story 3 - A user can choose the bot language explicitly (Priority: P2)

**Goal**: `/language` lists available locales, persists a per-user choice that overrides the client language, survives restart, and rejects invalid input without changing the preference.

**Independent Test**: An English-client user sets `/language fr`, sees the confirmation and all later messages in French; `/language zz` is refused and keeps French; after a gateway restart the choice persists.

### Tests for User Story 3

- [X] T038 [P] [US3] Unit test in `apps/telegram-gateway/tests/unit/language-command.spec.ts` covering: `/language` lists locales, `/language fr` persists + confirms, `/language zz` refuses and keeps the previous value, and save failure reports `language-save-failed`.
- [X] T039 [P] [US3] Integration test in `apps/telegram-gateway/tests/integration/localization-language.spec.ts` proving the persisted choice overrides client language and survives a simulated restart (new `TranslationService`/store instance on the same Redis stub).

### Implementation for User Story 3

- [X] T040 [US3] Add catalogue entries `language-list`, `language-set`, `language-invalid`, `language-usage`, `language-save-failed` to `apps/telegram-gateway/locales/en.ftl` and `apps/telegram-gateway/locales/fr.ftl`.
- [X] T041 [US3] Implement `createLanguageCommand` in `apps/telegram-gateway/src/commands/language.ts`: `/language` lists `locales` + current, `/language <code>` validates against `TranslationService.locales`, calls `UserPreferenceStore.setLanguage`, confirms in the new locale, and refuses invalid input without state change. Depends on T006, T009.
- [X] T042 [US3] Register the `language` command in the handler list in `apps/telegram-gateway/src/bot/bot.ts` and add `/language` to the `cmd-start` and `cmd-help` texts in `locales/en.ftl` and `locales/fr.ftl`. Depends on T018, T041.

**Checkpoint**: Explicit language selection works and persists across restarts.

---

## Phase 6: User Story 4 - Maintainers can add or refine a language safely (Priority: P3)

**Goal**: Adding a language needs only a `locales/<lang>.ftl` file; incomplete locales fall back per entry; plurals/genders render correctly; malformed resources fail startup.

**Independent Test**: Add `locales/es.ftl` with a subset of keys, restart, verify Spanish users see translated entries and default-language fallback for missing ones; introduce a syntax error and verify startup fails; verify plural/gender rendering.

### Tests for User Story 4

- [X] T043 [P] [US4] Contract test in `apps/telegram-gateway/tests/contract/catalogue.spec.ts` asserting: every key in `en.ftl` exists in each shipping locale, no ID contains `.`, rendering every key never yields `{key}`, and inline-button labels are ≤ 64 bytes.
- [X] T044 [P] [US4] Unit test in `apps/telegram-gateway/tests/unit/translation-fallback.spec.ts` asserting per-entry fallback for an incomplete locale and correct plural (`one`/`other`) and gender select (using an inline Fluent source fixture with a synthetic `$gender`).
- [X] T045 [P] [US4] Integration test in `apps/telegram-gateway/tests/integration/localization-new-locale.spec.ts` proving a newly added `locales/es.ftl` is discovered with **no code change** and used for `es` users, with fallback for missing keys.
- [X] T046 [P] [US4] Integration test in `apps/telegram-gateway/tests/integration/localization-startup-guard.spec.ts` asserting startup fails clearly for (a) empty locales directory, (b) default locale not loaded, (c) malformed `.ftl` syntax (covers T047 / FR-011 / US4-AC4).

### Implementation for User Story 4

- [X] T047 [US4] Harden startup validation in `apps/telegram-gateway/src/i18n/translation.ts` and its call site in `apps/telegram-gateway/src/app.module.ts` so an empty locales directory, a missing default locale, or a Fluent parse error aborts startup with an explicit message. Depends on T009.
- [X] T048 [US4] Add a pluralized entry `cmd-memory-messages` (`{ $count -> [one] … *[other] … }`) to `apps/telegram-gateway/locales/en.ftl` and `fr.ftl` and use it in `apps/telegram-gateway/src/commands/memory.ts` (message-count line). Depends on T028, T040.
- [X] T049 [US4] Document the localization workflow (how to add a locale, key rules, escaping, fallback, startup guard, `/language`) in `README.md`, and add the `gateway.language.defaultLocale` example to `config/system.yaml` (and `config/system.docker.yaml` if present).

**Checkpoint**: New languages are safe and cheap to add; resources are validated.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T050 [P] Audit for leftover hardcoded user-facing strings in `apps/telegram-gateway/src` (excluding `formatPoll`, `FORWARDED_PREFIX`, guardrail reason codes, tool labels, trace/logs) and move any found into `locales/`.
- [X] T051 [P] Update `README.md` with the supported-locales list and `/language` usage (if not fully covered by T049).
- [X] T052 Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm audit` per the automated steps in `specs/006-gateway-localization/quickstart.md`, fixing any failures; confirm coverage thresholds (lines ≥ 60 %, functions ≥ 55 %, branches ≥ 50 %).
- [ ] T053 Execute the manual scenarios in `specs/006-gateway-localization/quickstart.md` (fr/en/unsupported, `/language` persistence, HITL, group per-user, startup guard) and record results.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup; **BLOCKS all user stories**.
- **User Stories (Phase 3–6)**: depend on Foundational.
- **Polish (Phase 7)**: depends on all desired stories.

### Key task dependencies

- T004 → T003; T005 → T003; T007 → T006; T008 → T006; T009 → T003, T004, T005.
- T010 → T009; T011 → T005; T012 → T007; T013 → T005, T009; T014 → T007, T009, T013.
- T019 → T018; T020 → T018; T021 → T014, T018.
- T028,T029,T030,T031,T032,T033,T034,T035,T036,T037 → T027 (T032,T033,T037 also → T014).
- T041 → T006, T009; T042 → T018, T041.
- T047 → T009; T048 → T028, T040; T049 → (docs).

### User Story dependencies

- **US1 (P1)**: after Foundational; no other story dependency.
- **US2 (P1)**: after Foundational; must run **after** T021 (US1) because both edit `message.handler.ts`.
- **US3 (P2)**: after Foundational; T042 edits `cmd-start`/`cmd-help` entries from T018.
- **US4 (P3)**: after Foundational; T048 refines `memory.ts` from T028; its tests validate the catalogue from US1–US3.

### Within each story

Tests MUST be written and FAIL before implementation. Catalogue keys before handler edits. Story complete before moving to next priority.

---

## Parallel Execution Examples

### Phase 2 (Foundational)
```bash
Task: "T004 [P] defaults"      # after T003
Task: "T005 [P] env.ts"        # after T003
Task: "T006 [P] port"
Task: "T008 MemUserPreferenceStore"  # after T006
Task: "T010 [P] translation unit tests"   # after T009
Task: "T011 [P] env mapping test"          # after T005
Task: "T012 [P] redis store test"          # after T007
```

### User Story 2 (independent files)
```bash
Task: "T022 [P] media-router test"
Task: "T023 [P] hitl test"
Task: "T024 [P] renderer test"
Task: "T025 [P] run-errors test"
Task: "T026 [P] bot-catch test"
# after T027:
Task: "T028 [P] memory/clear/stop/inspect"
Task: "T029 [P] whoami"
Task: "T030 [P] agents"
Task: "T031 [P] verbose"
Task: "T034 [P] run-orchestrator"
Task: "T035 [P] renderer"
```

### User Story 4 (independent tests)
```bash
Task: "T043 [P] catalogue completeness"
Task: "T044 [P] fallback + plural/gender"
Task: "T045 [P] new-locale"
Task: "T046 [P] startup guard"
```

---

## Implementation Strategy

### MVP First (User Story 1)
1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (US1).
3. **STOP and VALIDATE**: `pnpm test -- localization-us1 localization-group` + manual fr/en/de check.
4. The bot speaks the user's language on welcome, help, connectivity and the busy notice.

### Incremental Delivery
1. Setup + Foundational → engine ready.
2. US1 → MVP.
3. US2 → every deterministic surface localized (incl. legacy outbound rejection).
4. US3 → `/language` override + persistence.
5. US4 → maintainer safety (fallback, plurals, startup guard, docs).

### Notes
- Tests MUST fail before implementation (constitution).
- `[P]` tasks touch different files; do not run two tasks editing the same `.ftl` file or `message.handler.ts` concurrently.
- Commit after each task or logical group; keep functional behavior unchanged apart from language.

---

## Implementation Notes (2026-12-06)

- Implemented T001–T052. T053 (manual Telegram validation) remains for a live bot/accounts.
- Added `run-client-tools-unavailable` and `verbose-not-requester` catalogue keys discovered during
  the hardcoded-string audit.
- `TranslationService` performs startup validation (empty directory, missing default locale, and an
  extra balanced-brace guard for truncated `.ftl` files).
- Pre-existing, unrelated failure: `packages/shared/tests/config/backward-compat.spec.ts` fails
  because the working-tree `config/system.yaml` (modified before this feature) references
  `ACTIONPOP_BOT_TOKEN`/`SONDAGE_BOT_TOKEN`, which the test's fixed env does not provide.
