# Phase 1 Data Model: Gateway Message Localization

**Feature**: `006-gateway-localization` | **Date**: 2026-12-06

This feature adds no database schema. It introduces an in-memory translation catalogue, a Redis-backed
per-user preference, and a new field on the persisted HITL record. All entities below are derived from
[spec.md](./spec.md) and [research.md](./research.md).

---

## Entity: Locale

A supported user-facing language.

| Field | Type | Notes |
|-------|------|-------|
| `id` | `string` | Fluent locale id (e.g. `en`, `fr`). Discovered from `locales/<id>.ftl`. |
| `isDefault` | `boolean` | True for the operator-configured `gateway.language.defaultLocale`. |

**Validation rules**
- `id` MUST match `^[a-z]{2}(-[A-Z]{2})?$` when referenced in configuration.
- At least one locale MUST be loaded at startup; the configured default MUST be present (else startup
  fails — FR-011).
- The default locale MUST define every catalogue key (completeness check — FR-009/SC-001).

**Relationships**: A Locale owns many Translation Entries (one rendering per key).

---

## Entity: Translation Entry

A single deterministic user-facing message.

| Field | Type | Notes |
|-------|------|-------|
| `key` | `string` | Kebab-case, dot-free Fluent id (e.g. `run-in-progress`). Stable; referenced from code. |
| `namespace` | `string` | Prefix group: `cmd-`, `hitl-`, `media-`, `run-`, `renderer-`, `system-`, `agents-`, `verbose-`, `language-`. |
| `placeholders` | `string[]` | Fluent variables the value references (e.g. `$agent`, `$count`). |
| `variants` | `object` | Optional plural-select / gender-select branches per locale. |
| `html` | `boolean` | Whether the value contains static Telegram HTML markup (`<b>`, `<blockquote>`). |

**Validation rules**
- `key` MUST NOT contain `.` (reserved for attribute access).
- Every placeholder used in the default value MUST be supplied by the calling site (enforced by module
  tests for high-traffic surfaces).
- On `html: true` entries, dynamic variables MUST be HTML-escaped by the caller before substitution.
- Values MUST NOT be empty; plural entries MUST provide all CLDR categories the language requires
  (e.g. `en`/`fr`: `one`, `other`; future languages: as needed).

**Coverage requirement (FR-005)** — the catalogue MUST include entries for:
`cmd-start`, `cmd-help`, `cmd-ping`, `cmd-memory`, `cmd-memory-stats`, `cmd-clear` (success/partial/fail),
`cmd-stop` (stopped/none), `cmd-inspect` (none/not-found), `cmd-whoami`, `cmd-agents`
(list/selected/denied), `cmd-verbose` (usage/state/confirm/cancel/invalid/save-failed), `cmd-language`
(list/set/invalid/usage), `hitl-*` (summary-fallback, approve, reject, approved, declined, selected,
expired, not-authorised, no-longer-valid, network-error, apply-failed), `run-in-progress`,
`run-state-store-unavailable`, `run-denied`, `run-choose-agent`, `run-failed`, `run-timeout`,
`renderer-interrupted`, `renderer-error`, `renderer-tail`, `media-unsupported`, `media-no-ocr`,
`media-no-transcription`, `system-unexpected-error`.

**Relationships**: Each Translation Entry has one rendering per Locale.

---

## Entity: Language Preference

The explicit per-user choice set by `/language`.

| Field | Type | Notes |
|-------|------|-------|
| `userId` | `string` | Telegram user id (`ctx.from.id`). |
| `locale` | `string` | Requested locale id. |

**Storage**: Redis key `user:{userId}:language`, value = locale id, **no TTL** (survives restarts).

**Validation rules**
- Written only with a locale present in `i18n.locales` (FR-019); invalid input is rejected and the
  existing value is left untouched.
- Read defensively: if the stored value is no longer a registered locale, it is ignored and resolution
  falls through to the client language then default.

**State transitions**
- *unset → set*: `/language <valid>` persists and the confirmation is rendered in the new locale.
- *set → set*: `/language <other-valid>` replaces the value.
- *set → set*: `/language <invalid>` is a no-op (previous value unchanged).

---

## Entity: Locale Resolution (transient)

The per-interaction decision of which locale to use. Not persisted; computed in `TranslationService`.

| Field | Type | Notes |
|-------|------|-------|
| `preference` | `string \| null` | From `UserPreferenceStore.getLanguage(userId)`. |
| `clientLanguage` | `string \| null` | From `ctx.from.language_code` of the **triggering user**. |
| `resolved` | `string` | First registered locale in: preference → client base → default → `en`. |

**Rules**
- Resolution is per triggering user (FR-017): in groups/channels the locale follows the sender of each
  message/command, never the chat broadly.
- A pending HITL decision keeps the locale captured when the prompt was created.

**Relationships**: Consumes Locale + Language Preference; drives all Translation Entry lookups for one
rendered interaction.

---

## Entity: HITL Record (extended)

Existing Redis record (`hitl:{callbackId}`), with one new field.

| Field | Change | Notes |
|-------|--------|-------|
| `locale` | **added** (`string`) | Locale resolved for the initiating user when the prompt was sent. Used to translate callback toasts/edits even after restart. |
| (all other fields) | unchanged | `callbackId`, `suspensionId`, `kind`, `threadId`, `chatId`, `userId`, `agentId`, `messageId`, `prompt`, `summary?`, `context?`, `options?`, `createdAt`, `expiresAt`. |

**Validation rules**
- `locale` MUST be a registered locale; when reading a record written by an older version without the
  field, callers fall back to resolving from the record's `userId` preference/client default (defensive,
  no migration required).

**Relationships**: Belongs to one Language Preference / Resolution; its `prompt`/`summary`/`options`
remain agent-provided (not translated), only the card scaffolding, buttons and outcome toasts are.

---

## Config Entity: `gateway.language`

New declarative settings node in `system.yaml`.

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `defaultLocale` | `string` | `en` | Fallback language for unsupported users and untranslated entries. MUST be a registered locale at startup. |

**Validation rules**
- `defaultLocale` matches the locale-id pattern; it is validated at startup against the loaded locales.
- Exposed via `AppConfig.DEFAULT_LOCALE` and `AppConfig.LOCALES_DIR` (absolute path resolved from the
  module, not the process cwd).
