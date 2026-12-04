<!--
Sync Impact Report
- Version change: 1.1.0 -> 1.2.0
- Modified principles:
  - II. End-to-End Identity & Zero-Trust Access: scoped the ephemeral JWT requirement to F002+ (multi-
    user); the F001 single-conversation baseline is an explicit, replaceable-SPI exception.
- Modified sections:
  - Development & Quality Workflow: clarified that the Vitest "Quality & Tests" rule applies to code
    implementation tasks; declarative/config tasks are validated by pipeline gates instead.
- Added principles: none
- Removed sections: none
- Follow-up TODOs: None
-->
<!-- Prior amendments:
  1.0.0 -> 1.1.0: Added Principle VI (Auditable Run Traces); added "Quality & Tests" rule; updated
  "five" -> "six" core principles; Governance Check now covers RunTrace auditability. -->

# Telegram AG-UI Gateway & Mastra A2A Platform Constitution

## Core Principles

### I. Protocol-First Decoupling
The Telegram bridge (`telegram-gateway`) MUST act exclusively as a universal client of the **AG-UI**
protocol and MUST NOT contain any business logic or direct dependency on agent SDKs. All communication
between the user interface and the agentic engine MUST flow through the standardized AG-UI events
(`RunAgentInput` on input, `BaseEvent` SSE stream on output).

### II. End-to-End Identity & Zero-Trust Access
The Telegram user identity (`telegram_user_id`) MUST be resolved dynamically and propagated end to
end without shared global privileges.
- From F002 onward (multi-user identity resolution), the Telegram bridge MUST sign an **ephemeral JWT**
  (short TTL) carrying the user's internal identity and roles for each `POST /run` request. The F001
  baseline (single conversation per bot, static agent target via a replaceable `AgentTargetResolver`
  port) is an explicitly scoped exception that MUST be superseded by JWT propagation as soon as F002
  lands.
- The Mastra server MUST dynamically filter the agents, A2A sub-agents and tools accessible to the user
  according to this user context.
- **MCP** servers and remote **A2A** agents remain the final authority for access control (RBAC/ABAC)
  over business resources.

### III. Progressive Chat Observability
Every user interaction MUST be transparent and traceable without flooding the Telegram discussion
thread.
- A unique `trace_id` MUST be generated at the entry of the Telegram bridge and propagated in the HTTP
  headers to Mastra, the A2A calls and the MCP servers.
- Each conversational turn MUST drive a **single evolving message** in Telegram comprising: the explicit
  header of the active agent, a collapsible block (`<blockquote expandable>`) tracing in real time the
  MCP tool calls and A2A delegations (`subagentVisibility: "attributed"`), and the streamed response.

### IV. Human-in-the-Loop (HITL) Integrity
Any critical action or execution suspension (client `TOOL_CALL_*`, A2A `suspended` or `input-required`
state) MUST be rendered as native Telegram interactions (`InlineKeyboard`).
- Validation actions (`callback_query`) MUST be cryptographically or functionally restricted to the
  `telegram_user_id` that initiated the turn.
- The correlation between the suspension state (`toolCallId` / `taskId`), the `threadId` and the
  Telegram `message_id` MUST be persisted in Redis in order to survive service restarts.

### V. Mastra-Centric Orchestration & A2A Interoperability
**Mastra** (`@mastra/core`, `@ag-ui/mastra`) is the single execution and agentic orchestration hub of
the system.
- Integrating external or remote agents MUST rely on the **A2A** protocol (`A2AAgent`) with
  verification of signed *Agent Cards* before delegation.
- Access to data and external systems MUST go exclusively through standardized **MCP** servers.

### VI. Auditable Run Traces
Every AG-UI turn MUST produce a `RunTrace` purged of all secrets and make it inspectable in order to
guarantee the system's auditability.
- The `RunTrace` MUST be purged of secrets (JWT tokens, API keys, identifiers and sensitive personal
  data) **before** any persistence and **before** any export.
- The `RunTrace` MUST be retrievable via the `/inspect <trace_id>` command and MUST be exportable in
  **OTEL** (OpenTelemetry) format for ingestion into an observability platform.

## Architectural & Technical Constraints

- **Imposed technology stack:** Strict TypeScript (Node.js 22+ or Bun) structured as a monorepo
  (`pnpm workspaces`) separating `apps/telegram-gateway` and `apps/mastra-server`.
- **Resilience & API quotas:** Streaming rendering to Telegram MUST implement a *debouncing* mechanism
  (minimum interval of 300 to 500 ms) and the official `grammY` throttler in order to prevent any
  `429 Too Many Requests` error. User cancellation (`/stop`) MUST interrupt the SSE stream immediately
  via `AbortController`.
- **State management:** **Redis** MUST provide per-conversation concurrency locking (preventing parallel
  requests on the same thread), storage of active sessions and persistence of JSON Patch states
  (`STATE_DELTA`).
- **Built-in diagnostics:** The bot MUST expose a `/whoami` command displaying the resolved identity,
  the active roles, the connected agent and the last `trace_id`.

## Development & Quality Workflow

- **Spec-Driven Development:** No feature MUST be implemented without a validated specification
  (`spec.md`) and a technical plan (`plan.md`) verifying compliance with the six core principles.
- **Quality & Tests:** Every code implementation task generated by `/speckit.tasks` MUST include its
  **Vitest** unit and contract tests, and MUST pass `lint` + `typecheck` + `audit` (dependency check)
  before being considered complete. Declarative/configuration tasks (ESLint config, Dockerfiles,
  Compose, CI YAML, dependency-bot config) are exempt from authoring Vitest tests but MUST be validated
  by the corresponding pipeline gates (build / scan / audit job) before completion.
- **Contract & Typing:** AG-UI event schemas, access-resolution payloads and agent configurations MUST
  be validated by strict schemas (Zod / TypeScript) without resorting to the `any` type.
- **Reproducible deployment:** The entire stack (`telegram-gateway`, `mastra-server`, `redis`) MUST be
  containerized and orchestrated via Docker Compose with declarative injection of secrets and
  endpoints.

## Governance

- This constitution prevails over any ad hoc implementation decision, code pattern or third-party
  library choice.
- Any amendment to a core principle (notably adding an agentic framework outside Mastra or modifying
  the JWT propagation model) MUST be the subject of a documented update to this file with a semantic
  version increment (`MAJOR.MINOR.PATCH`).
- Any review of a technical plan (`plan.md`) or Pull Request MUST include an explicit compliance check
  (*Constitution Check*) on identity propagation, Telegram throttling, `trace_id` traceability and
  auditability (`RunTrace`).

**Version**: 1.2.0 | **Ratified**: 2026-12-04 | **Last Amended**: 2026-12-04
