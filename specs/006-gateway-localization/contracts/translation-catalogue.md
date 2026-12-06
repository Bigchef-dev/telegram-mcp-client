# Contract: Translation Catalogue

**Feature**: `006-gateway-localization`

Defines the shape and rules of the Fluent translation files that the gateway loads at startup.

## Location and loading

- Directory: `apps/telegram-gateway/locales/`
- Files: `<locale>.ftl`, one per language. Initial set: `en.ftl` (default), `fr.ftl`.
- Engine: `@grammyjs/i18n` `I18n`, configured with:
  - `defaultLocale`: `gateway.language.defaultLocale` from `system.yaml` (default `en`)
  - `fluentBundleOptions: { useIsolating: false }`
- Loaded once at startup via `i18n.loadLocalesDir(LOCALES_DIR)` where `LOCALES_DIR` is an absolute path
  resolved from the module (`apps/telegram-gateway/locales`), independent of the process cwd.
- Adding `locales/<lang>.ftl` MUST make `<lang>` available with **no code change**.

## Message ID rules

- **Kebab-case, dot-free**: `[a-z][a-z0-9-]*`, e.g. `run-in-progress`, `hitl-approve`.
- Dots are forbidden: the engine splits on the first `.` to resolve Fluent attributes.
- IDs are **stable public keys**; renaming one is a breaking change to every calling site.

## Namespaces

| Prefix | Covers |
|--------|--------|
| `cmd-` | Command replies (`start`, `help`, `ping`, `memory`, `memory-stats`, `clear`, `stop`, `inspect`, `whoami`, `agents`, `verbose`, `language`) |
| `hitl-` | Human-validation card scaffolding, buttons, outcome toasts/edits |
| `media-` | Inbound media notices (unsupported, no OCR, no transcription) |
| `run-` | Run lifecycle notices (in progress, state store, denied, choose agent, failed, timeout) |
| `renderer-` | Evolving-message header status suffixes and continuation tail marker |
| `agents-` | Agent selection prompts and callbacks |
| `verbose-` | Diagnostic verbosity command/callbacks |
| `language-` | `/language` command replies |
| `system-` | Generic unexpected-error and system-level notices |

## Placeholders and variables

- Fluent variables use `{ $name }` syntax. Names are camelCase (e.g. `$agentId`, `$count`, `$message`).
- The calling site MUST supply every variable the default value references.
- **HTML surfaces** (`html: true` entries, e.g. `cmd-whoami`, `hitl-card`): static markup lives in the
  catalogue value; **dynamic values are escaped by the caller** (`&`, `<`, `>` → entities) before being
  passed as variables.
- **Plain-text surfaces**: pass raw values.

## Plural and gender

Use Fluent select expressions; no `if/else` in application code.

```ftl
# Plural
cmd-memory-messages =
    { $count ->
        [one] { $count } message stored
       *[other] { $count } messages stored
    }

# Gender (future capability)
language-set = Language set to { $locale }.
```

- Every language MUST provide all plural branches it requires (`en`/`fr`: `one`, `other`).
- The default branch (`*[other]`) MUST exist.

## Fallback semantics

- Resolution picks a preferred locale (see [language-command.md](./language-command.md)); translation
  then falls back **per message** to the default bundle when the key is missing in the preferred locale.
- A key missing from **all** bundles would render `{key}`; therefore:
  - the default locale MUST define every key;
  - a contract test asserts completeness (no missing keys) and blocks release otherwise.

## Completeness invariants (tested)

1. Every message ID present in `en.ftl` is present in **every** other locale (or intentionally falls back
   — tracked in the contract test allowlist, which should be empty for shipping locales).
2. No message ID contains `.`.
3. Rendering every key in every locale never yields a string matching `^\{[a-z0-9-]+\}$` (raw key).
4. Inline-button labels (e.g. `hitl-approve`) render ≤ 64 UTF-8 bytes.

## Startup failure contract

The gateway MUST refuse to start, with a clear message, when:
- the locales directory is missing or contains no `.ftl` file;
- the configured default locale is not among the loaded locales;
- any `.ftl` file fails to parse (Fluent resource error).
