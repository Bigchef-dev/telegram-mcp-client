# Implementation Plan: AG-UI ↔ Mastra Core Bridge

**Branch**: `001-agui-mastra-core` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-agui-mastra-core/spec.md`

## Summary

Establish the communication foundation between a Telegram bot (grammY) and a Mastra agent server
exposed over the **AG-UI** protocol, plus the observability (`RunTrace`, `/inspect`) and monorepo
industrialization baseline. The deliverable is a pnpm-workspaces monorepo with two backend services
(`apps/telegram-gateway`, `apps/mastra-server`) and a shared contracts package (`packages/shared`).
The gateway is a pure AG-UI client (no Mastra/business logic), renders each turn as a single evolving
Telegram HTML message (header + collapsible activity block + streamed body), supports `/stop`
(AbortController) and `/inspect` (masked RunTrace JSON), enforces per-thread concurrency via a Redis
lock with TTL, and ships Docker images, CI quality/image pipelines and grouped dependency updates.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Node.js 22+

**Primary Dependencies**: grammY + `@grammyjs/transformer-throttler`; `@ag-ui/client` (SSE consumer);
`@ag-ui/mastra` + `@mastra/core` (server side only); `ioredis`; `zod`; `fast-json-patch`; `pino`
(structured logs). Build/dev: `tsc` (typecheck + build; this is the build step used by the Dockerfiles),
`tsx` (dev), `vitest`, `eslint`.

**Storage**: Redis (per-thread lock with TTL, active sessions, message history, `STATE_DELTA` state,
`RunTrace` records with 20 h TTL)

**Testing**: Vitest (unit + contract) with a mock Mastra SSE server; `tsc --noEmit` typecheck

**Target Platform**: Linux containers (Docker Compose); Node.js 22+ runtime, non-root users

**Project Type**: Monorepo — two backend services + one shared library package

**Performance Goals**: first activity rendered < 2 s; edits debounced at ≥ 400 ms (target 400 ms);
0 Telegram 429 errors on reference scenario; `/stop` interruption < 1 s

**Constraints**: Telegram HTML, 4096-char per message; run max duration configurable (default 5 min);
lock TTL configurable (default ~5 min, kept above run timeout); PM-only single conversation per bot;
fail-closed if Redis is unavailable at run start

**Scale/Scope**: F001 single agent / single conversation per bot (low concurrency); multi-user `/agents`
routing and JWT identity are F002; inline buttons/HITL are F003

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status |
|-----------|------|--------|
| I. Protocol-First Decoupling | Gateway imports only `@ag-ui/client`; no `@mastra/*` and no business logic | PASS (enforced by ESLint no-restricted-imports) |
| II. End-to-End Identity & Zero-Trust | `trace_id` propagated; identity resolution via `AgentTargetResolver` SPI | PASS — constitution v1.2.0 scopes ephemeral JWT signing to F002+; F001 single-conversation baseline uses the replaceable SPI. See Complexity Tracking |
| III. Progressive Chat Observability | `trace_id` per turn; single evolving message; collapsible `<blockquote expandable>`; `ACTIVITY_*`/`TOOL_CALL_*`; debounced stream | PASS |
| IV. HITL Integrity | Inline keyboards / callback_query | DEFERRED — F003 (explicitly out of F001 scope) |
| V. Mastra-Centric & A2A | Mastra pivot via `@ag-ui/mastra`; gateway protocol-only | PASS (A2A delegation itself out of F001 but architecture compatible) |
| VI. Auditable Run Traces | RunTrace persisted, secret-masked before persistence/export; `/inspect`; OTEL export | PASS |
| Arch: stack | Strict TS, pnpm workspaces, apps/telegram-gateway + apps/mastra-server | PASS |
| Arch: resilience | debounce 300–500 ms, grammY throttler, `/stop` via AbortController | PASS |
| Arch: state | Redis locking, sessions, `STATE_DELTA` JSON Patch | PASS |
| Arch: diagnostics | `/whoami` command | PASS (added to F001 to satisfy constitution; see FR mapping) |
| Dev: quality | Vitest per task + lint/typecheck/audit gates | PASS |
| Dev: contract/typing | Zod schemas, no `any` | PASS |
| Dev: reproducible deploy | Docker Compose (gateway, mastra, redis) | PASS |

**Result**: Pass with two scoped deferrals (II → F002 per amended constitution v1.2.0; IV → F003),
justified in Complexity Tracking. No unjustified violations block Phase 0.

## Project Structure

### Documentation (this feature)

```text
specs/001-agui-mastra-core/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── agui-run.md
│   ├── ports.md
│   ├── telegram-commands.md
│   └── run-trace.schema.json
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks - NOT created here)
```

### Source Code (repository root)

```text
pnpm-workspace.yaml
package.json                     # workspace root (scripts: lint, typecheck, test, audit)
tsconfig.base.json               # strict shared compiler options
eslint.config.js                 # flat config; no-explicit-any + no-restricted-imports
vitest.workspace.ts

packages/shared/
├── src/
│   ├── ports/                   # AgentTargetResolver, CoreSessionStore, TraceStore
│   ├── contracts/               # Zod schemas: AG-UI events, RunTrace, agent config, commands
│   ├── trace/                   # secret masking, OTEL mapping
│   ├── logging/                 # pino logger (trace_id/thread_id, no secrets)
│   └── index.ts
└── tests/

apps/telegram-gateway/
├── src/
│   ├── bot/                     # grammY setup, throttler, command registration
│   ├── commands/                # start, stop, inspect, whoami
│   ├── ingress/                 # message:text handler, thread id derivation
│   ├── egress/                  # single evolving message renderer, debouncer, HTML chunker
│   ├── agui/                    # AG-UI client wrapper (SSE, trace header, abort)
│   ├── session/                 # Redis CoreSessionStore impl (lock, history, STATE_DELTA)
│   ├── trace/                   # Redis TraceStore impl + secret masking wiring
│   └── main.ts
├── tests/
│   ├── unit/                    # debouncer, HTML chunker/parser, masking
│   └── contract/                # mock Mastra SSE streaming contract
└── Dockerfile

apps/mastra-server/
├── src/                         # Mastra setup (@ag-ui/mastra), agent from env config
├── tests/
└── Dockerfile

docker-compose.yml               # gateway + mastra + redis (local)
.github/workflows/ci.yml         # lint/typecheck/test/audit/secret-scan
.github/workflows/images.yml     # build/push ghcr.io + Trivy
renovate.json                    # grouped updates (@mastra/*, @ag-ui/*, grammy)
```

**Structure Decision**: Monorepo (pnpm workspaces) with two app services and a shared contracts
package, per Constitution §Architectural Constraints. The existing NestJS monolith under `src/` is
retained untouched as legacy reference and is **not** part of the F001 runtime; the new workspace is
introduced alongside it and becomes the delivery target.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Principle II: no ephemeral JWT in F001 | Constitution v1.2.0 now scopes the ephemeral JWT requirement to F002+. F001 is a single-conversation/single-agent baseline; `AgentTargetResolver` is a replaceable SPI so F002 adds JWT without touching callers. | Signing JWTs now would require an identity/RBAC model not designed until F002, adding unresolved security surface with no consumer. |
| Principle IV: no inline keyboards/HITL | HITL and `callback_query` validation are F003 scope; F001 has no critical actions requiring approval. | Building HITL before the multi-user/JWT model (F002) risks insecure callback attribution; deferred. |
| Constitution-mandated `/whoami` added to F001 | Constitution §Architectural Constraints requires `/whoami`; spec did not enumerate it. | Omitting `/whoami` would violate the constitution for the first shipped slice. |
