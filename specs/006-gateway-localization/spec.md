# Feature Specification: Gateway Message Localization

**Feature Branch**: `006-gateway-localization`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "Je veux avoir des fichiers de langue. Au niveau de la passerelle Telegram (`telegram-gateway`) : pour tous les messages déterministes émis par le code TypeScript (ex: `⏳ A run is already in progress. Use /stop to cancel it.`, menus, boutons de validation HITL), il faut sortir les chaînes en dur vers des fichiers de traduction. Structure : un dossier `locales/` avec `fr.ftl`, `en.ftl`, etc. Le bot lit automatiquement `ctx.from.language_code`, supporte la pluralisation, les variables et les genres grammaticaux sans logique `if/else`. Fallback : si un utilisateur a Telegram en breton (`br`) ou en allemand (`de`) non traduit, il bascule automatiquement sur `fr` ou `en`."

## Clarifications

### Session 2026-12-06

- Q: Which languages ship initially and which is the final default fallback? → A: French + English, with English as the default fallback; the default language is configurable in the declarative system configuration (`system.yaml`).
- Q: How is the language chosen in group/channel chats where participants differ? → A: Follow the user who triggered each message or command.
- Q: Can users choose their bot language explicitly? → A: Yes — add a `/language` command with a persisted per-user preference that takes precedence over the Telegram client language.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The bot answers in the user's own language (Priority: P1)

A user opens the bot with Telegram configured in a supported language. Every deterministic message the bot produces — welcome text, command lists, status replies, safety prompts, notices and errors — appears in that same language, with no configuration step. If the user's Telegram language is not yet translated, the bot answers in the default language so the experience stays complete and coherent instead of mixing languages or showing raw identifiers.

**Why this priority**: This is the entire user-facing value of the feature. Today the bot mixes French and English fragments in the same conversation, which is confusing and unprofessional. Speaking the user's language is the minimum viable outcome.

**Independent Test**: Set a test account's Telegram language to each supported language and to an unsupported one, then invoke `/start`, `/help`, a safety prompt and a runtime error. Verify every message appears in the expected language, and that the unsupported case falls back cleanly to the default language.

**Acceptance Scenarios**:

1. **Given** a user's Telegram language is supported, **When** they send `/help`, **Then** the entire command list is rendered in that language with no leftover text from another language.
2. **Given** a user's Telegram language is supported, **When** the bot emits a runtime notice (e.g. a run is already in progress), **Then** the notice is rendered in that language.
3. **Given** a user's Telegram language is not translated, **When** they interact with the bot, **Then** every message is rendered in the default language and the user never sees a raw translation key or a mixed-language message.
4. **Given** a user changes their Telegram language mid-session, **When** they send their next message, **Then** subsequent bot messages use the newly detected language without requiring a restart.

---

### User Story 2 - Every deterministic surface is consistently localized (Priority: P1)

All messages the gateway itself generates are covered, not just the commands. This includes safety-critical human-validation prompts (card, buttons and outcome toasts), agent-selection prompts, media-handling notices (unsupported message type, unreadable image, failed transcription), access denials, run state headers and continuation markers, diagnostic toggles, and the generic fallback error. No user-visible string remains hardcoded in the source, so a language chosen at runtime fully controls what the user sees.

**Why this priority**: Partial localization is worse than none: a safety prompt that mixes languages erodes trust in the very interaction that requires clarity. A consistent catalogue is required for the feature to be dependable.

**Independent Test**: Review the gateway's user-visible output surface by surface (commands, HITL, notices, errors, media handling, activity indicators) in two languages and confirm each string is translated and behaves identically, including escaping, emoji, placeholders and button limits.

**Acceptance Scenarios**:

1. **Given** a human-validation prompt is shown, **When** the user views the card, decision buttons and the resulting toast, **Then** all three are in the active language and the authorization check still restricts the decision to the initiating user.
2. **Given** an unsupported media message is received, **When** the bot replies with a notice, **Then** the notice is in the active language and still tells the user which formats are accepted.
3. **Given** a run fails or is interrupted, **When** the bot renders the header and failure notice, **Then** the status wording and the continuation marker are in the active language.
4. **Given** any translated message contains placeholders, **When** it is rendered, **Then** the dynamic values (agent, chat, user, trace, counts) are inserted correctly and safely escaped.
5. **Given** the source is audited, **When** user-visible strings are searched, **Then** no hardcoded user-facing sentence remains outside the translation resources.

---

### User Story 3 - A user can choose the bot language explicitly (Priority: P2)

A user whose Telegram client language is unsupported, or who simply prefers another available language, can set the bot's language with a `/language` command. The choice is confirmed in the selected language, persists across sessions and restarts, and takes precedence over the detected Telegram client language. An invalid or unsupported request is refused with a clear notice listing the available languages.

**Why this priority**: Explicit choice removes the dependency on client settings and makes the feature usable for everyone, including users who share accounts or devices. It builds on the automatic detection delivered by the P1 stories.

**Independent Test**: Set an explicit language different from the Telegram client language, verify subsequent messages follow the override; restart the gateway and verify it persists; request an unsupported language and verify a clear refusal listing the options.

**Acceptance Scenarios**:

1. **Given** a user requests an available language with `/language`, **When** the preference is saved, **Then** the confirmation and all subsequent messages use that language regardless of the Telegram client language.
2. **Given** a user has a saved language preference, **When** the gateway restarts, **Then** the preference is still applied on the user's next interaction.
3. **Given** a user requests an unsupported or malformed language, **When** the command is processed, **Then** the bot refuses clearly, lists the available languages, and keeps the previous preference unchanged.

---

### User Story 4 - Maintainers can add or refine a language safely (Priority: P3)

A maintainer adds a new language or edits an existing one by supplying translation content only, with no code changes. If a translation is incomplete, the bot gracefully falls back per term so a missing entry never produces a raw key or an empty message. Counts, plural forms and gendered phrasing are expressed correctly for each language.

**Why this priority**: The long-term value of localization depends on cheap, low-risk maintenance. It also guarantees that incomplete translations degrade gracefully rather than breaking interactions.

**Independent Test**: Add a locale with only a subset of entries, verify every screen still renders completely (missing entries fall back), then complete the locale and verify it is used. Add a message with a count to confirm correct plural forms per language.

**Acceptance Scenarios**:

1. **Given** a locale is missing some entries, **When** those messages are shown, **Then** the missing entries fall back to the default language while translated entries keep their translation.
2. **Given** a new complete locale is added, **When** a user with that Telegram language interacts, **Then** the bot uses it without any code change.
3. **Given** a message depends on a count, **When** it is rendered in each supported language, **Then** the grammatically correct singular/plural form is used.
4. **Given** a translation file is malformed or unreadable, **When** the gateway starts, **Then** the failure is reported clearly at startup instead of serving broken messages.

---

### Edge Cases

- **Unsupported or unknown Telegram language** (e.g. `br`, `de`): the bot uses the default language; no raw key and no mixed-language message is shown.
- **Missing or empty language code**: treated like an unsupported language and resolved to the default language.
- **Regional variants** (e.g. `fr-FR`, `en-GB`, `pt-BR`): resolved to their base language when the variant itself is not provided.
- **Partially translated locale**: each missing entry falls back individually to the default language; a single message is never half-translated.
- **Group or channel chats with participants using different languages**: the bot uses the language of the user who triggered each message or command, so every emitted message is in one consistent language and never mixes languages internally.
- **Explicit preference vs. client language**: a saved `/language` choice overrides the Telegram client language; an unsupported or missing saved value falls back to the client language, then to the configured default.
- **Invalid `/language` request**: the bot refuses clearly, lists available languages, and leaves the existing preference untouched.
- **Configurable default**: the operator-configured default language governs the fallback for unsupported users, missing preferences and untranslated entries.
- **Placeholders and markup**: variable placeholders, escaping rules, emoji and inline formatting must survive translation unchanged.
- **Button label limits**: translated inline-button labels must still fit platform limits without being truncated into unintelligible text.
- **Plurals and gender**: languages with more than two plural forms (when added) must select the appropriate form; gendered wording must not misrepresent the user.
- **Agent-generated content**: model answers, agent names and tool labels are produced by the agent, not the gateway, and are never translated by this feature.
- **Diagnostics and logs**: internal log lines and trace data remain in their operational language and are not part of the user-facing catalogue.
- **Language changes during a session**: without an explicit saved preference, the next interaction uses the newly detected client language; pending prompts retain the language they were created in.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST determine the preferred language for each interaction, using a saved explicit preference when present and otherwise the user's Telegram client language, without requiring any configuration to get a sensible default.
- **FR-002**: System MUST support, at minimum, French and English as user-facing languages, with English as the default fallback. The default language MUST be configurable by operators in the declarative system configuration and MUST apply whenever a preferred language is unavailable.
- **FR-003**: System MUST fall back to the default language whenever a user's preferred language has no translation, without showing raw keys or mixed-language output.
- **FR-004**: System MUST render all deterministic, gateway-generated user-facing text from external translation resources rather than hardcoded source strings.
- **FR-005**: The catalogue MUST cover, at minimum: welcome and command lists, all command replies (start, help, ping, memory, memory statistics, clear, stop, inspect, whoami, agents, verbose, language), human-validation cards/buttons/outcome toasts, agent-selection prompts, access-denial notices, run-in-progress and stop notices, failure/interruption wording, continuation markers, diagnostic-verbosity warnings and confirmations, media-handling notices, outbound rejection notices, and the generic unexpected-error message.
- **FR-006**: System MUST preserve dynamic values in translated messages — placeholders such as agent identifiers, chat/user identifiers, trace identifiers, counts and durations MUST be inserted correctly and escaped according to the channel's formatting rules.
- **FR-007**: System MUST support correct pluralization and gendered phrasing per language without ad-hoc branching in application logic.
- **FR-008**: Human-validation prompts MUST remain functionally identical across languages: the card, decision buttons and toasts are all translated, and the decision remains restricted to the initiating user.
- **FR-009**: When an entry is missing from a locale, System MUST fall back per entry to the default language rather than failing or showing an identifier.
- **FR-010**: Adding a new language MUST require only translation content, with no change to application code or behavior.
- **FR-011**: System MUST detect malformed or missing translation resources at startup and report a clear failure rather than serving broken messages.
- **FR-012**: System MUST resolve regional language variants to their base language when no variant-specific translation exists.
- **FR-013**: System MUST NOT translate agent-generated content, agent names, tool labels, user-supplied text, or internal diagnostic logs.
- **FR-014**: The active language for a message MUST be chosen consistently so that no single rendered message mixes languages.
- **FR-015**: Users MUST be able to change their Telegram client language and see the change reflected on their next interaction without restarting the bot.
- **FR-016**: System MUST keep translated inline-button labels within platform length limits and preserve their meaning.
- **FR-017**: In group and channel chats, System MUST resolve the language from the user who triggered each message or command, so each emitted message uses that user's preference without mixing languages.
- **FR-018**: System MUST provide a `/language` command that lets a user choose an available language; the choice MUST be confirmed in the selected language, persisted across sessions and restarts, and MUST take precedence over the Telegram client language.
- **FR-019**: When a user requests an unsupported or malformed language, System MUST refuse clearly, list the available languages, and leave the existing preference unchanged.
- **FR-020**: System MUST keep the existing behavior of every localized interaction — authorization, escaping, message splitting, throttling and continuation ordering — unchanged apart from the language of the text.

### Key Entities *(include if feature involves data)*

- **Locale**: A supported user-facing language, with an identifier, a human-readable name, and its position in the fallback chain; one locale is the operator-configured default.
- **Translation Entry**: A single user-facing message identified by a stable key, with one localized rendering per locale, including any placeholders and plural/gender variants.
- **Language Preference**: The language resolved for an interaction. It may be an explicit per-user stored choice (set via `/language`) that takes precedence, otherwise the user's Telegram client language, otherwise the configured default.
- **Message Surface**: A category of deterministic gateway output (command reply, safety prompt, runtime notice, media notice, error) that must be fully covered by the catalogue.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of deterministic, gateway-generated user-facing messages have a translation in every supported language.
- **SC-002**: A review of the gateway's user-visible output finds zero hardcoded user-facing sentences outside the translation resources.
- **SC-003**: A user whose Telegram language is supported sees every bot message in that language from their first interaction, with no configuration step.
- **SC-004**: A user whose Telegram language is unsupported receives complete, coherent messages in the default language in 100% of interactions, with zero raw keys or mixed-language messages.
- **SC-005**: A maintainer can add a new language using translation content alone, and it becomes available to matching users after a normal restart.
- **SC-006**: Every localized interaction preserves its prior functional outcome (same decisions accepted, same notices delivered, same ordering), verified across at least two languages.
- **SC-007**: Counts and gendered phrasing render grammatically correctly in every supported language across representative values (0, 1, 2, many).
- **SC-008**: Adding or editing a translation introduces no regression in escaping, message splitting, or button rendering.
- **SC-009**: A user who sets an explicit language sees 100% of subsequent bot messages in that language, and the preference survives a gateway restart.
- **SC-010**: In group/channel chats, messages triggered by different users are rendered in each triggering user's resolved language with zero mixed-language messages.

## Assumptions

- The scope is limited to deterministic messages emitted by the gateway's own code; conversational answers generated by the agent are out of scope and remain in whatever language the agent produces.
- French and English are the initial languages, with English as the default fallback; the default is operator-configurable, and additional languages can be added without code changes.
- The Telegram client language is the default source of preference, unless the user has saved an explicit `/language` choice.
- The explicit language preference is persisted alongside the gateway's other per-user preferences and survives restarts.
- Regional variants are acceptable to resolve to their base language.
- Translation resources are maintained as plain, human-editable files organized by locale, consistent with the gateway's existing tooling.
- The gateway continues to reuse its current message rendering stack; localization is layered onto existing message flows without redesigning them.
- Only left-to-right languages are in initial scope; right-to-left layout support is out of scope.
- Internal logs, trace records and diagnostics remain in their operational language and are excluded from the user-facing catalogue.
- The existing HTML/Markdown escaping, message-splitting, throttling and human-validation authorization behavior is preserved unchanged.
- Incomplete locales are expected during maintenance and must degrade per entry to the default language rather than blocking release.
