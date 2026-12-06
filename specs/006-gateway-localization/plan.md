# Implementation Plan: Gateway Message Localization

**Branch**: `006-gateway-localization` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-gateway-localization/spec.md`

## Summary

Extract every deterministic, gateway-generated user-facing string into Fluent translation
files (`apps/telegram-gateway/locales/{en,fr}.ftl`) and render them through the official grammY
plugin `@grammyjs/i18n` (built on `@fluent/bundle`). The plugin supplies the Fluent engine, locale
loading, base-language matching and per-message fallback to the default bundle; the gateway keeps its
explicit, testable wiring by resolving a locale once per interaction and threading a bound translator
through the existing context objects.

The work has four coupled parts:

1. **Translation engine and locale resolution** (`apps/telegram-gateway/src/i18n`): a `TranslationService`
   that loads `locales/`, exposes `locales`, `resolveLocale()` and `t(locale, key, vars)` / `bind(locale)`.
   Resolution order: persisted `/language` preference → Telegram client language (base form) → the
   operator-configured default (`gateway.language.defaultLocale`) → `en`. `useIsolating: false` so
   Fluent placeables do not inject invisible bidi characters into Telegram HTML.
2. **Persisted language preference** (`UserPreferenceStore` + Redis): add `getLanguage`/`setLanguage`
   stored at `user:{userId}:language` (no TTL), alongside the existing `/verbose` preference.
3. **Catalogue coverage**: replace hardcoded strings in commands, ingress notices, HITL cards/buttons/
   toasts, the stream renderer header/tail, run-failure/timeout text, media notices, verbose and
   agent-selection callbacks, and the generic error handler. Errors carry a stable key and are
   translated at the edge; the media router returns `noticeKey` instead of a raw sentence.
4. **`/language` command** (`apps/telegram-gateway/src/commands/language.ts`): lists registered locales,
   sets and confirms the persisted preference, and rejects unknown/malformed input while leaving the
   previous choice intact. Added to the command registry and `/start` + `/help` lists.

Agent-generated content (answers, agent names, tool labels), agent-facing text (`formatPoll`,
`FORWARDED_PREFIX`) and internal logs/trace reasons are explicitly **not** translated.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict, no `any`), Node.js 22+, pnpm 10 workspace.

**Primary Dependencies**:
- `@grammyjs/i18n` 1.1.2 (new) — Fluent engine (`I18n`, `I18nFlavor`, instance `t(locale, key, vars)` and
  `locales`), backed by `@fluent/bundle` 0.17 and `@fluent/langneg` 0.6; peer `grammy ^1.10` (we run 1.48).
- grammY 1.48 (existing) for `Context.from.language_code` and inline keyboards.
- `ioredis` 6 (existing) for the persisted language preference.
- `zod` 3.25 (existing) for the new `gateway.language` config shape.
- Vitest 5.1 (existing) for unit/contract/integration tests.

**Storage**: Redis key `user:{userId}:language` (no TTL) for the explicit preference. No new database,
no schema migration. The default locale lives in the declarative `system.yaml`
(`gateway.language.defaultLocale`).

**Testing**: Vitest. Unit tests for `TranslationService` (resolution order, base-language matching,
per-key fallback, plural/gender rendering, missing-key guard), `/language` command and callbacks,
media-router `noticeKey` mapping, and HITL/renderer translation. Contract tests assert catalogue
completeness (every key present in every locale) and that no raw `{key}` leaks. Integration tests drive
a captured grammY API in `fr`, `en` and an unsupported locale, including a restart for persistence.

**Target Platform**: Linux containers (Docker Compose) and local dev via `tsx`. `locales/` already ships
inside `apps/telegram-gateway` and is copied by the existing Dockerfile `COPY apps/telegram-gateway`.

**Project Type**: pnpm monorepo — shared contracts/config/ports + Telegram gateway + Mastra server.
Localization touches only the gateway and the shared `UserPreferenceStore` port + config schema.

**Performance Goals**: Locale resolution adds at most one Redis `GET` per interaction (same order as the
existing preference/session reads); translation is synchronous in-memory Fluent formatting with no
per-message I/O.

**Constraints**: Fluent message IDs are kebab-case (`.` is reserved for attribute access); placeables
must be pre-escaped on HTML surfaces; inline-button labels ≤ 64 bytes; no isolation marks
(`useIsolating: false`); malformed translation files must fail startup; no behavioral change to
authorization, escaping, splitting, throttling or continuation ordering.

**Scale/Scope**: 2 initial locales (`en` default, `fr`); ~50–70 catalogue keys covering 12 command
handlers, HITL flows, ingress notices, renderer status text and the `/language` command; extensible to
more locales by adding `locales/<lang>.ftl` only.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment | Evidence / Mitigation |
|-----------|------------|-----------------------|
| I. Protocol-First Decoupling | **PASS** | Localization is presentation-only in the gateway. No AG-UI/agent logic is added; Mastra is untouched. |
| II. End-to-End Identity & Zero-Trust | **PASS** | The language preference is keyed by `telegram_user_id` and read per interaction; it grants no new access. Group/channel messages follow the triggering user, never bypassing identity checks. |
| III. Progressive Chat Observability | **PASS** | The single evolving message, activity block and streaming are unchanged; only status suffixes/tail marker are translated. `trace_id` propagation untouched. |
| IV. Human-in-the-Loop Integrity | **PASS** | HITL card/buttons/toasts are translated, but the Redis correlation, initiating-user restriction and expiry checks are unchanged. The resolved `locale` is persisted on the HITL record so callbacks answer in the initiator's language. |
| V. Mastra-Centric Orchestration & A2A | **PASS** | No new agent framework. `@grammyjs/i18n` is a bot-presentation library, not orchestration. MCP/A2A unchanged. |
| VI. Auditable Run Traces | **PASS** | Trace records and their internal reason codes stay in their operational language (FR-013); no new secrets or user text are persisted, and language preferences are non-sensitive. |
| Tech constraints | **PASS** | Adds one runtime dependency (`@grammyjs/i18n`, official grammY plugin), reuses Redis, strict TS/Zod, Vitest, Docker Compose. Justified in Complexity Tracking. |

**Gate result: PASS** — no unjustified violations.

**Post-design re-check (after Phase 1)**: PASS. The design keeps localization at the presentation edge,
preserves HITL authorization and Redis correlation, reuses existing config/Redis/test infrastructure,
and adds exactly one justified dependency.

## Project Structure

### Documentation (this feature)

```text
specs/006-gateway-localization/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── translation-catalogue.md     # key namespaces, placeholders, plural/gender, escaping, fallback
│   └── language-command.md          # /language contract, resolution order, config shape
└── (tasks.md — created later by /speckit-tasks)
```

### Source Code (repository root)

```text
apps/telegram-gateway/
├── locales/                         # NEW: Fluent translation files
│   ├── en.ftl                       # default
│   └── fr.ftl
└── src/
    ├── i18n/                        # NEW: translation engine + locale resolution
    │   ├── translation.ts           # TranslationService (I18n wrapper, resolveLocale, t/bind)
    │   └── index.ts
    ├── commands/
    │   ├── language.ts              # NEW: /language command
    │   ├── types.ts                 # add `locale` + `t` to CommandContext
    │   ├── start.ts / help.ts       # localize + list /language
    │   ├── ping.ts / memory.ts / memory-stats.ts / clear.ts / stop.ts
    │   ├── inspect.ts / whoami.ts / agents.ts / verbose.ts
    ├── ingress/
    │   ├── message.handler.ts       # thread locale/t; translate replies
    │   ├── media-router.ts          # return noticeKey instead of raw notice text
    │   └── run-orchestrator.ts      # translate run-failure / timeout text
    ├── egress/
    │   └── renderer.ts              # translate header status suffixes + tail marker
    ├── hitl/
    │   ├── callbacks.ts             # translate card fallback, buttons, toasts (per-record locale)
    │   └── store.ts                 # add `locale` to HitlRecord
    ├── session/
    │   └── redis-user-preference-store.ts  # getLanguage/setLanguage
    ├── bot/bot.ts                   # resolve locale per update, register /language, translate catch
    ├── config/env.ts                # DEFAULT_LOCALE + LOCALES_DIR in AppConfig
    └── app.module.ts                # build TranslationService at startup (fail fast)

packages/shared/src/
├── ports/user-preference-store.ts   # add getLanguage/setLanguage
└── config/
    ├── schema.ts                    # gateway.language.defaultLocale
    └── defaults.ts                  # default locale 'en'

apps/telegram-gateway/tests/
├── unit/translation.spec.ts         # NEW: resolution, fallback, plural/gender
├── unit/language-command.spec.ts    # NEW: /language set/list/invalid
├── contract/catalogue.spec.ts       # NEW: completeness + no-undotted-ids + no raw keys
└── (updates to media-router, hitl-callbacks, integration suites)
```

**Structure Decision**: Single existing monorepo layout. Localization is added as a focused gateway
module (`src/i18n`) plus a flat `locales/` directory inside the gateway package, mirroring the plugin's
documented structure. The shared `UserPreferenceStore` port and config schema are extended minimally so
the preference and default locale are declarative and testable.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| New runtime dependency `@grammyjs/i18n` | The spec and user require the standard grammY Fluent plugin; it provides locale loading, base-language matching and per-message fallback | Hand-rolling Fluent bundle management duplicates well-tested behavior and drifts from the ecosystem standard |
| Not using the plugin's `session`/middleware | Gateway handlers are decoupled from grammY `Context` (commands take `CommandContext`; renderer/HITL run outside middleware), and preferences live in Redis, not a grammY session | Session-based `setLocale` would add a second store and cannot reach renderer/HITL paths; explicit injection is testable and matches the existing architecture |
