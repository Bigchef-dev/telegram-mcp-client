# Feature Specification: Legacy Behavior Preservation During Workspace Rework

**Feature Branch**: `002-legacy-behavior-parity`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Regarder src/ et poser les questions si je garde les comportements" (rework the root `package.json` for the pnpm workspace while deciding which behaviors of the legacy `src/` application are preserved)

## Clarifications

### Session 2026-12-04

- Q: Which legacy Telegram behaviors must be preserved versus retired, and where should they live? → A: **Full multimodal preservation (option C)**. All legacy commands (`/start`, `/help`, `/ping`, `/memory`, `/memory_stats`, `/clear`) and ingestion paths are retained and extended: text conversation, voice (reusing the existing voice gateway), images (via a **local OCR gateway**), polls, forwarded messages, unsupported-media notices, global error handling and graceful shutdown. The authoritative set of Telegram formats is derived from the **official Telegram Bot API `Message` content types**.
- Q: Should the legacy NestJS application remain buildable/runnable or be retired? → A: **NestJS is retained** — the maintainer likes it; the rework is a **large refactor**, not a retirement. The legacy application stays the runtime framework and remains buildable and runnable.
- Q: Must the legacy per-conversation memory be preserved? → A: **Preserve it (option B)** — keep the per-conversation local database memory, history depth, semantic recall and working-memory configuration, reconciled with the new session model.
- Q: Should the bot only consume messages, or also send rich messages on the model's initiative? → A: **Both directions.** The model MUST be able to send native Telegram messages through AG-UI, including polls (with the platform's newer poll capabilities), contacts, locations, venues, dice/animated emoji, media albums and the other supported send operations.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A clean checkout installs, builds and tests every workspace (Priority: P1)

A developer clones the repository, runs a single install, then builds, lints, type-checks and tests it. Every package (`telegram-gateway`, `mastra-server`, shared contracts) finds exactly the dependencies it declares, and no workspace relies on dependencies that are only present by accident.

**Why this priority**: The repository currently mixes a legacy single-package manifest with a multi-package workspace. Without a trustworthy manifest, nothing else can be validated, and behavior preservation cannot be assessed.

**Independent Test**: From a clean checkout, run the install, build, lint, type-check and test commands declared by the repository and confirm they all succeed with no manual dependency additions.

**Acceptance Scenarios**:

1. **Given** a clean checkout and no pre-existing installed modules, **When** the developer runs the documented install command, **Then** installation completes and every declared script can locate its tooling.
2. **Given** a fully installed repository, **When** the developer runs the declared dependency-consumption commands, **Then** each workspace builds and type-checks using only its own declared dependencies.
3. **Given** a workspace that imports a dependency, **When** its manifest is inspected, **Then** that dependency is declared in the workspace that uses it.

---

### User Story 2 - Legacy bot behaviors are preserved and extended to full multimodal (Priority: P2)

A product owner reviews the behaviors implemented by the legacy application and confirms that none is lost in the rework. The legacy NestJS application remains the runtime and is refactored in place. All existing commands and ingestion paths survive, and the bot handles the full range of Telegram message content: text, voice, images (read through a local OCR gateway), polls and forwarded messages, with an explicit notice for any format outside the supported catalogue.

**Why this priority**: The rework refactors the runtime rather than replacing it. Users must keep every capability they rely on, and the new multimodal coverage (image OCR) broadens the value without regressing existing behavior.

**Independent Test**: Exercise every legacy behavior and every Telegram message content type: each is either handled as documented (text, voice, image via OCR, poll, forwarded, command) or receives an explicit unsupported notice, with no undocumented gap.

**Acceptance Scenarios**:

1. **Given** the legacy behavior inventory, **When** the reworked system is exercised, **Then** every listed capability is reachable and behaves as documented.
2. **Given** a Telegram message of any content type from the catalogue, **When** it is received, **Then** it is either processed through the matching path (text, voice, image OCR, poll, forwarded) or answered with a clear unsupported-format notice.
3. **Given** the legacy application source is retained as the runtime, **When** a developer builds and runs the repository, **Then** the legacy entry point and the new workspaces are unambiguous and all of them operate.

---

### User Story 3 - The agent sends native rich Telegram messages through AG-UI (Priority: P3)

A user asks the assistant to create a poll, share a contact, send a location or a venue, or send media. Through the AG-UI protocol, the agent asks the gateway to emit the corresponding **native** Telegram message, so the user receives a real, interactive poll (votable), a tappable contact card, a map location, a media album, etc. — not a plain-text approximation.

**Why this priority**: Native interactions are a core product value and prove the model can act, not only reply. It also exercises the outbound side of the AG-UI boundary while keeping the gateway a pure protocol client.

**Independent Test**: Ask the agent for a poll with several options and verify a native votable poll appears; repeat for a contact, a location, a venue, a dice/animated emoji, and a media group, confirming each arrives as its native type.

**Acceptance Scenarios**:

1. **Given** the agent produces a valid outbound message instruction through AG-UI, **When** the gateway receives it, **Then** it sends the matching native Telegram message to the originating conversation.
2. **Given** a poll instruction (2–12 options, poll or quiz, single or multiple answers, optional correct option/explanation/timing), **When** it is sent, **Then** a native poll is created with the requested properties and is votable.
3. **Given** an outbound instruction that fails platform validation (for example fewer than 2 or more than 12 poll options, a malformed contact, or an unsupported field), **When** it is processed, **Then** the gateway rejects it, informs the user clearly, and sends no partial or malformed message.
4. **Given** the platform returns a throttling/rate-limit response while sending, **When** the gateway handles it, **Then** it applies the existing throttling/retry policy and does not silently drop the request.

---

### User Story 4 - One set of quality gates covers the whole repository (Priority: P4)

A maintainer runs a single command that lints, type-checks, tests and audits the entire repository. Exactly one test runner is authoritative per code area, and obsolete tooling no longer conflicts with the active tooling.

**Why this priority**: Conflicting quality tooling (two linters, two test runners, stale scripts) produces false confidence and makes behavior preservation unverifiable.

**Independent Test**: Run the documented quality command and confirm it exercises every workspace and fails when a deliberate defect is introduced.

**Acceptance Scenarios**:

1. **Given** the repository dependencies are installed, **When** the maintainer runs the quality command, **Then** lint, type-check, tests and dependency audit all execute for the intended code areas.
2. **Given** a deliberately introduced defect in any workspace, **When** the quality command runs, **Then** it fails.
3. **Given** legacy and new code areas, **When** the maintainer runs tests, **Then** each area is covered by exactly one authoritative test runner.

---

### User Story 5 - Dependency hygiene is preserved (Priority: P5)

A maintainer sees a manifest in which each dependency is declared once, only where it is used, and security/dependency-bot configuration is retained.

**Why this priority**: Duplicated, misplaced or unused dependencies increase install time, attack surface and confusing failure modes.

**Independent Test**: Inspect the manifests and confirm there are no undeclared imports, no unused declarations and no single dependency declared in multiple manifests without justification.

**Acceptance Scenarios**:

1. **Given** the reworked manifests, **When** the code is scanned for external imports, **Then** each imported external package is declared in the workspace that imports it.
2. **Given** a dependency is declared, **When** the repository is scanned, **Then** it is actually referenced by code or tooling.

---

### Edge Cases

- The local OCR gateway returns empty or low-confidence text for an image: the user must receive an explicit notice (and any caption text should still be used) rather than a silent failure.
- The voice gateway (transcription) is unavailable or times out: the user must receive a clear error and the bot must continue serving other requests.
- An image carries a caption: the caption text and the OCR result must both be considered, without duplication or loss.
- A dependency is imported by more than one workspace (for example a validation library or a logger): it must remain resolvable in each workspace that imports it without being declared redundantly in an unrelated workspace.
- A Telegram content type exists in the official API but is not part of the supported catalogue: it must fall into the explicit unsupported-format path.
- An outbound instruction targets a conversation other than the one that initiated the turn: it must be rejected (the gateway may only answer its originating conversation).
- The model requests an outbound poll or contact with invalid parameters (option count out of range, missing correct option for a quiz, malformed phone number): the user must get a clear error and nothing is sent.
- The platform rate-limits an outbound send (429) or the bot lacks permission to send the requested type: the gateway must apply throttling/retry and surface a clear outcome without dropping silently.
- The model repeatedly requests sends in a loop: guardrails must prevent flooding the conversation.
- A dependency is only needed at build/test time versus at runtime: each must be classified correctly so production installs stay lean.
- Security/dependency-automation configuration references packages that no longer exist after the rework.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository root manifest MUST mark the root as private/non-publishable and MUST act as the workspace root.
- **FR-002**: Each code area (Telegram gateway, agent server, shared contracts) MUST declare every runtime dependency it imports in its own manifest.
- **FR-003**: Build-, test- and lint-only tooling MUST be declared as development dependencies, separate from runtime dependencies.
- **FR-004**: The manifest MUST NOT declare a dependency that is not referenced by code or tooling in the workspace that declares it.
- **FR-005**: Every script exposed by the manifest MUST either execute successfully in a clean install or be removed; no script may reference missing files, missing tooling or non-existent workspaces.
- **FR-006**: The repository MUST expose a single documented set of commands for install, build, lint, type-check, test and dependency audit, covering all workspaces.
- **FR-007**: The repository MUST use exactly one authoritative test runner per code area, and conflicting/obsolete test configuration MUST be removed or clearly scoped.
- **FR-008**: The repository MUST retain the dependency-security automation configuration (audit thresholds, ignored advisory policy, build-script allowlist) in a form compatible with the reworked manifests.
- **FR-009**: The legacy Telegram capabilities MUST all be preserved and extended to full multimodal behavior: `/start`, `/help`, `/ping`, `/memory`, `/memory_stats`, `/clear`; text conversation with the agent; voice transcription reusing the existing voice gateway; image understanding through a local OCR gateway; poll ingestion; forwarded-message ingestion; unsupported-media notices; global error handling; graceful shutdown.
- **FR-010**: The existing application runtime and framework MUST be retained and refactored in place rather than retired; its scripts and dependencies MUST remain functional.
- **FR-011**: Per-conversation memory persistence MUST be preserved, including local database storage, configurable history depth, semantic recall and working-memory settings, reconciled with the new session model rather than replaced by it.
- **FR-012**: The supported media inventory MUST be derived from the official Telegram message content types (for example text, animation, audio, document, photo, sticker, story, video, video note, voice, contact, dice, game, poll, location, venue) and recorded, so every format is classified as processed or explicitly unsupported.
- **FR-013**: Image messages MUST be processed through a local OCR gateway that extracts text before it is handed to the agent; when OCR yields no usable text, the user MUST receive an explicit notice and any caption text MUST still be used.
- **FR-014**: Voice and audio messages MUST reuse the existing voice gateway for transcription rather than introducing a second transcription path.
- **FR-015**: When the OCR gateway or the voice gateway is unavailable or fails, the system MUST surface a clear error to the user and MUST continue serving other requests without crashing.
- **FR-016**: Configuration required only by capabilities that are genuinely unsupported MUST be removed from the example environment files so operators are not asked for unused secrets; configuration for preserved behaviors MUST remain documented.
- **FR-017**: The system MUST support agent-initiated outbound native Telegram messages covering at least: text, photo, document, video, audio, voice, animation, video note, sticker, media group/album, location, venue, contact, poll/quiz, dice/animated emoji, and paid media where the platform and account permit it.
- **FR-018**: The AG-UI protocol MUST expose an explicit, strictly validated outbound message instruction so the agent can request any rich message without emitting raw platform calls or bypassing the gateway.
- **FR-019**: The gateway MUST translate a validated outbound instruction into the corresponding native Telegram send operation and MUST reject any attempt to send to a conversation other than the one that initiated the turn.
- **FR-020**: Poll instructions MUST support the platform's poll capabilities: 2–12 options, poll or quiz mode, single or multiple answers, correct option and explanation, timing (open period or close date), anonymous/public, and media attachments where the platform supports them.
- **FR-021**: Invalid outbound instructions MUST be rejected with clear user-visible feedback; the system MUST NOT send partial or malformed native messages.
- **FR-022**: Outbound sends MUST respect the platform's rate limits and the existing throttling/retry policy, and guardrails MUST prevent flooding the conversation.
- **FR-023**: Every outbound instruction and its outcome MUST be recorded in the run trace, purged of secrets, so the messages the model caused to be sent are auditable.

### Key Entities

- **Manifest**: The dependency and script declaration for one package or workspace root (runtime vs development dependencies, scripts, publish visibility, dependency-security policy).
- **Workspace**: An independently buildable code area with its own manifest (Telegram gateway, agent server, shared contracts).
- **Legacy Behavior Inventory**: The catalogue of user-visible and operational behaviors implemented by the legacy application (`src/`), all classified as preserved and refactored in place.
- **Media Format Catalog**: The inventory of Telegram message content types taken from the official platform, each classified as processed (text, voice, image via OCR, poll, forwarded) or explicitly unsupported, plus the symmetric set of message types the bot can send.
- **Outbound Message Instruction**: A strictly validated AG-UI request in which the agent asks the gateway to send one native Telegram message of a given type (text, poll, contact, location, venue, dice, media, etc.), with payload, target conversation and correlation identifier.
- **OCR Gateway**: The local component that extracts text from received images before the text is handed to the agent.
- **Voice Gateway**: The existing transcription component reused for voice and audio messages.
- **Dependency-Security Policy**: The audit threshold, advisory exceptions and build-script allowlist that govern dependency safety.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From a clean checkout, a single install followed by the documented build, lint, type-check and test commands complete successfully with zero manual dependency additions.
- **SC-002**: A dependency scan reports zero external imports that are undeclared in the importing workspace, and zero declared dependencies that are unreferenced.
- **SC-003**: 100% of the legacy behavior inventory is reachable after the rework, with zero unclassified or silently dropped items.
- **SC-004**: The documented quality command fails on any deliberately introduced defect and passes on the clean baseline.
- **SC-005**: Exactly one authoritative test runner executes per code area; no code area is exercised by two conflicting runners.
- **SC-006**: The dependency-security automation remains active and reports no configuration error after the rework.
- **SC-007**: 100% of the Telegram `Message` content types in the media catalogue are either processed through their matching path or answered with an explicit unsupported notice.
- **SC-008**: An image containing readable text is answered with content derived from the OCR result, and an unreadable image produces an explicit notice rather than silence.
- **SC-009**: A request to create a poll results in a native, votable poll with the requested options and properties (quiz/multiple answers where requested).
- **SC-010**: Contact, location, venue, dice and media-group requests each arrive as their native Telegram message type, not as plain text.
- **SC-011**: Invalid outbound instructions produce an explicit user-visible error and zero malformed native messages.
- **SC-012**: 100% of outbound instructions appear in the run trace with secrets purged, and outbound sends never target a conversation other than the originating one.

## Assumptions

- The developer audience has a working container/runtime toolchain and runs the documented install command; no manual global tool installation is expected beyond the declared package manager.
- The behavior inventory is derived from the current legacy source under `src/` and represents the complete set of capabilities at the time of specification.
- "Preserved" means reachable by an end user through the delivered system, not merely that the source file remains on disk.
- NestJS remains the application runtime framework and is refactored in place; the target architecture remains a multi-package monorepo with the Telegram gateway, agent server and shared contracts, built around it.
- The OCR gateway runs locally (no external vision/OCR service is required) and the existing voice gateway is reused for transcription.
- The official Telegram message content types are the reference for the media catalogue; types not handled by an explicit path fall into the unsupported notice.
- Outbound rich messages are driven solely through the AG-UI contract: the gateway stays a pure protocol client and does not import agent SDKs or contain send-business logic beyond translating validated instructions into native platform calls.
- The platform's current poll capabilities (option count, quiz mode, multiple answers, explanation, timing, and media where supported) are the reference for poll instructions.
- Legacy per-conversation memory (local database, history depth, semantic recall, working memory) is retained and coexists with the new session model.
- Dependencies shared by several workspaces are permitted to appear in each workspace that imports them, but are not permitted in a workspace that does not import them.
- Repository quality expectations (lint, type-check, tests, audit) remain mandatory and are not relaxed by the rework.
