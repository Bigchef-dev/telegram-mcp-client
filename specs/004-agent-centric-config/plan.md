# Implementation Plan: Agent-Centric Declarative Platform Configuration

**Branch**: `004-agent-centric-config` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-agent-centric-config/spec.md`

## Summary

Extend the single declarative document validated in feature 003 so it also drives the agent
topology and the access policy: agent types (local vs remote A2A), the delegation graph, the MCP
catalogue's approval and identity-forwarding settings, the role → permission map with Telegram
users, the default bot with per-agent overrides, and the human-validation lifetime.

The work has five coupled parts:

1. **Schema and validation** (`packages/shared/src/config`): optional version-1 sections, strict
   shapes, *referential* integrity and cycle detection, and pre-interpolation checks that keep
   secrets out of the document.
2. **Access resolution** (`packages/shared/src/access`): a pure policy engine turning a Telegram
   identity into roles, visible agents and permitted integrations, used by both services.
3. **Ephemeral identity** (gateway → agent server): short-lived signed user tokens carrying the
   resolved identity and roles, verified by the agent server before any run or HITL decision.
4. **Human-in-the-loop runtime**: native Telegram confirmations for declared front-end tools, for
   MCP tools marked approval-required, and for A2A `input-required` states; suspensions correlated
   in Redis with a configurable expiry, restricted to the initiating user.
5. **Remote A2A delegation**: verified agent cards, delegation tools on local agents, task
   continuation after human input — all controlled from the document.

Both services keep loading the same read-only, deeply frozen view; an unreachable integration or
remote agent degrades that unit only and never blocks startup.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict, `no any`), Node.js 22+, pnpm 10 workspace.

**Primary Dependencies**:
- `zod` 3.25 (schema + cross-field refinements), `yaml` 2.9 (parse with duplicate-key detection).
- `jose` 6.2 for JWT signing/verification (HS256) and detached JWS verification of agent cards.
- `@a2a-js/sdk` 0.2.5, consumed through `@mastra/core/a2a` (`A2AClient`, `AgentCard`, `TaskState`);
  added as a direct dependency only if TypeScript resolution through the re-export proves insufficient.
- `@mastra/core` 0.17.1 (`Agent.streamVNext`, `createTool`), `@mastra/mcp` 0.13.5, `@mastra/memory`.
- grammY 1.48 (bots, `InlineKeyboard`, `callback_query`), `ioredis` 6, `pino` (redacting logger).

**Storage**: Redis for dynamic per-session state only (selection, history, state deltas, pending
suspensions). The document remains the sole source of topology. Filesystem for the document.

**Testing**: Vitest. Unit tests for schema, relations, access resolution, JWT, HITL registry, A2A
card verification, MCP approval wrapper; contract tests for the AG-UI HITL events and the example
document; integration tests with a fake A2A server and a mocked MCP client.

**Target Platform**: Linux containers (Docker Compose) and local dev via `tsx`.

**Project Type**: pnpm monorepo — shared library + two Node services (AG-UI gateway, Mastra server).

**Performance Goals**: Configuration load and validation < 50 ms for a document with tens of agents
and hundreds of users. A suspension event reaches the gateway < 100 ms after the tool call is
decided; streaming latency unchanged (first token forwarded as produced). No per-turn overhead for
users without access-control data beyond one token verification.

**Constraints**: Fail-fast on invalid documents; no secret values in the document, logs or traces;
external unavailability must not block startup; HITL decisions accepted only from the initiating
user; configuration is loaded once per process (no hot reload); strict TypeScript, no `any`.

**Scale/Scope**: One document; ~10² agents and integrations; ~10³ users; a handful of bots.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment | Evidence / Mitigation |
|-----------|------------|-----------------------|
| I. Protocol-First Decoupling | **PASS** | The gateway still speaks only AG-UI: HITL travels as a `CUSTOM` AG-UI event and a `POST /hitl` callback. No agent SDK enters the gateway. |
| II. End-to-End Identity & Zero-Trust | **PASS** | F002 lands here: the gateway signs an ephemeral JWT (identity + roles, short TTL); the agent server verifies it, filters agents and integrations by role, and MCP/A2A remain the final authority. The F001 static-target exception is superseded. |
| III. Progressive Chat Observability | **PASS** | One evolving message per turn is preserved; HITL prompts are additional native messages. `trace_id` is forwarded to A2A calls and to per-run MCP clients. |
| IV. Human-in-the-Loop Integrity | **PASS** | Callbacks are restricted to the initiating Telegram user, and `hitl:{toolCallId}` (thread, message, owner, expiry) is persisted in Redis, surviving restarts; expiry comes from `gateway.hitlTtlSeconds`. |
| V. Mastra-Centric Orchestration & A2A | **PASS** | Mastra stays the only execution hub; A2A delegation uses signed-agent-card verification before any call; data access stays through MCP. |
| VI. Auditable Run Traces | **PASS** | RunTraces gain masked HITL and A2A delegation records; secrets (tokens, keys) are redacted before persistence. |
| Tech constraints | **PASS** | Strict TS + Zod, pnpm workspace, Vitest, Docker Compose; one new runtime dependency (`jose`) and one newly direct dependency (`@a2a-js/sdk`, already transitive). |

**Gate result: PASS** — no unjustified violations.

**FR-032 review (implementation)**: checked `packages/shared/src/config/schema.ts` and `README.md`:
the document only names keys (`verifyKeyEnv`, `${VAR}` slots), selects tools and grants roles. Tool
implementations, signature verification, JWT signing, rendering and access checks remain imperative
code; no declarative field can disable verification or widen a role. **PASS**.

**Post-design re-check (after Phase 1)**: PASS. The design keeps the gateway protocol-only (AG-UI +
HTTP callbacks), keeps Mastra as the only execution hub, persists HITL correlation in Redis with an
initiating-user check, forwards `trace_id` to A2A and MCP, and adds no secret to the document.

## Project Structure

### Documentation (this feature)

```text
specs/004-agent-centric-config/
├── plan.md
├── research.md            # Phase 0 — decisions and alternatives
├── data-model.md          # Phase 1 — configuration and runtime entities
├── quickstart.md          # Phase 1 — runnable validation scenarios
├── contracts/
│   ├── config-extensions.md      # New document fields and validation rules
│   ├── access-resolution.md      # Identity → roles → agents/integrations contract
│   ├── hitl-protocol.md          # AG-UI HITL event + POST /hitl + Redis keys
│   ├── a2a-delegation.md         # Delegation tools and card-verification procedure
│   └── system-config.example.yaml
└── tasks.md               # Phase 2 (/speckit-tasks — NOT created here)
```

### Source Code (repository root)

```text
packages/shared/src/
├── config/
│   ├── schema.ts              # EXTEND: agent type/discriminated union, accessControl, auth, bot default,
│   │                          #         hitlTools, requireApprovalTools, forwardUserJwt, hitlTtlSeconds
│   ├── relations.ts           # NEW: referential integrity, cycle detection, wildcard and uniqueness rules
│   ├── interpolate-env.ts     # NEW: resolve named env vars (A2A verification keys) at load time
│   ├── secret-references.ts   # NEW: pre-interpolation `${VAR}` requirements (bot tokens, JWT secret)
│   ├── mcp-secrets.ts         # EXTEND: exemptions for the new reference slots
│   ├── loader.ts              # EXTEND: run new checks, aggregate issues, degrade warnings
│   └── defaults.ts            # EXTEND: defaults for new optional sections
├── access/
│   ├── resolve.ts             # NEW: identity → roles, visible agents, permitted integrations
│   └── policy.ts              # NEW: canUseAgent, effectiveServers, exposedHitlTools
├── auth/
│   ├── token.ts               # NEW: sign/verify ephemeral JWT (jose), claim schema
│   └── claims.ts              # NEW: AccessClaims zod schema
├── a2a/
│   ├── card.ts                # NEW: fetch raw card, verify detached JWS (jose), TTL cache
│   └── delegate.ts            # NEW: A2AClient wrapper, task continuation, timeout
├── hitl/
│   ├── catalog.ts             # NEW: fixed HITL front-end tool catalogue
│   └── protocol.ts            # NEW: suspension event + decision payload schemas
└── contracts/
    ├── agui-events.ts         # EXTEND: TELEGRAM_HITL_EVENT + type guard
    └── run-trace.ts           # EXTEND: hitl and a2a delegation records

apps/mastra-server/src/
├── main.ts                    # EXTEND: JWT verification, per-run tool exposure, streaming /run, /hitl
├── auth/verify.ts             # NEW: verify bearer token, build request access context
├── agents/factory.ts          # EXTEND: local agent tools (delegation + HITL + approval wrapper); remote agents bypass the model
├── mcp/client.ts              # EXTEND: per-server degradation, per-run clients for forwarding, tool allow-list
├── hitl/registry.ts           # NEW: pending suspensions (timeout → deny)
├── a2a/runtime.ts             # NEW: verified clients per remote agent, delegation execution
└── tools/hitl.tool.ts         # NEW: telegram_confirm_action / telegram_select_option

apps/telegram-gateway/src/
├── config/env.ts              # EXTEND: access policy, auth settings, bot default, HITL TTL
├── app.module.ts              # EXTEND: default bot + per-agent bots, HITL callback router
├── auth/resolver.ts           # NEW: Telegram id → roles (config), JWT signing, target resolution
├── commands/agents.ts         # NEW: /agents (list + select permitted agents)
├── commands/whoami.ts         # EXTEND: resolved roles, active agent, last trace
├── hitl/callbacks.ts          # NEW: inline keyboard handling, Redis correlation, POST /hitl
├── hitl/store.ts              # NEW: Redis `hitl:{toolCallId}` correlation with TTL
├── ingress/run-orchestrator.ts# EXTEND: handle CUSTOM telegram.hitl, send JWT, tools list
├── agui/client.ts             # EXTEND: auth headers (unchanged protocol)
└── egress/sender.ts           # EXTEND: inline keyboard send/edit helpers

config/
├── system.yaml                # EXTEND: example of the new sections
└── system.docker.yaml         # EXTEND: same, with compose service URLs

docker-compose.yml             # EXTEND: INTERNAL_JWT_SECRET + A2A public key env for both services
README.md                      # EXTEND: new sections, roles, HITL, A2A, multi-bot
```

**Structure Decision**: The existing monorepo layout is kept. Pure policy and protocol logic lives
in `packages/shared` so both services share one implementation and one test suite; runtime state and
transport stay in the two apps. No new package is introduced.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|----------|------------|-------------------------------------|
| Per-run MCP client for servers with identity forwarding | `@mastra/mcp` fixes headers when a client is created; the user token is only known per request | A single startup client with static headers cannot forward per-user identity; a global service token would violate zero-trust |
| Mid-run suspension registry in the agent server | A tool call must block while a human decides, and the decision arrives on a second HTTP request | Buffering the run and re-executing it would duplicate side effects and lose tool-call identity |
