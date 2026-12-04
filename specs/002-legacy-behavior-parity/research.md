# Research — 002-legacy-behavior-parity

Resolves the Technical Context unknowns and records the design decisions behind the plan. Format:
**Decision / Rationale / Alternatives considered**.

## R1. Manifest & workspace strategy

**Decision**: Root `package.json` is `private: true`, carries only workspace-wide scripts
(`install` is implicit, `build`, `lint`, `typecheck`, `test`, `test:cov`, `audit`, `format`, `dev`)
and shared **dev** tooling (TypeScript, ESLint flat config, Prettier, Vitest, tsx). Each workspace
declares its own runtime and dev dependencies. Versions used by more than one workspace go in a
`pnpm.catalog` and are referenced with `catalog:`.

**Rationale**: pnpm isolates `node_modules`, so a workspace can only resolve what it declares.
Declaring per workspace fixes the current "lucky hoisting" behavior and satisfies FR-001..FR-004.
A catalog avoids drift between `telegram-gateway` and `packages/shared` for `zod`, `pino`, etc.

**Alternatives considered**: (a) Keep all deps at root — rejects FR-002 and hides undeclared
imports. (b) Use npm/yarn workspaces — constitution mandates pnpm.

## R2. Runtime framework and Telegram client

**Decision**: Keep **NestJS 11** as the application framework for the gateway (bootstrap via
`NestFactory.createApplicationContext`, feature modules, DI, lifecycle hooks). Use **grammY** for the
Telegram client. The legacy Telegraf handlers under `src/` are ported to grammY handlers wired as
Nest providers. `src/` itself is retired from the build once ported (kept only as reference).

**Rationale**: The spec explicitly keeps NestJS (Q2) and calls the work a refactor. The constitution
mandates the grammY throttler and the new gateway already uses grammY, so a single Telegram client
avoids two competing abstractions (Telegraf vs grammY). NestJS provides the DI/registry structure the
legacy code already relies on.

**Alternatives considered**: (a) Keep Telegraf — violates the constitution's grammY throttler rule
and leaves two Telegram stacks. (b) Drop NestJS for a plain grammY process — contradicts Q2.

## R3. Inbound multimodal architecture

**Decision**: Ingress adapters convert every supported Telegram message into **text** before calling
AG-UI `POST /run`:
- `text`/`caption` → as-is (caption merged with OCR text for images).
- `voice`/`audio` → `TranscriptionPort` (existing Mistral `voxtral-mini-latest` voice gateway).
- `photo`/`image document` → `OcrPort` (local engine) → text.
- `poll` → descriptive text (question, options, anonymity, multiple answers, totals, quiz answer).
- forwarded messages → prefixed context note.
- every other known content type → explicit unsupported notice (no crash).

**Rationale**: AG-UI `RunAgentInput.messages[].content` is text. The gateway must adapt transport
before crossing the protocol boundary; this is ingress adaptation, not agent business logic
(Principle I). Keeping OCR/STT behind ports keeps them swappable and testable.

**Alternatives considered**: (a) Base64 media inside AG-UI — outside the protocol. (b) OCR/STT in the
agent server — blurs the boundary and couples the gateway's media handling to Mastra.

## R4. Local OCR engine

**Decision**: Implement `OcrPort` with a local engine, defaulting to **Tesseract** (system `tesseract`
via a thin Node wrapper, with `tesseract.js` as a pure-Node fallback for containerized runs). The
engine is selected by env (`OCR_ENGINE=tesseract|tesseract-js`) and both are local (no external API).
If confidence/text is empty, return `{ text: '', confidence: 0 }` so ingress can emit the explicit
notice required by FR-013.

**Rationale**: The user asked for a **local** OCR gateway. Tesseract is offline, permissively
licensed, and containerizable; the pure-JS fallback avoids a native dependency when the system binary
is unavailable. Confidence lets us distinguish "no text" from "garbage".

**Alternatives considered**: (a) Cloud vision APIs — rejected (must be local, and would leak user
images). (b) PaddleOCR — heavier Python/runtime footprint; can be added later behind the same port.

## R5. Voice gateway reuse

**Decision**: `TranscriptionPort` wraps the existing voice gateway (Mistral `voxtral-mini-latest`
audio transcription). No second transcription path is introduced; the legacy `VoiceProcessingWorkflow`
is ported behind this port.

**Rationale**: FR-014 mandates reuse. Keeps one model/API surface and one set of credentials.

**Alternatives considered**: Whisper/local model — unnecessary since the voice gateway already exists
and works.

## R6. Outbound contract over AG-UI

**Decision**: The agent emits a **custom AG-UI event** named `telegram.outbound`:

```jsonc
{ "type": "CUSTOM", "name": "telegram.outbound", "value": { /* OutboundMessageInstruction */ } }
```

`OutboundMessageInstruction` is a discriminated union on `kind` (see
[data-model.md](./data-model.md) and [contracts/agui-telegram-send.schema.json](./contracts/agui-telegram-send.schema.json)).
The Mastra agent gets a tool (`telegram_outbound`) whose execution produces this instruction; the
agent server's AG-UI adapter forwards it as a `CUSTOM` event. The gateway parses/validates it with the
shared Zod schema, checks the target conversation, dispatches to the matching grammY sender, and
records the outcome.

**Rationale**: Keeps the gateway a pure AG-UI client (Principle I): it never imports Mastra or an
agent SDK, and it does not execute arbitrary tools — it only understands the validated outbound
contract. A custom event is the AG-UI extension point for application-specific messages. Restricting
to the originating conversation enforces FR-019 and the F001 identity baseline.

**Alternatives considered**: (a) Execute `TOOL_CALL_*` events in the gateway — would let the agent
invoke arbitrary tools through the gateway, breaking decoupling and safety. (b) A Mastra MCP server
that calls Telegram directly — bypasses the gateway's conversation binding and tracing. (c) Plain
text instructions parsed by the gateway — brittle and unbounded.

## R7. Poll capabilities

**Decision**: Map `kind: "poll"` to grammY `sendPoll` with: `question`, 2–12 `options`,
`type: "regular" | "quiz"`, `is_anonymous`, `allows_multiple_answers`, `correct_option_id` +
`explanation` (quiz only), and `open_period` XOR `close_date`. Media attachments on polls are only
sent if the current Bot API/grammY exposes them (feature-detected at build time); otherwise the field
is rejected with a clear message rather than silently ignored.

**Rationale**: Matches the platform's current poll capabilities verified during specification
(2–12 options, quiz `correct_option_id`, `explanation`, timing, anonymity). Feature-detection avoids
claiming support the Bot API does not offer.

**Alternatives considered**: Hand-rolled poll UI via inline keyboards — loses native voting; rejected.

## R8. Memory vs session storage

**Decision**: Keep LibSQL per-conversation agent memory (history depth, semantic recall, working
memory) in the agent server, behind a `MemoryPort`. Redis remains the gateway's session/lock/state/
trace store. The two are linked by `threadId` (`"{chatId}:{userId}"`), and memory is the agent's
authoritative recall while Redis is the transport/session view.

**Rationale**: FR-011 keeps legacy memory. Each store has a distinct role; unifying them would drop
retained behavior or overreach the constitution's Redis scope.

**Alternatives considered**: Replace LibSQL with Redis (contradicts Q3); drop memory (contradicts Q3).

## R9. Testing and linting consolidation

**Decision**: A single **Vitest** runner covers `packages/**/tests` and `apps/**/tests` (unit,
contract, integration). Remove `jest.config.js`, `jest`/`ts-jest`/`@types/jest`, and
`.eslintrc.js`; keep only the flat `eslint.config.mjs`. Add a contract test that validates the
outbound union and a unit suite for the media router and guardrails.

**Rationale**: FR-007 and the constitution require one authoritative runner and strict gates.
Vitest is already the workspace choice; Jest only survived as legacy residue.

**Alternatives considered**: Keep Jest for `src/` and Vitest for apps — two runners, explicitly
rejected by FR-007.

## R10. Rate limiting, debounce and anti-flood

**Decision**: Reuse `@grammyjs/transformer-throttler` on all outbound API calls and the existing
300–500 ms edit debouncer for streaming. Add a per-turn outbound budget (e.g. max N sends per turn,
configurable) in `guardrails.ts`; exceeding it yields a clear notice instead of flooding.

**Rationale**: Constitution mandates the throttler and debounce; FR-022 adds anti-flood.

**Alternatives considered**: Rely on Telegram 429 handling only — degrades UX and can drop sends.

## R11. Tracing outbound operations

**Decision**: Extend `RunTrace` with `outbound: OutboundRecord[]`
(`instruction`, `status`, `telegramMessageId?`, `errorCode?`, `sentAt`, masked payload). Records are
appended as each send completes and are included in `/inspect` and OTEL export.

**Rationale**: Principle VI requires auditability; FR-023 requires outbound traceability.

**Alternatives considered**: Log-only — not auditable/exportable.

## R12. Paid media (Telegram Stars)

**Decision**: Support `kind: "paid_media"` only when `TELEGRAM_PAID_MEDIA_ENABLED=true` **and** the
bot account is eligible; otherwise the instruction is rejected. Sends require the HITL confirmation
path.

**Rationale**: Paid media spends Stars and is account-gated; an explicit flag plus confirmation
prevents accidental charges (Principle IV).

**Alternatives considered**: Always enable — unsafe/undesirable.

## R13. Dependency audit and build allowlist

**Decision**: Keep pnpm `onlyBuiltDependencies` (esbuild + any native OCR dependency actually used)
and the audit threshold; move the advisory ignore list to a documented policy file referenced by the
`audit` script. Remove entries for packages no longer present.

**Rationale**: FR-008 requires retaining security automation; stale advisory IDs for removed packages
are misleading.

**Alternatives considered**: Drop audit config — violates FR-008.
