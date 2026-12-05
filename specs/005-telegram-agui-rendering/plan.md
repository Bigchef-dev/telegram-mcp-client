# Implementation Plan: Telegram AG-UI Rendering & Native Interaction Experience

**Branch**: `005-telegram-agui-rendering` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-telegram-agui-rendering/spec.md`

## Summary

Turn the existing single-message renderer into a **two-pass Telegram renderer** and move every
native Telegram send onto a **closed, gateway-owned client-tool catalogue** driven by AG-UI
`RunAgentInput.tools`.

The work has five coupled parts:

1. **Two-pass rendering** (`apps/telegram-gateway/src/egress`): stream escaped text with an agent
   header, a capped expandable activity block and a cursor; on `RUN_FINISHED`, re-render the answer
   from Markdown through an AST to a Telegram-safe HTML subset, then split long answers into ordered
   continuation messages. The `/verbose` preference only changes activity detail; it never changes
   whether the block exists or its collapsed state.
2. **Closed client-tool catalogue** (`packages/shared/src/contracts/client-tools.ts`): one shared
   catalogue of `telegram_send` (generic outbound instruction), `telegram_send_poll` (full current
   Bot API poll parity), `telegram_attach_url_button`, and the existing HITL tools. The gateway
   publishes validated JSON-Schema tool definitions in `RunAgentInput.tools`; the agent server
   exposes them to Mastra as client tools (native sends) or server-side suspending tools (HITL).
3. **Client-tool execution and continuation** (`apps/telegram-gateway/src/ingress`): when a native
   client tool completes, the gateway validates its arguments, sends the native Telegram interaction
   exactly once, records the outcome, and starts a follow-up run on the same conversation with the
   assistant tool call plus the tool result. The legacy `telegram.outbound` CUSTOM event path is
   removed.
4. **Reliable edit lifecycle** (`apps/telegram-gateway/src/egress/stream-flusher.ts`): coalesce edits
   at 300–500 ms, serialize the edit queue, ignore "message is not modified", honour `retry_after`
   on 429 without losing deltas, and recover if the evolving message was deleted.
5. **UX feedback**: receipt/terminal reactions, `sendChatAction`, structured HITL cards, URL buttons,
   and a per-user `/verbose` command with a confirmation warning in shared chats.

All native Telegram capabilities and limits are taken from the official Bot API documentation (see
[telegram-api-capabilities.md](./contracts/telegram-api-capabilities.md) and
[telegram-poll.md](./contracts/telegram-poll.md)); the installed grammY `@grammyjs/types` 5.2 already
models the current poll media/link/advanced fields.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict, no `any`), Node.js 22+, pnpm 10 workspace.

**Primary Dependencies**:
- grammY 1.48 + `@grammyjs/types` 5.2 (Bot API types already cover `InputPollOption.media`,
  `InputMediaLink`, `correct_option_ids`, `members_only`, `country_codes`, `explanation_media`,
  `description`, `media`).
- `@grammyjs/transformer-throttler` for platform throttling.
- `@mastra/core` 0.17.1: `clientTools` execution option; `createTool` supports client-executed tools
  with no `execute` (the follow-up request must carry the assistant tool call and the tool result).
- `zod` 3.25 (shared schemas), `zod-to-json-schema` 3.25 (generate AG-UI tool `parameters` JSON Schema
  from the same Zod definitions).
- `marked` 18.x (Markdown lexer/tokenizer) with a custom Telegram HTML renderer; no raw HTML passes
  through.
- `ioredis` 6, `fast-json-patch`, `pino` (redacting logger).
- Vitest 5.1 for unit, contract and integration tests.

**Storage**: Redis for per-thread lock, history, state, RunTrace, HITL correlation, client-tool
deduplication and `/verbose` preferences. LibSQL (Mastra memory) remains the agent's conversation
memory. No new database.

**Testing**: Vitest. Unit tests for the AST renderer, escaping, activity cap, stream tail, edit queue,
tool schemas, URL validation and `/verbose` policy. Contract tests for AG-UI tool events, follow-up
messages, HITL cards, reactions/chat actions and Bot API poll payloads. Integration tests with a mock
SSE server and a captured grammY API.

**Target Platform**: Linux containers (Docker Compose) and local dev via `tsx`.

**Project Type**: pnpm monorepo — shared contracts library + Telegram gateway + Mastra server.

**Performance Goals**: first visible header < 2 s; stream edits every 300–500 ms (default 400 ms);
zero Telegram `429` in the reference scenario; receipt reaction < 2 s; follow-up run started < 1 s
after a client tool finishes; final render/chunking completes without losing content.

**Constraints**: Telegram 4096-character message limit, 64-byte `callback_data`, 5-second chat-action
lifetime, 1–12 poll options, poll/quiz limits and media/link rules from Bot API 10.5, no arbitrary
tool execution, closed catalogue only, conversation-bound sends, strict TypeScript/Zod, secrets
masked before trace persistence.

**Scale/Scope**: 16 outbound kinds behind one generic tool plus two specialised tools; 4 HITL/client
tool families; 1 evolving message per turn plus ordered continuation messages; activity cap 1 200
characters, answer reserve 2 000 characters.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment | Evidence / Mitigation |
|-----------|------------|-----------------------|
| I. Protocol-First Decoupling | **PASS** | The gateway remains a pure AG-UI client. It executes only a closed, schema-validated catalogue of Telegram presentation tools; it never imports Mastra or runs arbitrary agent tools. This is narrower than the arbitrary `TOOL_CALL_*` execution rejected in F002 and is recorded in Complexity Tracking. |
| II. End-to-End Identity & Zero-Trust | **PASS** | Follow-up runs reuse the same ephemeral JWT and `threadId`; native sends are bound to the originating chat/user. Client-tool results cannot target another conversation. |
| III. Progressive Chat Observability | **PASS** | One evolving message per logical turn, capped collapsible activity block, live cursor, final AST render, ordered continuations; follow-up runs append to the same logical turn trace. |
| IV. Human-in-the-Loop Integrity | **PASS** | HITL stays on the existing suspension protocol and Redis correlation; callbacks are shortened to fit 64 bytes, mapped to the suspension, restricted to the initiating user/chat/message and expiry-checked. |
| V. Mastra-Centric Orchestration & A2A | **PASS** | Native sends use Mastra `clientTools` (no new agent framework). HITL remains a server-side suspending tool. MCP/A2A execution is unchanged. |
| VI. Auditable Run Traces | **PASS** | New tool-call, client-tool result, render, reaction and chat-action records are appended to `RunTrace` after masking. No raw arguments/secrets are persisted. |
| Tech constraints | **PASS** | Strict TS, pnpm, Vitest, grammY throttler, Redis, Docker Compose. Two small runtime additions (`marked`, `zod-to-json-schema`) are justified in Complexity Tracking. |

**Gate result: PASS** — no unjustified violations. The only notable reversal (gateway executing
client tools) is a deliberate, constrained change from the F002 alternative and is recorded below.

**Post-design re-check (after Phase 1)**: PASS. The design keeps native execution inside the
gateway's closed catalogue, keeps agent reasoning in Mastra, preserves JWT/conversation binding,
keeps HITL correlation in Redis, and records every native interaction in the masked trace.

## Project Structure

### Documentation (this feature)

```text
specs/005-telegram-agui-rendering/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── client-tools.md                     # AG-UI tool definitions, pause/follow-up flow
│   ├── agui-run-input.schema.json          # Follow-up RunAgentInput with tool messages
│   ├── telegram-rendering.md               # two-pass layout, caps, escaping, verbose
│   ├── telegram-api-capabilities.md        # Bot API methods/limits used, with source links
│   ├── telegram-poll.md                    # Full poll/quiz payload parity and validation
│   └── hitl-card.md                        # Structured suspension card + short callbacks
└── tasks.md                                # Phase 2 (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
packages/shared/src/
├── contracts/
│   ├── client-tools.ts        # NEW: closed catalogue, modes, Zod schemas, JSON Schema generation
│   ├── agui-events.ts         # EXTEND: TOOL_CALL_ARGS, client-tool CUSTOM event, run pause signal
│   ├── telegram-outbound.ts   # EXTEND: full poll payload + media/link/advanced flags, result types
│   ├── run-trace.ts           # EXTEND: client tool results, render/reaction records
│   └── agent.ts               # EXTEND: AG-UI tool definitions + per-agent exposed tools
├── hitl/
│   ├── protocol.ts            # EXTEND: optional summary/context, expiry, decision errors
│   └── catalog.ts             # EXTEND: HITL entries in the closed catalogue
├── ports/
│   ├── telegram-interactions.ts # NEW: Sender/Telegram API port used by renderer, HITL, tools
│   └── user-preference-store.ts # NEW: per-user /verbose preference
└── trace/mask.ts              # EXTEND: mask tool args, URLs, HITL context, poll metadata

apps/telegram-gateway/src/
├── egress/
│   ├── renderer.ts            # REWRITE: TelegramStreamRenderer (streaming/final modes)
│   ├── stream-flusher.ts      # NEW: serialized edit queue, 429/not-modified/deleted recovery
│   ├── activity-block.ts      # NEW: status icons, attribution, 1 200-char cap, verbose detail
│   ├── markdown-ast.ts        # NEW: marked lexer -> Telegram-safe HTML renderer
│   ├── html.ts                # EXTEND: chunker for final HTML and continuation boundaries
│   └── sender.ts              # EXTEND: reactions, chat actions, reply markup, link previews
├── ingress/
│   ├── message.handler.ts     # EXTEND: source message id, chat type, reactions, follow-up runs
│   └── run-orchestrator.ts    # EXTEND: TOOL_CALL_ARGS/END, client-tool pause, follow-up input
├── tools/
│   ├── tools-registry.ts      # NEW: closed catalogue execution, URL validation, dedupe
│   └── url-button.ts          # NEW: attach/queue URL buttons under the evolving message
├── hitl/
│   ├── callbacks.ts           # EXTEND: structured card, short callback ids, expiry UX
│   └── store.ts               # EXTEND: callbackId + summary/context persistence
├── commands/verbose.ts        # NEW: /verbose with private immediate / group confirmation
├── session/                   # EXTEND: tool transcript, user preference store
├── bot/bot.ts                 # EXTEND: /verbose, callback router, new Sender capabilities
└── trace/run-trace-builder.ts # EXTEND: client tool execution + render/UX records

apps/mastra-server/src/
├── main.ts                    # EXTEND: tool definitions, clientTools, follow-up messages, pause signal
├── agents/factory.ts          # EXTEND: remove server-side telegram_outbound/send_poll; expose catalogue
├── tools/client-tools.ts      # NEW: Mastra client-tool definitions (no execute) for native sends
├── tools/hitl.tool.ts         # EXTEND: optional summary/context fields
└── hitl/registry.ts           # EXTEND: structured suspension payload

config/system.yaml             # OPTIONAL: document /verbose and activity settings; no secrets
README.md                      # EXTEND: /verbose, native tool catalogue, rendering limits
```

**Structure Decision**: The existing monorepo layout is kept. Shared protocol/catalogue logic lives in
`packages/shared` so both services validate the same tool definitions. Runtime rendering and native
Telegram execution stay in the gateway; agent reasoning and HITL suspension stay in the Mastra
server. No new package is introduced.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|----------|------------|-------------------------------------|
| Gateway executes `TOOL_CALL_*` for a **closed** client-tool catalogue | Native polls/buttons and their results must be produced by the Telegram client, not the agent server; AG-UI client tools are defined for this two-request flow | The F002 alternative rejected arbitrary tool execution because it would let the agent invoke anything through the gateway. A closed, schema-validated, conversation-bound catalogue preserves that safety boundary while enabling native interactions. |
| Follow-up run carrying the assistant tool call + tool result | AG-UI/Mastra client-executed tools require the result on a follow-up request; Mastra's `renderOnly` acknowledgement is explicitly not for actions whose outcome matters | Keeping the original run open would require a second suspension registry and would duplicate side effects; `renderOnly` would let the model continue without the real poll/button result. |
| Structured tool transcript in Redis history | The follow-up request must replay the assistant tool call and the tool result; plain `{role, content}` history cannot express `toolCallId`/`toolName` | Reconstructing the call from text is brittle and loses correlation; storing only the final answer loses auditability. |
| `marked` AST renderer | The current regex renderer is order-dependent and fragile for partial/nested Markdown; the spec requires final Telegram-safe HTML from an AST | Extending regexes increases edge cases and cannot reliably degrade tables/images/raw HTML. |
| `zod-to-json-schema` | AG-UI `RunAgentInput.tools[].parameters` requires JSON Schema; the same Zod schemas must remain the single source of truth | Hand-maintained JSON Schema would drift from the runtime validators. |
| Short callback IDs mapped in Redis | Telegram caps `callback_data` at 64 bytes; structured HITL cards need stable correlation | Embedding full suspension/context data in the callback exceeds the limit and leaks data to clients. |
