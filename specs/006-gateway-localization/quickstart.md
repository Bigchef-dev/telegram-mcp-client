# Quickstart: Validating Gateway Message Localization

**Feature**: `006-gateway-localization` | **Date**: 2026-12-06

A runnable guide to prove the feature end-to-end. It references, rather than duplicates, the
[translation catalogue contract](./contracts/translation-catalogue.md) and
[locale resolution contract](./contracts/language-command.md).

## Prerequisites

- Node.js 22+, pnpm 10 (`corepack enable`).
- A Redis instance for preferences (`REDIS_URL`, e.g. `redis://localhost:6379`).
- A Telegram bot token and two test accounts (set their Telegram app language to **Français** and
  **English** respectively). A third account set to an **untranslated** language (e.g. **Deutsch**) is
  useful for fallback checks.
- `gateway.language.defaultLocale: en` in `config/system.yaml` (or use the built-in default).

## Setup

```bash
pnpm install
pnpm build          # typecheck
pnpm test           # unit + contract + integration
```

## Automated validation

| Goal | Command / test |
|------|----------------|
| Catalogue completeness + dot-free IDs + no raw keys | `pnpm test -- contract/catalogue` |
| Resolution order, base-language match, fallback, plural/gender | `pnpm test -- unit/translation` |
| `/language` set / list / invalid | `pnpm test -- unit/language-command` |
| Media router emits keys | `pnpm test -- unit/media-router` |
| HITL/renderer translation + HTML escaping | `pnpm test -- unit/hitl-callbacks unit/renderer` |
| End-to-end language selection + persistence | `pnpm test -- integration/rendering-e2e` (localization cases) |

Expected: all pass with coverage thresholds met (lines ≥ 60 %, functions ≥ 55 %, branches ≥ 50 %).

## Manual validation scenarios

Start the gateway in dev mode:

```bash
pnpm dev:gateway
```

### 1. Automatic language (P1)
1. As the **Français** account, send `/start` then `/help` → every line is French, `/language` is listed.
2. As the **English** account, repeat → every line is English.
3. Trigger a deterministic notice, e.g. send a message while a run is active → the
   *run in progress* notice is in the account's language.

### 2. Fallback for unsupported language (P1)
1. As the **Deutsch** account, send `/start` → the entire message is in the default language (`en`).
2. Confirm there is no raw key (e.g. `{cmd-start}`) and no mixed-language sentence.

### 3. Explicit override and persistence (P2)
1. As the **English** account, send `/language fr` → the confirmation is in **French**.
2. Send `/help` → now in French despite the English client language.
3. Send `/language zz` (unknown) → clear refusal listing `en, fr`; `/help` remains French.
4. Restart the gateway (`Ctrl+C`, `pnpm dev:gateway`), then `/help` → still French (Redis persisted).

### 4. Safety prompt (HITL) integrity (P1)
1. Trigger a human-validation prompt (an action requiring confirmation) in a French account → the card
   header, buttons (`Approuver`/`Refuser`) and the resulting toast are French.
2. From a second account, tap a button → rejected as "not authorised"; the initiator can still decide.

### 5. Group/chat per-user language (P2)
1. In a group with both the French and English accounts, have each send a command in turn → each reply
   is rendered in that sender's resolved language; no message mixes languages.

### 6. Startup guard (P3)
1. Temporarily rename `apps/telegram-gateway/locales/fr.ftl` and set `defaultLocale: fr` → startup fails
   with a clear "default locale not loaded" message.
2. Introduce a syntax error in an `.ftl` file → startup fails with a Fluent parse error.
3. Restore the files; startup succeeds.

## Success checklist

- [ ] `en` and `fr` fully cover the catalogue; no raw keys on any surface.
- [ ] Unsupported clients receive complete default-language messages.
- [ ] `/language` sets, lists, rejects invalid input, and persists across restart.
- [ ] HITL authorization, escaping, splitting and ordering are unchanged in every language.
- [ ] Group messages follow the triggering user without mixing languages.
- [ ] Malformed/missing locales fail startup loudly.
