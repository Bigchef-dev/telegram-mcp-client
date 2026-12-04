# Research & Decisions — 001-agui-mastra-core

All Technical Context unknowns from `plan.md` are resolved below. No `NEEDS CLARIFICATION` remains.

## R1. Monorepo tooling & strict typing

- **Decision**: pnpm workspaces (`pnpm-workspace.yaml`) with three packages: `apps/telegram-gateway`,
  `apps/mastra-server`, `packages/shared`; a shared `tsconfig.base.json` enabling `strict: true`,
  `noImplicitAny: true`, `strictNullChecks: true`, `noUncheckedIndexedAccess: true`.
- **Rationale**: Matches Constitution §Architectural Constraints (mandated stack) and enables strict
  contracting without leaking `any`. pnpm is already used by the project.
- **Alternatives considered**: npm/yarn workspaces (no perf/space advantage here); Nx/Turborepo
  (orchestration not needed at this scale, adds dependencies); single package (violates decoupling).

## R2. AG-UI client & SSE consumption (gateway)

- **Decision**: Use `@ag-ui/client` `HttpAgent` to POST `RunAgentInput` and consume the SSE stream of
  `BaseEvent`s. Add a thin adapter (`apps/telegram-gateway/src/agui`) exposing an async iterator over
  parsed events, accepting an `AbortSignal`, and injecting the `X-Trace-Id` header.
- **Rationale**: Constitution Principle I mandates the gateway be a pure AG-UI client. Isolating the
  SDK behind an adapter keeps the gateway decoupled and testable with a mock SSE server.
- **Alternatives considered**: Raw `fetch`+SSE parser (reimplements protocol, error-prone); server
  SDK import (violates decoupling / agent SDK dependency).

## R3. Redis client & concurrency lock

- **Decision**: `ioredis`. Lock via `SET key value NX PX <ttl>`; release via a Lua script
  (compare-and-delete) to avoid releasing another run's lock. TTL default 300000 ms (5 min),
  configurable, kept slightly above run max duration.
- **Rationale**: Atomic acquisition/expiry and safe release; TTL provides self-healing after crashes
  (FR-034, SC-009). `ioredis` supports Lua and clustering if needed later.
- **Alternatives considered**: `node-redis` (viable; `ioredis` chosen for simpler Lua + mature
  reconnect); Redlock multi-node (single Redis in F001, unnecessary complexity).

## R4. Run timeout

- **Decision**: Wrap each run in an `AbortController`; a timer aborts at `RUN_MAX_DURATION_MS`
  (default 300000 ms). On timeout: abort SSE, record status `timeout`, release lock, render
  interruption/timeout status. `/stop` uses the same AbortController path.
- **Rationale**: Bounded runs guarantee lock release and cost control (FR-035). Single abort path
  unifies `/stop` and timeout handling.
- **Alternatives considered**: No timeout (risk of permanent lock, rejected); fixed non-configurable
  (less operable).

## R5. Per-thread `threadId` (identity of conversation)

- **Decision**: `threadId = String(chatId) + ':' + String(userId)` computed from `ctx.chat.id` and
  `ctx.from.id`. PM-only deployment means one conversation per bot, but the composite keeps the model
  correct and future-proof.
- **Rationale**: Clarification Q3. Drives lock key, history key and "last trace" resolution.
- **Alternatives considered**: chat id only (also valid in PM but loses explicit user dimension);
  fixed constant (inflexible).

## R6. Single evolving message rendering & HTML chunking

- **Decision**: First render uses `sendMessage` (HTML mode); subsequent updates use `editMessageText`
  through a debouncer. Message layout: header `🤖 <b>{agentName}</b>`, then `<blockquote expandable>`
  activity block, then the streamed body. When the assembled body exceeds 4096 chars, edit the main
  message with the first chunk and send continuation messages (`sendMessage`) for the remainder,
  splitting on safe boundaries that never cut an HTML entity/tag (chunk on grapheme boundaries after
  HTML-aware tokenization, reserve headroom for headers/markup).
- **Rationale**: Satisfies FR-007..FR-010, SC-008, Principle III. Telegram HTML mode rejects
  unbalanced tags, so splitting must be markup-aware.
- **Alternatives considered**: MarkdownV2 (fragile escaping); plain text (loses header formatting);
  single message truncation (loses content, rejected by SC-008).

## R7. Debouncer

- **Decision**: Coalescing trailing debouncer, 400 ms interval, plus a max-wait/flush so updates are
  bounded; force a final flush at stream end and before abort. Implemented as a standalone,
  unit-testable module (`egress/debouncer`).
- **Rationale**: FR-009/FR-011, SC-001; keeps edits under Telegram limits and avoids 429.
- **Alternatives considered**: Leading-edge throttle (misses final state); no debounce (429 storms).

## R8. grammY throttler

- **Decision**: `@grammyjs/transformer-throttler` with group/out default limits; combined with the
  debouncer and retry on `429` honoring `retry_after`.
- **Rationale**: FR-011; official throttler per constitution.
- **Alternatives considered**: Custom queue (reinvents throttling, rejected).

## R9. Secret masking for RunTrace

- **Decision**: Central masking utility in `packages/shared/trace`: (a) redact by key name
  (`authorization`, `apiKey`, `token`, `secret`, `password`, `cookie`, `set-cookie`), (b) redact by
  value pattern (`Bearer …`, `sk-…`, JWT `eyJ…`, common API key shapes), applied to a deep copy of
  events/tool payloads **before** persistence and export; masked values replaced with `"[REDACTED]"`.
- **Rationale**: FR-021, SC-004, Principle VI. Applied at a single chokepoint so no path bypasses it.
- **Alternatives considered**: Masking only at export (leaves secrets at rest, rejected); allowlist
  (brittle for varied tool payloads).

## R10. `STATE_DELTA` application

- **Decision**: Apply AG-UI `STATE_DELTA` (JSON Patch, RFC 6902) with `fast-json-patch` against the
  Redis-stored state for the `threadId`; store the resulting snapshot in the `RunTrace`.
- **Rationale**: FR-037, constitution state management. Deterministic replay for tests.
- **Alternatives considered**: Ignore deltas (loses agent state, rejected); store raw deltas only
  (harder to inspect).

## R11. `RunTrace` persistence & OTEL export

- **Decision**: Persist `RunTrace` JSON in Redis under `trace:{traceId}` with 20 h TTL and an index
  `thread:{threadId}:traces` (recent) for "last trace" resolution. `/inspect` sends the JSON as a
  `document`/buffer via grammY. Provide OTEL export by mapping the trace to an OTEL span tree
  (`traceId`, spans for tool calls) serialized to OTLP-JSON; exposed as a library function (constitution
  Principle VI requires OTEL exportability).
- **Rationale**: FR-020, FR-022, FR-024, FR-036; Principle VI.
- **Alternatives considered**: DB (overkill for 20 h retention); file-only (not shareable across
  restarts).

## R12. Access model for `/inspect`

- **Decision**: Any authenticated user of the conversation may fetch any trace by `trace_id` (no
  cross-user isolation), per Clarification Q1 (one bot = one conversation).
- **Rationale**: Single-tenant F001 deployment model.
- **Alternatives considered**: Per-user isolation (belongs to F002 multi-user model).

## R13. `/whoami` (constitution-driven)

- **Decision**: Add `/whoami` returning resolved identity (chat/user id), active roles (static for
  F001), connected agent id, and the last `trace_id`.
- **Rationale**: Constitution §Architectural Constraints mandates it; satisfies diagnostics.
- **Alternatives considered**: Defer (violates constitution for the first slice, rejected).

## R14. Concise-response mechanism

- **Decision**: Inject a system instruction ("Keep answers concise; prefer < ~1500 characters unless
  explicitly asked for more") and set a modest `maxTokens` on the Mastra agent config; document the
  setting so it is tunable.
- **Rationale**: FR-012; reduces 4096 overflow frequency without hard truncation.
- **Alternatives considered**: Hard token cap only (may cut answers); no mechanism (frequent chunking).

## R15. Testing strategy

- **Decision**: Vitest workspace. Unit: debouncer, HTML chunker/parser, masking, threadId derivation,
  lock Lua semantics (via `ioredis-mock`), STATE_DELTA application. Contract: mock Mastra SSE server
  (Node `http` emitting `text/event-stream`) exercising the AG-UI adapter end-to-end, including abort
  and malformed-event handling.
- **Rationale**: FR-028, SC-005. Fast, hermetic, no network.
- **Alternatives considered**: Jest (project currently uses it, but spec mandates Vitest); live Mastra
  integration (flaky/slow, reserved for optional e2e).

## R16. CI/CD & dependency management

- **Decision**: GitHub Actions `ci.yml` (lint, typecheck, test, `pnpm audit --audit-level=high`,
  secret scan via gitleaks), `images.yml` (build matrix → Trivy scan → push ghcr.io on tags/main),
  multi-stage non-root Dockerfiles (node:22-alpine → distroless/non-root), `renovate.json` grouping
  `@mastra/*`, `@ag-ui/*`, `grammy`.
- **Rationale**: FR-029..FR-032, SC-006.
- **Alternatives considered**: Single mega-workflow (slower, less cache reuse); Dependabot only
  (Renovate grouping is richer; spec allows either, both documented).

## R17. Logging & observability signals

- **Decision**: `pino` structured logs with `trace_id`/`thread_id` fields; no secrets in logs (reuse
  masking); optional OTEL exporter hook (constitution supports OTEL; wiring deferred but API present).
- **Rationale**: Principle III/VI, diagnosability.
- **Alternatives considered**: Nest Logger (legacy, being replaced); console (insufficient).
