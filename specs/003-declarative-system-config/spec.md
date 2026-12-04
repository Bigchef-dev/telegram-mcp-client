# Feature Specification: Declarative System Configuration

**Feature Branch**: `003-declarative-system-config`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "Centraliser un fichier `config.yaml` à la racine (ou `config/system.yaml`) chargé et validé par Zod au démarrage via `packages/shared`, qui pilote à la fois les paramètres de la passerelle Telegram et les réglages déclaratifs des agents Mastra, tout en séparant la configuration opérationnelle (YAML) de la logique et des secrets (TypeScript / `.env`)."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One declarative document drives both services (Priority: P1)

An operator edits a single human-readable configuration document to declare the exposed agents
(identity, default model, roles, referenced integrations) and the Telegram bridge's operational
parameters (response update interval, history depth, OCR activation). After restarting, both the
Mastra server and the Telegram gateway run from that same document: the declared agents are the only
ones exposed, and the gateway uses the declared parameters.

**Why this priority**: Removing duplicated, scattered configuration is the core value. Without it,
agents and gateway parameters must be changed in code and redeployed.

**Independent Test**: Add a new agent with only configuration changes, restart both services, and
confirm it is exposed and reachable while the gateway picks up the declared parameters.

**Acceptance Scenarios**:

1. **Given** a configuration document declaring agents and gateway parameters, **When** both services start, **Then** the Mastra server exposes exactly the declared agents and the gateway uses the declared values.
2. **Given** a new agent added to the document, **When** the services restart, **Then** the agent becomes available without any source-code change.
3. **Given** an agent whose instructions (prompt) are edited in the document, **When** the services restart, **Then** the agent uses the new instructions without any source-code change.
4. **Given** the same document, **When** both services load it, **Then** they each obtain the same validated, read-only view of the configuration.

---

### User Story 2 - Invalid configuration fails fast with actionable errors (Priority: P2)

An operator makes a mistake (missing required field, wrong type, typo in a key, default agent that
does not exist). The service refuses to start and reports precisely which field is wrong and why,
before any request is served, instead of failing later at runtime.

**Why this priority**: Configuration errors discovered at request time are costly and hard to
diagnose; failing at startup is cheap and explicit.

**Independent Test**: Submit a series of malformed documents and confirm each startup is refused
with an error naming every offending field.

**Acceptance Scenarios**:

1. **Given** a document missing a required field, **When** a service starts, **Then** startup is refused and the error names the missing field.
2. **Given** a document containing an unknown key, **When** a service starts, **Then** startup is refused and the unknown key is identified (typos are not silently ignored).
3. **Given** a default-agent reference that matches no declared agent, **When** a service starts, **Then** startup is refused with a cross-reference error.
4. **Given** two agents sharing an identifier, **When** a service starts, **Then** startup is refused and the duplicate identifier is reported.

---

### User Story 3 - Secrets and imperative logic stay out of the declarative document (Priority: P3)

A security reviewer verifies that the declarative document contains no secret values and cannot
change security-relevant behavior. Tokens, keys, signing secrets and the implementations of tools,
middlewares, signature verification, rendering and streaming remain in code or the environment.
The document may only reference environment variables by name.

**Why this priority**: A declarative document is often committed and shared; embedding secrets or
letting it alter security behavior would violate the project's zero-trust principles.

**Independent Test**: Inspect the document and validation output for secret values; attempt to alter a
security-relevant behavior through the document and confirm it has no effect.

**Acceptance Scenarios**:

1. **Given** the shipped example document, **When** it is scanned for secret values, **Then** none are present; only environment-variable references appear.
2. **Given** an environment-variable reference `${VAR}`, **When** the referenced variable is set, **Then** its value is resolved for runtime use without appearing in logs or error messages.
3. **Given** an environment-variable reference whose variable is unset, **When** a service starts, **Then** startup is refused and the missing variable name is reported (no secret value is leaked).

---

### User Story 4 - The schema grows without changing the loading mechanics (Priority: P4)

A maintainer adds new declarative settings (for example new agent integrations or UI options) by
extending the shared configuration schema. Existing documents that omit the new optional settings
keep working, and the loading, validation and read-only exposure behave exactly as before.

**Why this priority**: The configuration will evolve with future features; extension must not require
reworking the loader or breaking existing deployments.

**Independent Test**: Add an optional field to the schema, confirm old documents still validate and
new documents can set the field, with no change to loading behavior.

**Acceptance Scenarios**:

1. **Given** a document omitting an optional setting, **When** services start, **Then** the documented default applies and startup succeeds.
2. **Given** a newly added optional setting, **When** a document sets it, **Then** it is validated and exposed like any other setting.
3. **Given** a breaking schema change, **When** it is introduced, **Then** it is accompanied by an explicit schema version change and documented migration.

---

### Edge Cases

- The default document path is absent: services start with documented built-in defaults and emit a warning; an explicitly configured path that is absent refuses startup.
- The document is empty or contains only comments: treated as "all defaults", subject to required-field rules.
- A required environment variable referenced by interpolation is unset: startup is refused and the variable name is reported, never its would-be value.
- Two agents share the same identifier, or a default agent references an unknown identifier: startup is refused.
- An agent references a missing or unreadable A2A peer card URL: configuration validates shape only; cryptographic verification remains a runtime concern.
- Environment values containing special characters are inserted literally and never re-parsed as configuration.
- A document larger than expected or containing anchors/aliases: parsed safely; the validated result is independent of YAML-specific features.
- The configured path resolves outside the repository: rejected unless explicitly allowed by the operator.
- An agent declares no instructions: the documented default prompt applies.
- An agent declares instructions that exceed the maximum length or contain secret-like values: startup is refused with a field-level error.
- Instructions attempt to alter security behavior (for example disabling signature verification): they have no effect, because security behavior is not driven by the document.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST define a single human-editable declarative configuration document at a well-known default location, with an operator-overridable path.
- **FR-002**: The system MUST validate the entire document before serving any request; an invalid or incomplete document MUST prevent startup (fail-fast).
- **FR-003**: Validation errors MUST identify every offending field by path and explain the reason, without exposing secret values.
- **FR-004**: The document MUST reject unknown keys so typos are not silently ignored.
- **FR-005**: The document MUST declare the gateway's operational parameters: response update interval, conversation history depth, and OCR activation (including provider/endpoint when enabled).
- **FR-006**: The document MUST declare the exposed agents, each with identifier, display name, description, default model, optional instructions (prompt), allowed roles, referenced integration identifiers, and A2A peers (identifier + agent-card URL).
- **FR-007**: The document MUST declare a default agent and any default routing rules, and MUST reject references to undeclared agents.
- **FR-008**: The document MUST support environment-variable references; resolution MUST occur at load time, and an unset referenced variable MUST cause startup to fail with the variable name.
- **FR-009**: Secret values (bot token, model provider keys, signing secrets) MUST NOT be stored in the declarative document; only environment-variable names may appear.
- **FR-010**: Imperative and security-relevant behavior — tool implementations, security middleware, agent-card signature verification, message rendering and streaming state — MUST NOT be controllable through the declarative document.
- **FR-011**: Both services MUST obtain the same validated, read-only configuration view from a single shared loader; neither service may mutate it.
- **FR-012**: The Mastra server MUST expose exactly the agents declared in the document and no others.
- **FR-013**: Omitted optional settings MUST fall back to documented defaults; the presence of defaults MUST NOT mask an invalid value.
- **FR-014**: The configuration schema MUST be versioned and extensible: adding optional fields MUST NOT change loading mechanics, and breaking changes MUST carry a version change and documented migration.
- **FR-015**: Configuration changes MUST take effect after a service restart; the system is not required to hot-reload.
- **FR-016**: The document MUST be parsed safely regardless of YAML-specific features (anchors, aliases, comments), and the validated result MUST be independent of those features.
- **FR-017**: Each agent definition MAY declare its instructions (the prompt). When omitted, a documented default prompt MUST apply. Instructions MUST be plain text, MUST NOT contain secret values, and MUST NOT enable or disable security-relevant behavior (which remains imperative code).

### Key Entities

- **System Configuration**: The root declarative document, containing a gateway section and an agent-platform section, with a schema version.
- **Gateway Settings**: Update interval, history depth, and OCR activation (enabled flag, provider, endpoint).
- **Agent Platform Settings**: Default agent identifier, default routing rules, and the list of agent definitions.
- **Agent Definition**: Identifier, display name, description, default model, optional instructions (prompt), allowed roles, referenced integration identifiers, and A2A peers.
- **A2A Peer**: Identifier plus the URL of its agent card.
- **Configuration Source**: The resolved document path and the environment used for interpolation.
- **Validation Report**: The ordered list of field-level errors (path + reason) produced when a document is rejected; never contains secret values.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator can add or remove an exposed agent using only the declarative document, with zero source-code changes, and the change is visible after restart.
- **SC-002**: 100% of invalid documents tested are rejected at startup, with every offending field named.
- **SC-003**: 100% of unknown keys and duplicate agent identifiers tested are detected and rejected.
- **SC-004**: A scan of the document and of validation output finds zero secret values (0 matches).
- **SC-005**: Both services derive an identical validated view from the same document (100% field agreement).
- **SC-006**: A document omitting optional settings starts successfully using documented defaults (100% of optional fields).
- **SC-007**: A missing required environment variable is reported by name at startup in 100% of cases, with no secret value printed.
- **SC-008**: Editing an agent's declared instructions changes that agent's behavior after restart with zero source-code changes.

## Assumptions

- The default document path is `config/system.yaml`; the operator can override it through an environment variable. A legacy `config.yaml` at the repository root is also accepted.
- When the default path is absent, services start with built-in defaults and log a warning. When an explicitly configured path is absent, startup is refused.
- Secrets continue to be provided through the environment and read by each service; the declarative document only references variable names.
- The schema is versioned and includes, from this feature, the optional fields needed by the current platform (allowed roles, referenced integrations, A2A peers); future features extend it without changing loading mechanics.
- Referenced integration identifiers (for example MCP server names) are declarative references; their connection details and security remain in code or the environment.
- Agent instructions (prompts) are declarative text and can be edited per agent in the document, with a documented default when omitted.
- Agent-card signature verification, tool implementations and rendering remain imperative code and are out of scope for declarative control.
- Configuration is loaded once at startup; hot-reload is out of scope.
- Existing environment-only settings remain accepted during the migration; the declarative document becomes the preferred source for the settings it covers.
- The declarative format is a human-readable structured document (YAML), but all behavior described here concerns validation and separation of concerns rather than the specific serialization format.
