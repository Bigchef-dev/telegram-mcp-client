# Contract: Locale Resolution and `/language`

**Feature**: `006-gateway-localization`

Defines how the gateway chooses the active language and the user-facing `/language` command.

## Locale resolution order (per interaction)

Evaluated for the **triggering user** of each message/command (FR-017):

1. **Persisted preference** — `UserPreferenceStore.getLanguage(userId)`; used if it is a registered locale.
2. **Telegram client language** — `ctx.from.language_code`; matched exact, then by base language
   (`fr-FR` → `fr`); used if a registered locale matches.
3. **Configured default** — `gateway.language.defaultLocale`.
4. **`en`**.

Notes:
- Unsupported languages (`de`, `br`, …) and missing/empty language codes resolve to the default (FR-003).
- No single rendered message mixes languages: one locale is resolved and bound per interaction.
- Regional variants resolve to their base language when no variant file exists (FR-012).

## `TranslationService` interface

```ts
type TranslationVars = Record<string, string | number>;
type TranslateFn = (key: string, vars?: TranslationVars) => string;

interface TranslationService {
  readonly locales: string[];          // registered locale ids
  readonly defaultLocale: string;      // configured default
  hasLocale(locale: string): boolean;
  resolveLocale(input: {
    preference?: string | null;
    clientLanguage?: string | null;
  }): string;                          // always a registered locale
  t(locale: string, key: string, vars?: TranslationVars): string;
  bind(locale: string): TranslateFn;   // pre-bound translator for a surface
}
```

## `/language` command

### Forms

| Input | Behavior |
|-------|----------|
| `/language` | Reply with the current locale and the list of available locales (in the current locale). |
| `/language <code>` | If `<code>` is a registered locale: persist it, confirm **in the new locale**. Otherwise: refuse, list available codes, keep the previous preference. |
| `/language <junk>` | Same as unknown: refuse clearly, no state change. |

### Persistence
- Successful selection writes `UserPreferenceStore.setLanguage(userId, code)` → Redis
  `user:{userId}:language` (no TTL).
- The preference survives gateway restarts (FR-018, SC-009) and takes precedence over client language.

### Response catalogue keys
- `language-list` — available locales + current selection (variables: `$current`, `$available`).
- `language-set` — confirmation (variable: `$locale`).
- `language-invalid` — refusal + available list (variable: `$available`).
- `language-usage` — when arguments are malformed.
- `language-save-failed` — persistence error.

### Errors
- Unknown/malformed input MUST NOT change the stored preference (FR-019).
- If persistence fails, reply with a translated `language-save-failed` notice; do not claim success.

## Configuration

```yaml
gateway:
  language:
    defaultLocale: en   # MUST be a registered locale; validated at startup
```

Exposed to code as `AppConfig.DEFAULT_LOCALE`; `AppConfig.LOCALES_DIR` is resolved internally to an
absolute path.

## Surfaces that MUST honor the resolved locale

`cmd-*` handlers, `run-*` notices, `media-*` notices, `renderer-*` status text, `hitl-*` cards/buttons/
toasts, `agents-*` and `verbose-*` callbacks, and the generic `system-unexpected-error` handler.

## Surfaces explicitly exempt

Agent answers, agent names, tool labels, `formatPoll`/`FORWARDED_PREFIX` (agent-facing input), guardrail
reason codes, trace records and `/inspect` payloads (operational diagnostics).
