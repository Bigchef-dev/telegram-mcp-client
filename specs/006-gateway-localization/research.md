# Phase 0 Research: Gateway Message Localization

**Feature**: `006-gateway-localization` | **Date**: 2026-12-06

All `NEEDS CLARIFICATION` items from the Technical Context are resolved below. Decisions are grounded
in the installed package type definitions and the plugin's runtime implementation (verified in a scratch
install of `@grammyjs/i18n@1.1.2`).

---

## D1. Translation engine: `@grammyjs/i18n` (Fluent)

**Decision**: Use `@grammyjs/i18n` 1.1.2 (`I18n` class) as the Fluent engine. Load
`apps/telegram-gateway/locales/*.ftl` at startup. Use the instance method
`i18n.t(locale, key, vars)` (alias `translate`) from all gateway code. Do **not** use the plugin's
grammY middleware/session.

**Rationale**:
- It is the official grammY plugin and the user's requested standard, built on `@fluent/bundle`
  (0.17) and `@fluent/langneg` (0.6).
- The instance-level `t(locale, key, vars)` needs no `Context`, so it works for the renderer, HITL,
  media notices and callback toasts — all of which run outside grammY middleware.
- The gateway already resolves identity and preferences explicitly and passes context objects
  (`CommandContext`, `TextContext`, `InboundContext`); thread-safety, testability and the constitution's
  "no hidden globals" fit explicit injection better than session middleware.
- The plugin's `Fluent.translate` implements exactly the required fallback behavior (see D3).

**Alternatives considered**:
- `@grammyjs/i18n` middleware + sessions (`ctx.t`, `ctx.i18n.setLocale`): rejected because handlers are
  decoupled from `Context`, preferences live in Redis, and session state cannot reach renderer/HITL.
- `i18next`: rejected — not Fluent-based, no native grammY integration, more configuration for the same
  outcome.
- Raw `@fluent/bundle`: rejected — reimplements locale loading, matching and fallback that the plugin
  already provides correctly.

---

## D2. Fluent message ID format and cataloguing

**Decision**: Use **kebab-case, dot-free** message IDs grouped by a shared prefix, e.g.
`cmd-help`, `run-in-progress`, `hitl-approve`, `media-unsupported`, `renderer-tail`.

**Rationale**: The plugin splits the translation path on the first `.` to support Fluent *attributes*
(`path.split(".", 2)`); a dot in a message ID would be misinterpreted as an attribute. Fluent identifiers
are `[A-Za-z][A-Za-z0-9_-]*`, so kebab-case is valid and unambiguous. Prefixes give a readable namespace
without attributes.

**Alternatives considered**: dotted namespaces (`command.help`) — rejected (parsed as `<id>.<attribute>`).
Nested directories per domain — rejected (overkill for ~60 keys; the plugin loads a flat directory).

---

## D3. Locale resolution and fallback semantics

**Decision**: Resolve the active locale once per interaction in this order:
1. Persisted `/language` preference, if it is a registered locale.
2. Telegram `ctx.from.language_code`, matched to a registered locale (exact, then base language
   `fr-FR` → `fr`).
3. Operator default `gateway.language.defaultLocale`.
4. `en`.
Then translate with `i18n.t(resolvedLocale, key, vars)`. Rely on the plugin's per-message fallback to the
**default bundle** for any key missing from the resolved locale.

**Rationale** (verified in `@grammyjs/i18n` source):
- `Fluent.translate` iterates matched bundles, then **always appends the default bundle**, returning the
  first bundle that defines the message. This gives per-entry fallback to the default language (FR-009)
  with no custom code.
- `matchBundles` uses `@fluent/langneg` `negotiateLanguages`, which matches regional variants to their
  base language, so passing `fr-FR` resolves to `fr` when only `fr` is registered (FR-012).
- If **no** bundle defines the key, it returns the literal `{path}` and raises a warning — hence a
  catalogue-completeness test is mandatory (D6) to prevent raw keys leaking.

**Alternatives considered**: custom fallback loop — redundant with the plugin; passing an explicit
`[resolved, default]` array — unnecessary because the default bundle is always appended, but harmless
and used only if a locale is not registered.

---

## D4. Fluent isolation marks and Telegram HTML escaping

**Decision**: Construct the `I18n` instance with `fluentBundleOptions: { useIsolating: false }`. On HTML
surfaces (whoami, HITL card), **escape dynamic values before passing them as Fluent variables**; static
`<b>`/`<blockquote>` markup lives inside the `.ftl` value. On plain-text surfaces, pass raw values.

**Rationale**: Fluent inserts Unicode bidi isolation characters around placeables by default, which
corrupt Telegram HTML and break byte-level tests. Telegram HTML requires `&`, `<`, `>` escaping of any
user/agent-derived value; because translations are trusted static content, only the variables need
escaping. Keeping markup in the catalogue prevents translators from reordering escape logic.

**Alternatives considered**: post-strip isolation characters — fragile; `parse_mode: MarkdownV2` — already
avoided by the gateway.

---

## D5. Persisting the language preference

**Decision**: Extend `UserPreferenceStore` with `getLanguage(userId): Promise<string | null>` and
`setLanguage(userId, locale): Promise<void>`; implement in `RedisUserPreferenceStore` using key
`user:{userId}:language` with no TTL. Store the raw requested locale; validate against registered
locales on read.

**Rationale**: Mirrors the existing `/verbose` preference (`user:{userId}:verbose`, no TTL), survives
restarts (FR-018, SC-009), is per `telegram_user_id` (Principle II), and needs no migration. Invalid or
stale stored values degrade gracefully to client language/default (edge cases).

**Alternatives considered**: grammY sessions — introduces a second state store and cannot serve
renderer/HITL; storing in the config file — not per-user and not runtime-writable.

---

## D6. Startup validation of translation resources

**Decision**: During startup, load the directory via `i18n.loadLocalesDir(LOCALES_DIR)`, then assert:
(a) at least one locale loaded, (b) the default locale is among them, and (c) a catalogue-completeness
check passes for each registered locale. Any `FluentResource` parse error causes `createBundle` to throw
(`Failed to add resource…`), which aborts startup with a clear message (FR-011). A Vitest contract test
asserts completeness in CI.

**Rationale**: `createBundle` throws on syntax errors and logs the individual Fluent errors; the explicit
assertions cover the "missing directory / empty / default not present" cases that would otherwise degrade
silently. The completeness test stops a missing key from serving `{key}` in production.

**Alternatives considered**: lazy runtime validation only — too late; per-locale warning handler that
ignores missing messages — needed at runtime (fallback), not a substitute for completeness checks.

---

## D7. Message surfaces and how each is localized

**Decision**: Thread a bound `TranslateFn` (`(key, vars?) => string`) and the resolved `locale` through
the existing context objects:

| Surface | Mechanism |
|---------|-----------|
| Command handlers (`src/commands/*`) | `CommandContext` gains `locale` + `t`; handlers call `ctx.t('cmd-…', vars)` |
| Ingress replies (`message.handler.ts`) | `TextContext`/`InboundContext` gain `locale` + `t` |
| Media notices (`media-router.ts`) | Return `noticeKey` (not text); handler translates via `t` |
| Stream renderer (`renderer.ts`) | `RendererOptions.translate`; translate header state suffixes + tail marker |
| Run failure/timeout (`run-orchestrator.ts`) | `runTurn` input gains `t`; translate failure/timeout text |
| HITL (`hitl/callbacks.ts`) | Deps gain `t(locale,key,vars)`; `HitlRecord` stores `locale`; card/buttons/toasts translated |
| Agent/Verbose callbacks | Bot layer resolves requester locale and passes `t` |
| Generic error (`bot.ts` catch) | Resolve locale from `error.ctx.from.language_code` + preference; translate |

**Out of scope (not translated)**: agent answers/names/tool labels; `formatPoll` and `FORWARDED_PREFIX`
(agent-facing input); guardrail reason codes and trace records (operational diagnostics);
`/inspect` JSON trace payload.

**Rationale**: Consistent with the existing explicit-injection architecture and keeps each surface
independently testable. Media notices returning keys keeps the router pure (no translator dependency) and
its existing unit tests become assertions on keys.

**Alternatives considered**: global translator singleton — hidden dependency, harder to test; translating
inside `Sender` — too late (loses key/params) and mixes concerns.

---

## D8. `/language` command and locale discovery

**Decision**: Add `/language` with:
- `/language` (no args) → list registered locales and current choice (translated).
- `/language <code>` → if registered, persist and confirm in the new language; if unknown/malformed,
  refuse, list available codes, leave the previous choice intact.
Register it in `bot.ts` and add it to `/start` and `/help`. Locale codes come from
`i18n.locales` (discovered from the `locales/` directory), so adding a file enables the language with no
code change (FR-010, SC-005).

**Rationale**: Matches the plugin's documented `/language` pattern but uses the Redis preference instead
of a session. Discovery from the directory guarantees the offered list matches reality.

**Alternatives considered**: inline keyboard picker — adds callback plumbing for little benefit;
hardcoded locale list — violates FR-010.

---

## D9. Testing strategy

**Decision**:
- **Unit**: `TranslationService` (resolution order, base-language match, per-key fallback, plural/gender,
  missing-key guard), `/language` command set/list/invalid, media-router `noticeKey`, HITL translation.
- **Contract**: catalogue completeness (every key in every locale), dot-free IDs, no raw `{key}` in any
  rendered surface for representative scenarios.
- **Integration**: captured grammY API; a user in `fr`, `en`, and `de` (unsupported → default); `/language`
  persistence across a simulated restart; HTML escaping on translated whoami/HITL.

**Rationale**: Unit tests cover logic without I/O; contract tests enforce the invariants that Fluent
cannot (completeness); integration tests prove end-to-end language selection and persistence matching the
spec's acceptance scenarios.

**Alternatives considered**: snapshot tests of every message — brittle; testing only one language — misses
fallback regressions.
