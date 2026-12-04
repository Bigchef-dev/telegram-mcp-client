# Quickstart & Validation — 001-agui-mastra-core

Runnable scenarios that prove the feature end-to-end. Implementation bodies live in `tasks.md` and
the code; this guide only covers prerequisites, commands and expected outcomes.

## Prerequisites

- Node.js 22+, pnpm 10+
- Docker + Docker Compose (Redis, optional full stack)
- A Telegram bot token (for manual scenarios only)
- Local env (`apps/telegram-gateway/.env`): `TELEGRAM_BOT_TOKEN`, `AGUI_ENDPOINT`,
  `AGENT_ID`, `AGENT_NAME`, `REDIS_URL`, `HISTORY_DEPTH=20`, `RUN_MAX_DURATION_MS=300000`,
  `LOCK_TTL_MS=330000`, `DEBOUNCE_MS=400`

## Setup

```bash
pnpm install
docker compose -f docker-compose.agui.yml up -d agui-redis   # or full: docker compose -f docker-compose.agui.yml up -d
pnpm -r build
```

## Automated validation (CI-equivalent)

```bash
pnpm lint          # ESLint strict: no `any`, no forbidden cross-imports
pnpm typecheck     # tsc --noEmit across workspace
pnpm test          # Vitest workspace (unit + contract)
pnpm audit --audit-level=high
```

Expected: all exit 0. Contract tests use a mock Mastra SSE server (no network).

## Scenario 1 — Streaming conversation (P1, SC-001/SC-008)

1. Start the mock/live Mastra server and the gateway.
2. Send a text message in Telegram.
3. **Expect**: one evolving message with `🤖 <b>{agentName}</b>`, activity block fills live, body
   streams; no 429; response > 4096 chars is fully rendered (main + continuations).
4. **Timing (SC-001)**: measure from ingress timestamp to the first rendered `editMessageText`
   (recorded via structured log `trace_id`); assert < 2 s on the reference scenario.

## Scenario 2 — Interruption (P2, SC-002)

1. Start a long run (mock emits a slow stream).
2. Send `/stop`.
3. **Expect**: SSE aborted < 1 s; interruption status shown; lock released (a new message starts a run).
4. Send `/stop` with no active run → neutral notice.

## Scenario 3 — Inspect trace (P3, SC-003/SC-004)

1. Complete at least one exchange.
2. Send `/inspect` → receive `trace-<id>.json`; verify it matches [contracts/run-trace.schema.json](./contracts/run-trace.schema.json)
   and contains **0** secrets (tokens/keys masked as `[REDACTED]`).
3. Send `/inspect <known-id>` → same trace; `/inspect <bogus>` → "Trace not found or expired.".

## Scenario 4 — Resilience (FR-019/034/035, SC-009)

1. Stop Redis, send a message → fail-closed error, no run started.
2. Simulate a crashed run (kill mid-run) → after lock TTL a new message is accepted without restart.
3. Force a run longer than `RUN_MAX_DURATION_MS` → auto-cancel with `timeout` status; lock released.

## Scenario 5 — Quality & delivery baseline (P4, SC-005/SC-006)

1. Open a PR → `ci.yml` runs lint/typecheck/test/audit/secret-scan and blocks on failure.
2. Build images → multi-stage non-root; `images.yml` runs Trivy then pushes to ghcr.io.
3. Confirm `renovate.json` groups `@mastra/*`, `@ag-ui/*`, `grammy`.

## Diagnostic

- `/whoami` → resolved identity (chat/user id), roles, `agentId`, last `traceId`.
- Logs (`pino`) carry `trace_id`/`thread_id`; no secrets.

## Definition of Done

- All scenarios pass; CI green; traces schema-valid and secret-free; images non-root and scan-clean.
