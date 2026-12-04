# Implementation Plan: Legacy Behavior Preservation During Workspace Rework

**Branch**: `002-legacy-behavior-parity` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-legacy-behavior-parity/spec.md`

## Summary

Rework the root manifest into a clean pnpm-workspace root, refactor the retained NestJS
application in place, and preserve **all** legacy Telegram behaviors while extending them to full
bidirectional multimodality:

- **Inbound**: text, voice (existing voice gateway), images (local OCR gateway), polls, forwarded
  messages, unsupported-media notices, global errors, graceful shutdown.
- **Outbound**: the model asks the gateway, through an **AG-UI custom event**, to send **native**
  Telegram messages — polls/quizzes (full platform poll capabilities), contacts, locations, venues,
  dice/animated emoji, media albums, stickers, documents, and the other supported send operations.
- **Memory**: legacy LibSQL per-conversation memory is retained and refactored to coexist with the
  Redis session model.

The target shape stays the existing monorepo: `apps/telegram-gateway` (NestJS + grammY),
`apps/mastra-server` (Mastra + AG-UI), `packages/shared` (contracts, ports, trace/masking).

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Node.js 22+ (constitution), pnpm 10 workspace.

**Primary Dependencies**: NestJS 11 (application runtime retained), grammY 1.48 +
`@grammyjs/transformer-throttler`, `@mastra/core` / `@mastra/memory` / `@mastra/libsql` /
`@mastra/mcp` / `@ag-ui/mastra` (agent side), `ai` + `@ai-sdk/mistral` + `@mistralai/mistralai`
(text + voice transcription), `zod` (contracts), `ioredis` (sessions/locks/traces/history),
`pino` (shared logging), `fast-json-patch` (state deltas).

**Storage**: Redis (sessions, concurrency locks, JSON-patch state, run traces, history); LibSQL
(legacy per-conversation agent memory, retained); local filesystem/temp space for OCR/voice media
buffers and an optional bundled OCR model.

**Testing**: **Vitest** as the single authoritative runner for all workspace code (`packages/**`,
`apps/**`); the legacy Jest setup (`jest.config.js`, `*.spec.ts` under `src/`) is migrated/removed so
there is exactly one runner repository-wide.

**Target Platform**: Linux containers (Docker Compose: gateway, mastra-server, redis).

**Project Type**: pnpm monorepo — two Node services (gateway + agent server) and one shared library.

**Performance Goals**: streaming edits debounced 300–500 ms with no `429`; `/stop` interrupts the SSE
stream in < 1 s; local OCR/transcription completes within a few seconds per message; outbound sends
respect platform rate limits without silent drops.

**Constraints**: gateway is a pure AG-UI client (no agent SDK imports, no business logic beyond
protocol translation); outbound sends are restricted to the originating conversation; secrets are
masked before any persistence/export; one test runner and one lint configuration repository-wide.

**Scale/Scope**: single-conversation-per-bot baseline (constitution F001 exception, static
`AgentTargetResolver`), multi-user superseded later; outbound kinds ≈ 16 operations.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment | Evidence / Mitigation |
|-----------|------------|-----------------------|
| I. Protocol-First Decoupling | **PASS** | Outbound rich messages flow through an AG-UI `CUSTOM` event validated by a shared Zod schema; the gateway imports no agent SDK and only translates validated instructions into grammY calls. |
| II. End-to-End Identity & Zero-Trust | **PASS (F001 exception)** | Static agent target remains the documented F001 exception. Outbound is hard-restricted to the turn's originating conversation (FR-019); `telegram_user_id` is propagated to the agent server for the future JWT migration. |
| III. Progressive Chat Observability | **PASS** | `trace_id` is generated at ingress and propagated to the agent server; outbound sends are correlated to the same turn so the evolving message and native sends stay attributable. |
| IV. Human-in-the-Loop Integrity | **PASS** | Outbound sends are recorded and, where a send is destructive/expensive (e.g. paid media), gated behind the existing inline-keyboard confirmation model. |
| V. Mastra-Centric Orchestration & A2A | **PASS** | Mastra remains the only agent runtime; outbound Telegram sending is a gateway transport concern exposed as an AG-UI contract, not a new agent framework. |
| VI. Auditable Run Traces | **PASS** | Every outbound instruction + outcome is added to `RunTrace` after masking; `/inspect` and OTEL export cover it. |
| Tech constraints | **PASS** | pnpm workspace, grammY throttler, Redis sessions/locks/deltas, `/whoami`, Docker Compose, strict TypeScript + Zod, no `any`. NestJS retention (spec decision) is the application framework used to host the gateway. |

**Gate result: PASS** — no unjustified violations. The single notable deviation (gateway performing
inbound media preprocessing) is recorded in Complexity Tracking and is a transport adaptation.

## Project Structure

### Documentation (this feature)

```text
specs/002-legacy-behavior-parity/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── agui-outbound.md
│   ├── agui-telegram-send.schema.json
│   └── inbound-media.md
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (repository root)

```text
pnpm-workspace.yaml
package.json                      # private workspace root: scripts + shared dev tooling only
tsconfig.base.json
tsconfig.workspace.json
eslint.config.mjs                 # single flat ESLint config (.eslintrc.js removed)
vitest.config.mts                 # single test runner

packages/shared/
├── src/
│   ├── contracts/
│   │   ├── agui-events.ts        # inbound AG-UI event union
│   │   ├── telegram-outbound.ts  # NEW: OutboundMessageInstruction union (Zod)
│   │   ├── media-catalog.ts      # NEW: inbound/outbound Telegram type catalog
│   │   ├── run-trace.ts          # extended with outbound records
│   │   └── agent.ts
│   ├── ports/
│   │   ├── outbound-dispatcher.ts# NEW: OutboundDispatcher port
│   │   ├── ocr.ts                # NEW: OcrPort
│   │   ├── transcription.ts      # NEW: TranscriptionPort
│   │   ├── core-session-store.ts
│   │   ├── trace-store.ts
│   │   └── agent-target-resolver.ts
│   ├── trace/                    # masking + OTEL
│   ├── logging/
│   └── index.ts
└── tests/

apps/telegram-gateway/
├── src/
│   ├── main.ts                   # Nest application context bootstrap (NestJS retained)
│   ├── app.module.ts             # NEW: Nest module wiring
│   ├── config/env.ts
│   ├── ingress/
│   │   ├── message.handler.ts    # dispatch by content type
│   │   ├── media/                # NEW: image→OCR, voice→transcription adapters
│   │   └── run-orchestrator.ts
│   ├── outbound/                 # NEW
│   │   ├── outbound.dispatcher.ts# validates + routes OutboundMessageInstruction
│   │   ├── grammy-senders/       # one sender per kind (poll, contact, location, media, ...)
│   │   └── guardrails.ts         # rate-limit/anti-flood/no-cross-conversation
│   ├── agui/client.ts            # consumes CUSTOM outbound events
│   ├── bot/bot.ts                # grammY bot + throttler
│   ├── commands/                 # /start /help /ping /memory /memory_stats /clear /stop /inspect /whoami
│   ├── session/                  # Redis session store
│   └── trace/                    # Redis trace store + builder
└── tests/{unit,contract,integration}/

apps/mastra-server/
├── src/
│   ├── main.ts                   # AG-UI HTTP/SSE server
│   ├── agents/                   # Mastra PollAgent (+ MCP tools)
│   ├── tools/telegram-outbound.tool.ts  # NEW: emits OutboundMessageInstruction via AG-UI CUSTOM
│   ├── workflows/                # message + voice processing
│   └── memory/                   # LibSQL memory (retained)
└── tests/

# Legacy src/ is refactored into the apps above; any residual files are kept only as reference and
# are not part of the workspace build.
```

**Structure Decision**: Keep the constitution-mandated pnpm monorepo. The gateway is a **NestJS
application** (Nest DI/lifecycle retained) that hosts the grammY bot and all AG-UI transport
concerns. Shared contracts/ports live in `packages/shared` so both apps validate the same schemas.
Outbound Telegram sending is a gateway adapter behind the `OutboundDispatcher` port; the agent
server only produces the validated instruction via AG-UI.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Gateway performs inbound media preprocessing (OCR/STT) | AG-UI `RunAgentInput` carries text; images/voice must become text before crossing the boundary, and the OCR/STT services are local. | Sending raw binary through AG-UI is not part of the protocol; moving OCR/STT into the agent server would blur the protocol boundary and violate Principle I. |
| Two persistence systems (Redis sessions + LibSQL memory) | Spec keeps legacy per-conversation memory; Redis already owns sessions/locks/traces. | Dropping LibSQL memory contradicts FR-011; forcing memory into Redis loses the retained semantic-recall/working-memory behavior. |
| Retained NestJS runtime alongside a grammY-based gateway | Spec decision: NestJS is liked and retained; the refactor must not retire it. | Rewriting the runtime to a plain grammY process contradicts Q2 and would discard existing DI/handlers. |

## Phase 0: Outline & Research

All Technical Context unknowns are resolved in [research.md](./research.md). Summary of decisions:

- **Manifest strategy** — private workspace root; runtime deps in the owning workspace, shared dev
  tooling at root; pnpm catalog for duplicated versions.
- **Runtime** — NestJS 11 retained; Telegram layer unified on grammY (constitution) while legacy
  Telegraf modules are refactored/migrated.
- **Inbound media** — `OcrPort` (local engine) and `TranscriptionPort` (existing Mistral voxtral
  gateway) adapters produce text before AG-UI.
- **Outbound** — AG-UI `CUSTOM` event `telegram.outbound` carrying a Zod-validated discriminated
  union; gateway dispatches to grammY senders restricted to the originating conversation.
- **Polls** — grammY `sendPoll` mapped to the platform's current poll capabilities.
- **Testing** — Vitest single runner; Jest removed.
- **Tracing** — outbound instructions/outcomes appended to `RunTrace`, masked.

## Phase 1: Design & Contracts

Generated artifacts:

- [data-model.md](./data-model.md) — `OutboundMessageInstruction` union, `MediaFormatCatalog`,
  `InboundMediaContext`, `ConversationThread`/`RunTrace` extensions, memory records, validation and
  state transitions.
- [contracts/agui-outbound.md](./contracts/agui-outbound.md) — AG-UI custom event contract and
  dispatch semantics.
- [contracts/agui-telegram-send.schema.json](./contracts/agui-telegram-send.schema.json) — JSON
  Schema for the outbound union.
- [contracts/inbound-media.md](./contracts/inbound-media.md) — inbound content-type routing and OCR
  / transcription contract.
- [quickstart.md](./quickstart.md) — end-to-end validation scenarios (manifest, inbound, outbound).

## Post-Design Constitution Re-Check

| Principle | Post-design result |
|-----------|--------------------|
| I. Protocol-First | **PASS** — outbound is a shared Zod contract over AG-UI; gateway has no agent SDK import (enforced by the ESLint restricted-imports rule already present). |
| II. Identity | **PASS (F001 exception)** — outbound conversation binding is enforced in `guardrails.ts`. |
| III. Observability | **PASS** — `trace_id` correlation documented in the outbound contract. |
| IV. HITL | **PASS** — confirmation path documented for paid/destructive sends. |
| V. Mastra-centric | **PASS** — only a tool emits the instruction; no new orchestration engine. |
| VI. Auditable traces | **PASS** — `RunTrace.outbound[]` defined in data-model. |
| Tech constraints | **PASS** — single Vitest runner, single flat ESLint, pnpm workspace, strict Zod. |

**Post-design gate result: PASS.**
