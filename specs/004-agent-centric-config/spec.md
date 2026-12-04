# Feature Specification: Agent-Centric Declarative Platform Configuration

**Feature Branch**: `004-agent-centric-config`

**Created**: 2026-12-04

**Status**: Draft

**Input**: User description: "One centralised declarative document (config/system.yaml), validated strictly at startup, containing no plaintext secrets but only environment-variable references, must drive the local Mastra agents, the remote A2A agents, the MCP servers and the role-based access rules. Agents, delegation targets, integrations and HITL front-end tools must all be declared in one place and consumed identically by the Telegram gateway and the Mastra server."

## Clarifications

### Session 2026-12-04

- Q: When a declared remote agent card or MCP server cannot be reached at service startup, should the service refuse to start or start in a degraded state? → A: Always start — only the declaration shape is validated at startup; each agent card is fetched and verified before any delegation, MCP connections are attempted without blocking startup, and unreachable units are logged and unavailable until reachable.
- Q: Should a remote A2A peer be defined only as a catalogue agent of type remote, or may an agent also declare inline remote peers that are not in the catalogue? → A: Catalogue entries of type remote are canonical; inline peers remain supported only as a backward-compatible shorthand for peers that are not catalogue agents, and must not reuse a catalogue agent identifier.
- Q: Should forwarding the user's own credentials to MCP servers and remote A2A agents be enabled by default, or must each unit opt in explicitly? → A: Disabled by default; each integration and each remote peer opts in explicitly.
- Q: When a user is denied an agent (no role, or a role that does not grant that agent), should the bot reply explicitly, and should that reply reveal which agents exist? → A: Explicit refusal with one generic message for both "unknown user" and "agent not permitted"; no agent or integration name is revealed.
- Q: On the shared default bot, when a user has not yet selected an agent in the current conversation, which agent should handle the message? → A: The platform default agent when the user's roles permit it; otherwise a prompt listing the agents the user's roles permit (or the generic refusal when the user is permitted none).
- Q: When an inline A2A peer declares no verification key, should the whole configuration be refused at startup (as for catalogue remote agents), or should startup succeed with that peer unusable for delegation? → A: Startup succeeds; the peer stays declared but every delegation to it is refused (fail closed) with a startup warning.
- Q: Who is allowed to approve or reject a pending human validation? → A: Only the Telegram user who initiated the turn; every other user is refused.
- Q: Should a human validation be requestable by the agent itself, or only triggered by the operator's declared policy? → A: Both, with strict separation: operator-declared approval requirements are the only, non-bypassable security boundary; agent-requested confirmations are an authorised UX capability the operator may grant, and never a substitute for a declared requirement.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One agent-centric document declares the whole platform (Priority: P1)

An operator edits a single human-readable document to declare the agent catalogue (local agents and
remote A2A agents), the delegation graph between them, the MCP servers they may use, the roles and
the permissions attached to those roles, the front-end interaction tools each agent may use, and the
gateway's operational parameters. After a restart, the Mastra server exposes exactly the declared
agents and connections, and the Telegram gateway runs on the same document.

**Why this priority**: This is the core value of the feature. Without it, every new agent, remote
peer, integration or permission change requires a source change and a redeployment.

**Independent Test**: Add a remote agent, a new MCP server and a new role using only the document,
restart both services, and confirm the agent is exposed and reachable by the permitted roles while
the new server is available only to agents that declare it.

**Acceptance Scenarios**:

1. **Given** a document declaring local agents, remote agents, MCP servers and roles, **When** both services start, **Then** the agent server exposes exactly the declared agents and the gateway uses the declared gateway parameters.
2. **Given** a new local agent added to the document, **When** the services restart, **Then** the agent is available without any source-code change.
3. **Given** an existing local agent converted into a remote agent in the document, **When** the services restart, **Then** the agent is reached through its declared remote endpoint instead of being executed locally.
4. **Given** an agent whose instructions, model or permitted interaction tools are edited, **When** the services restart, **Then** the agent behaves according to the new declaration without any source-code change.
5. **Given** the same document, **When** both services load it, **Then** each obtains the same validated, read-only view.

---

### User Story 2 - Invalid or inconsistent configuration fails fast (Priority: P2)

An operator makes a mistake: a missing field, a wrong type, an unknown key, an agent delegating to a
non-existent peer, a role granting an undeclared integration, a user mapped to an undeclared role, a
duplicate identifier, or a delegation cycle. The service refuses to start and reports every problem
at once, naming each offending location, before serving any message.

**Why this priority**: Broken references and typos discovered at request time are costly and
dangerous; failing at startup is cheap, explicit and repeatable.

**Independent Test**: Submit a series of malformed documents (including broken references and a
delegation cycle) and confirm each startup is refused with every offending location named in a single
report.

**Acceptance Scenarios**:

1. **Given** a document missing a required field, **When** a service starts, **Then** startup is refused and the error names the missing field.
2. **Given** a document containing an unknown key, **When** a service starts, **Then** startup is refused and the unknown key is identified.
3. **Given** an agent delegating to an undeclared agent, **When** a service starts, **Then** startup is refused with a cross-reference error naming both sides.
4. **Given** a role granting an undeclared agent or an undeclared MCP server, **When** a service starts, **Then** startup is refused and the offending role entry is named.
5. **Given** a user mapped to an undeclared role, or a default-role list naming an undeclared role, **When** a service starts, **Then** startup is refused.
6. **Given** two agents sharing an identifier, or a delegation cycle, **When** a service starts, **Then** startup is refused and the duplicate or cycle is reported.
7. **Given** several independent faults in one document, **When** a service starts, **Then** one report lists every fault rather than only the first one.

---

### User Story 3 - Secrets and security behaviour stay out of the document (Priority: P3)

A security reviewer verifies that the declarative document contains no secret value and cannot
weaken security behaviour. Bot tokens, signing secrets, provider keys and remote-agent verification
keys appear only as references to environment variables. Signature verification of remote agents,
identity signing and access-check implementation remain imperative code and cannot be disabled,
altered or bypassed by editing the document.

**Why this priority**: The document is committed, copied and shared; embedding secrets or granting it
control over security behaviour would break the platform's zero-trust guarantees.

**Independent Test**: Scan the shipped example document and a set of validation reports for secret
values; attempt to disable remote-agent verification and to inject a literal credential through the
document and confirm both are rejected at startup.

**Acceptance Scenarios**:

1. **Given** the shipped example document, **When** it is scanned, **Then** it contains zero secret values and only environment-variable references.
2. **Given** a document that embeds a literal bot token, provider key or bearer credential, **When** a service starts, **Then** startup is refused and the offending location is named without echoing the value.
3. **Given** an environment-variable reference whose variable is unset, **When** a service starts, **Then** startup is refused and the variable name is reported, never a would-be value.
4. **Given** a document that attempts to switch off remote-agent signature verification, **When** a service starts, **Then** the attempt is rejected and verification stays enforced.
5. **Given** a validation failure or a runtime error, **When** logs and error reports are inspected, **Then** no resolved secret value appears in either.

---

### User Story 4 - Identity and roles determine what each user can reach (Priority: P4)

A user writes to the bot. The platform resolves the Telegram identity to one or more roles, and only
the agents and integrations granted to those roles are offered. A user with no role is refused. An
administrator grants or revokes an agent or an integration for a role by editing the document, and the
change applies after a restart without touching code.

**Why this priority**: Multi-user access with least privilege is the reason the role model exists;
without enforcement the declared permissions are decorative.

**Independent Test**: With a document declaring three roles, connect as a user of each role and with
an unmapped identity, then confirm the visible agents and usable integrations match the grants exactly.

**Acceptance Scenarios**:

1. **Given** a role granting a subset of agents, **When** a user holding that role lists the available agents, **Then** only the granted agents are offered.
2. **Given** a user holding several roles, **When** the user lists the available agents, **Then** the union of the granted agents is offered.
3. **Given** an identity absent from the user mapping, **When** the user writes to the bot, **Then** the declared default roles apply; when that default is empty, the user is refused with the same generic message as any other denial.
4. **Given** an agent declaring integrations and a role granting only a subset of them, **When** that agent runs for that user, **Then** only the intersection of integrations is reachable.
5. **Given** an agent whose permitted-role declaration is narrower than a role's grant, **When** a user of that role runs the agent, **Then** access is denied (the narrower declaration wins).
6. **Given** a role grant edited in the document, **When** the services restart, **Then** the user's accessible agents change accordingly with zero source-code changes.

---

### User Story 5 - One default bot with optional per-agent bots (Priority: P5)

An operator runs a single default Telegram bot that lets each user choose among the agents their roles
permit, and optionally dedicates additional bots to specific agents. A message arriving on a dedicated
bot is routed straight to that agent; a message arriving on the default bot is routed to the agent the
user selected. All bots are declared in the same document.

**Why this priority**: It lets specialised assistants present a dedicated identity without duplicating
configuration, while keeping a single entry point for general use.

**Independent Test**: Declare a default bot and one dedicated bot, then message both: the dedicated
bot answers with its agent only, and the default bot offers the agents permitted by the user's roles.

**Acceptance Scenarios**:

1. **Given** a default bot and an agent without its own binding, **When** a permitted user messages the default bot without having selected an agent, **Then** the platform default agent handles the message.
2. **Given** an agent with its own binding, **When** a user messages that dedicated bot, **Then** the conversation is routed to that agent only, after the access check.
3. **Given** a bot token declared both as the default and by an agent, **When** a service starts, **Then** startup is refused and both locations are named.
4. **Given** a document declaring no bot at all, **When** the gateway starts, **Then** startup is refused with a message explaining how to declare one.
5. **Given** a user without access to an agent bound to a dedicated bot, **When** the user messages that bot, **Then** the request is refused and no agent content is produced.

---

### Edge Cases

- A user requests an agent that exists but is not granted, versus an agent that does not exist: both receive the identical generic refusal, so the catalogue cannot be enumerated.
- A user's roles permit several agents and no selection exists on the default bot: the platform default agent is used when permitted, otherwise the user is offered only the permitted agents.
- The access-control section is absent: per-agent permitted-role declarations govern access; an agent declaring no role restriction remains reachable by any authenticated user (documented legacy behaviour).
- The access-control section is present but empty: every user is denied, since no role grants anything.
- A user identifier maps to several roles, one of which does not exist, or the same identifier appears twice with different names: startup is refused.
- A role lists the wildcard alongside explicit identifiers: rejected as ambiguous.
- A wildcard grant coexists with a narrower per-agent restriction: the narrower restriction still wins (least privilege).
- An agent delegates to itself, or a delegation cycle exists between agents: startup is refused.
- An agent declares an inline remote peer whose identifier matches a catalogue agent: startup is refused, because the catalogue is the canonical declaration.
- A catalogue remote agent omits its agent-card location, its verification-key reference or its timeout: startup is refused.
- An inline peer omits its verification-key reference: startup succeeds, the omission is logged as a warning, and every delegation to that peer is refused.
- A remote agent also declares a local model, instructions or MCP servers: startup is refused as a contradictory declaration.
- A local agent declares agent-card or remote-authentication fields: startup is refused.
- An agent declares no front-end interaction tool: valid, and the agent simply has no interaction tool available; a declared tool the platform does not provide is rejected at startup.
- An approval-required MCP tool name never appears at runtime: ignored with a warning, never a failure.
- A pending human validation is not answered: it expires after the declared suspension lifetime and the action is refused.
- A user other than the initiator presses an approval button: the decision is refused, the suspension stays pending for its owner, and no tool is executed.
- The agent never requests a confirmation for an action that is not approval-required: the action proceeds; only operator-marked tools are mandatory, and the refusal to ask is not an error.
- A reference to an MCP server appears in an agent and in a role that grants a different server: only the intersection is usable for that run.
- Instructions exceed the maximum length or contain secret-shaped content: startup is refused with a field-level error.
- Instructions attempt to alter security behaviour (for example disabling verification or widening roles): they have no effect, because security behaviour is not driven by the document.
- A document contains anchors, aliases or comments: parsed safely, and the validated result is independent of those features.
- A remote agent's agent card or an MCP server is unreachable at startup: startup still succeeds, the affected unit is logged as unavailable, and a delegation to it fails cleanly until it becomes reachable — verification is still performed before any delegation.
- A remote agent's agent card fails signature verification at delegation time: the delegation is refused and the failure is reported without exposing key material.
- The default document path is absent: services start with documented built-in defaults and warn; an explicitly configured path that is absent refuses startup.
- The document is empty or comments-only: treated as "all defaults", subject to required-field rules.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST read one declarative configuration document from a well-known default location, with an operator-overridable path, through a single shared loader used by both the Telegram gateway and the agent server.
- **FR-002**: Both services MUST obtain the same validated configuration view; the exposed value MUST be read-only and MUST NOT be mutated by any consumer.
- **FR-003**: The whole document MUST be validated before any message is handled or any request served; an invalid, incomplete or contradictory document MUST prevent startup (fail-fast).
- **FR-004**: Validation MUST reject unknown keys at every level, so typos are never silently ignored.
- **FR-005**: Validation failures MUST report every offending location by its full path with a human-readable reason in a single aggregated report, and MUST never include secret values or would-be resolved values.
- **FR-006**: The document MUST accept environment-variable references; they MUST be resolved at load time, and an unset referenced variable MUST abort startup naming only the variable.
- **FR-007**: Resolved values MUST be inserted literally and MUST NOT be re-parsed as configuration structure.
- **FR-008**: The document MUST reject literal values that look like secrets (bearer credentials, provider keys, signed tokens) outside the slots explicitly reserved for environment references.
- **FR-009**: The gateway settings MUST declare the response update interval, the conversation-history depth, the time zone used as run context, the human-validation suspension lifetime, OCR activation (with provider, endpoint and languages when enabled), the default bot-token reference, and identity-signing settings (signing-secret reference, token lifetime, default roles).
- **FR-010**: The document MUST declare an agent catalogue where each agent defines an identifier, a type, a display name, a description, permitted roles, referenced integration identifiers, delegation targets, permitted front-end interaction tools, and an optional dedicated bot binding.
- **FR-011**: An agent type MUST be either local or remote; omitting the type MUST mean local, preserving existing documents.
- **FR-012**: A remote agent MUST declare its agent-card location, a timeout, a user-context propagation choice (disabled unless explicitly enabled), an authentication strategy and the name of the environment variable holding its verification key; it MUST NOT declare a model, instructions or integrations executed locally.
- **FR-013**: A local agent MUST declare a model and MAY declare instructions and integrations; it MUST NOT declare agent-card or remote-authentication fields.
- **FR-014**: Signature verification of remote agent cards MUST always be performed and MUST NOT be disabled by the document; the document may only name where the verification key is read from.
- **FR-015**: The document MUST declare the delegation graph such that an agent may target only declared agents or declared direct remote peers, MUST NOT target itself, and the graph MUST be acyclic. Declared agents are the canonical remote targets; a direct remote peer MUST NOT reuse the identifier of a declared agent. An inline peer declared without a verification-key reference MUST be accepted at startup but MUST refuse every delegation to it, and the absence MUST be logged as a warning.
- **FR-016**: The document MUST declare an integration catalogue where each integration defines an identifier, a transport kind, its connection parameters, environment or header values as references only, the tools requiring human approval, and whether the user identity is forwarded (disabled unless explicitly enabled).
- **FR-017**: The access-control section MUST declare roles, each granting a set of permitted agents and a set of permitted integrations; the wildcard MUST be accepted only as the sole entry of such a set.
- **FR-018**: The access-control section MUST map Telegram user identifiers to one or more roles with an informational display name, and MUST declare the roles granted to unmapped users; that default MAY be empty so unmapped users are refused.
- **FR-019**: When the access-control section is present, it MUST be authoritative for which agents and integrations a user may reach; per-agent permitted-role declarations, when also present, MUST further restrict and never widen access.
- **FR-020**: When the access-control section is absent, per-agent permitted-role declarations MUST govern access; an agent declaring no permitted roles MUST remain reachable by any authenticated user, preserving existing behaviour.
- **FR-021**: A user resolving to no role, or only to roles granting nothing, MUST be denied every agent and integration; duplicate or contradictory user identifiers MUST be rejected at startup. Denials MUST use one generic refusal that names no agent or integration, and MUST be identical whether the requested agent exists or not, so the catalogue cannot be probed.
- **FR-022**: During a run, the usable integrations MUST be the intersection of those declared by the selected agent and those granted to the user's roles; an agent MUST never reach an integration it does not declare.
- **FR-023**: The front-end interaction tools available to an agent MUST be limited to those declared for that agent from a closed platform catalogue of exactly two tools (`telegram_confirm_action`, `telegram_select_option`); an agent MUST NOT be able to trigger an undeclared interaction. These declarations are an operator-authorised UX capability, not a security control.
- **FR-024**: Undeclared front-end interaction tool names MUST be rejected at startup; approval-required integration tool names that never appear at runtime MUST be ignored with a warning instead of failing the run.
- **FR-025**: An integration tool declared as approval-required MUST suspend execution until the Telegram user who initiated the turn validates or rejects it; a decision attempted by any other user MUST be refused without changing the suspension, and an unanswered suspension MUST expire after the declared lifetime and be refused.
- **FR-026**: The document MUST declare a default agent; a default referencing an undeclared agent MUST be rejected, and agent identifiers MUST be unique across the catalogue.
- **FR-027**: The document MUST support one default bot plus optional per-agent overrides; an agent without an override MUST use the default bot; a token MUST be bound to at most one position; at least one resolvable bot MUST exist or gateway startup MUST fail.
- **FR-028**: A message on a dedicated bot MUST route to its agent subject to access control; a message on the default bot MUST route to the agent selected for the current conversation, and when no selection exists it MUST route to the platform default agent if the user's roles permit it, otherwise offer a selection limited to the agents those roles permit (or the generic refusal when none is permitted).
- **FR-029**: The document MUST describe only the static topology; per-session state (selected agent, recent history, pending human validations) MUST live outside the document in the ephemeral session store.
- **FR-030**: The schema MUST be versioned and extensible: adding optional settings MUST NOT change loading mechanics and MUST keep existing documents valid; a breaking change MUST carry a version increment and a documented migration.
- **FR-031**: Configuration changes MUST take effect after a service restart; hot reload is not required.
- **FR-032**: Imperative and security-relevant behaviour — tool implementations, message rendering, signing and verification logic, access-check implementation — MUST NOT be controlled by the document, which may only reference key locations and declare policy inputs.
- **FR-033**: Agent instructions MUST be plain text bounded by a maximum length, and MUST NOT contain secret values.
- **FR-034**: An unreachable declared dependency MUST NOT prevent startup: only the declaration shape is validated at startup, remote agent cards are fetched and verified before each delegation, MCP connections are attempted without blocking startup, and each unreachable unit is logged and reported as unavailable until it becomes reachable.
- **FR-035**: Forwarding the user identity MUST be disabled by default for both integrations and remote peers; each unit MUST opt in explicitly, and identity forwarding MUST NOT widen the access granted to the user's roles.
- **FR-036**: Approval requirements MUST be enforced by the operator's declaration alone: a tool declared approval-required MUST NOT execute without an approval by the initiating user, regardless of whether the agent requested a confirmation. An agent's failure to request a confirmation MUST NOT bypass or weaken an approval requirement.

### Key Entities

- **System Configuration**: The root declarative document: a schema version, gateway settings, the agent catalogue, the integration catalogue and the access-control policy.
- **Gateway Settings**: Update interval, history depth, time zone, human-validation lifetime, OCR activation, default bot-token reference, identity-signing settings.
- **Agent Definition**: Identifier, type (local or remote), display name, description, permitted roles, referenced integrations, delegation targets, permitted interaction tools, optional dedicated bot binding; local agents add model and instructions, remote agents add endpoint, timeout, propagation choice, authentication strategy and verification-key reference.
- **Delegation Graph**: For each agent, the declared agents and direct remote peers it may target; must be acyclic.
- **Integration Definition**: Identifier, transport kind, connection parameters, environment/header references, approval-required tools, identity-forwarding flag.
- **Access-Control Policy**: Roles (each granting agents and integrations), user-to-role mappings, and default roles for unmapped identities.
- **Human-Validation Policy**: Two layers — a security layer (per-integration approval-required tools, enforced unconditionally) and a UX layer (per-agent interaction tools the operator authorises the agent to request), plus the suspension lifetime.
- **Bot Binding**: The default bot-token reference and per-agent overrides.
- **Session State**: Per-user/per-conversation selection, history and pending validations kept outside the document (not configuration).
- **Configuration Source**: The resolved document path and the environment used for reference resolution.
- **Validation Report**: The ordered list of field-level issues (path and reason) produced when a document is rejected; never contains secret values.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An operator can add, remove or convert an agent between local and remote using only the document, with zero source-code changes, visible after restart in 100% of cases.
- **SC-002**: 100% of invalid documents tested are rejected at startup, with every offending field named in one aggregated report.
- **SC-003**: 100% of broken references tested (undeclared agent, integration, role or user target; duplicate identifier; delegation cycle) are detected and rejected at startup.
- **SC-004**: A scan of the document, the validation output and the logs finds zero secret values (0 matches) across all tested documents.
- **SC-005**: Both services derive an identical validated view from the same document (100% field agreement).
- **SC-006**: Granting or revoking an agent or an integration for a role changes what affected users can reach after restart, with zero source-code changes, for 100% of tested role/user combinations.
- **SC-007**: A user reaches only the agents and integrations granted to their roles (100% of tested combinations), including the denial cases (no role, empty default roles, narrower agent restriction).
- **SC-008**: One document produces the declared number of bots (default plus overrides) in 100% of cases; every duplicate binding is rejected; every agent without an override is reachable through the default bot.
- **SC-009**: Only the interaction tools declared for an agent are exposed in its runs (100%), and undeclared tool names are rejected at startup in 100% of cases.
- **SC-010**: 100% of pre-extension (version 1) documents load and run unchanged; 100% of documents omitting optional settings start with documented defaults.
- **SC-011**: An operator can identify and fix a rejected document from its single report alone in under 2 minutes, measured on five seeded faults.

- **SC-012**: 100% of tested startup runs succeed while a declared remote dependency is unreachable, with the unit reported unavailable; 100% of delegations to an unverified or unreachable remote agent are refused before execution.
- **SC-013**: 100% of documents declaring an inline peer without a verification key start successfully and, in 100% of cases, delegations to that peer are refused with a warning logged.
- **SC-014**: 100% of decisions attempted by a user other than the initiating user are refused with no state change, and 100% of suspensions left undecided expire and are refused.
- **SC-015**: 100% of tools declared approval-required are suspended until an approval by the initiating user, in 100% of cases, including runs where the agent never requests any confirmation.

## Assumptions

- The declarative format is a structured human-readable document (YAML) stored at `config/system.yaml` by default, overridable through an environment variable; a root `config.yaml` remains accepted. Format details are not behavioural requirements.
- This feature extends the existing version-1 document with optional sections (agent type, delegation, access control, human validation, bot default); existing documents without them keep working, so the schema version stays unchanged until a breaking change is introduced.
- The agent catalogue remains an ordered collection of identified agents, and the integration catalogue remains an ordered collection of identified servers; the access-control role map is keyed by role name. Existing shapes are preserved rather than replaced by keyed maps.
- The default agent selector remains a single platform-level setting; no separate gateway-level default is introduced.
- Agent type defaults to local; only local agents carry a model and instructions.
- Direct remote peers declared on an agent remain supported as a backward-compatible shorthand for remote targets that are not catalogue agents; catalogue entries of type remote are the canonical declaration, both kinds are delegation targets, and an inline peer reusing a catalogue identifier is rejected. Existing documents declare such peers without a verification key and continue to start; such a peer can only become usable once a key reference is added.
- Role names are free-form non-empty identifiers; the wildcard is only meaningful as the sole entry of a permission set.
- The static user-to-role map is in scope; replacing it later with an external resolver (database or API) is out of scope, and the surrounding role and permission structure MUST remain unchanged when that happens.
- Access control is enforced by the gateway for inbound messages and by the agent server for run requests; the integrations and remote agents remain the final authority over their own resources.
- Human-validation interaction tools come from a closed platform catalogue of exactly two tools; extending it requires a code change, never a configuration edit. Integration tool names are discovered at runtime, so their approval declarations are honoured lazily.
- Remote-agent signature verification is mandatory per the project constitution; the document cannot relax it. Identity forwarding to integrations and remote peers is opt-in and disabled by default, and the integrations and remote agents remain the final authority over their own resources.
- A unit that opts into identity forwarding still only receives the identity of a user already authorised for the calling agent; forwarding never grants additional access.
- Per-session state (selection, history, pending validations) is stored in the ephemeral session store (Redis), not in the document.
- Secrets continue to be supplied through the environment and read by each service; the document only references variable names.
- Configuration is loaded once at startup; hot reload is out of scope.
- Model providers available to local agents are limited to those wired in the build; declaring an unwired provider is rejected at startup.
