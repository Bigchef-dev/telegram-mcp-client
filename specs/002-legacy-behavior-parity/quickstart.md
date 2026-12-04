# Quickstart — Validating 002-legacy-behavior-parity

Runnable validation guide proving the rework end-to-end. It does **not** contain implementation
bodies; see [plan.md](./plan.md) §Project Structure for where code lives.

## Prerequisites

- Node.js 22+, pnpm 10 (repo pins `packageManager`).
- Redis reachable via `REDIS_URL`.
- A Telegram bot token and a test chat; Mistral API key for text + voice.
- Local OCR available: system `tesseract` **or** the pure-Node fallback (`OCR_ENGINE=tesseract-js`).
- Environment populated from `.env.agui.example` (`TELEGRAM_BOT_TOKEN`, `AGUI_ENDPOINT`, `REDIS_URL`,
  `AGENT_ID`, `AGENT_NAME`, `MISTRAL_API_KEY`, optional `TELEGRAM_PAID_MEDIA_ENABLED`).

## 1. Manifest & workspace gates (FR-001..FR-008)

```bash
pnpm install
pnpm -w build
pnpm -w lint
pnpm -w typecheck
pnpm -w test
pnpm -w audit
```

**Expected**: all commands succeed from a clean checkout with no manual dependency additions
(SC-001). `pnpm -w test` runs a single Vitest suite across `packages/**` and `apps/**` (SC-005).

Dependency hygiene check (SC-002):

```bash
# every external import is declared in its workspace; no unused declarations
pnpm -w dlx depcheck --help   # or the repository's chosen dependency scan
```

**Expected**: zero undeclared imports, zero unused declarations.

## 2. Inbound behaviors (FR-009, FR-012, FR-013, FR-014)

Start the stack (Redis, `mastra-server`, `telegram-gateway`) per the repository run scripts, then in
the test chat:

| Send | Expected |
|------|----------|
| `/start`, `/help`, `/ping` | documented responses |
| text message | streamed agent response; trace recorded |
| voice note | transcribed via the voice gateway, then answered |
| photo with readable text | OCR text used; answer reflects the text |
| photo with no text, no caption | explicit "no readable text" notice (no silence) |
| native poll (forward/ingested) | poll summarized and stored to memory; reaction |
| forwarded message | prefixed context; reaction |
| unsupported type (sticker/video) | guidance notice, no agent call |

See [contracts/inbound-media.md](./contracts/inbound-media.md) for the full routing table.

## 3. Outbound native messages via AG-UI (FR-017..FR-023)

Ask the agent, for example:

- "Create a poll: Which feature next? — AG-UI / A2A / MCP".
- "Send me the contact of Jane Doe, +33123456789".
- "Send our location: 48.8584, 2.2945".
- "Send a venue: Eiffel Tower, Champ de Mars, Paris".
- "Send a dice 🎲".
- "Send these three photos as an album".

**Expected**:
- A **native, votable** poll appears with the requested options/type (SC-009).
- Contact/location/venue/dice/album arrive as their **native** types, not text (SC-010).
- An invalid request (e.g. 1 poll option, malformed phone) yields an explicit error and **no** malformed
  message (SC-011).
- `/inspect` shows the outbound instruction and outcome, purged of secrets, bound to the originating
  conversation (SC-012).

Contract reference: [contracts/agui-outbound.md](./contracts/agui-outbound.md) and
[contracts/agui-telegram-send.schema.json](./contracts/agui-telegram-send.schema.json).

## 4. Memory (FR-011)

- Chat a few turns; confirm the agent recalls earlier context (history depth).
- `/memory_stats` reports the thread/database status; `/clear` deletes the thread.
- Confirm Redis sessions/locks and LibSQL memory coexist (no cross-contamination).

## 5. Rate limits & interruption (constitution)

- Burst responses: edits stay debounced (300–500 ms), no `429`.
- `/stop` during streaming: SSE interrupted < 1 s; lock released; a new message starts a new run.
- Exceed `OUTBOUND_MAX_PER_TURN`: clear notice, no flood.

## 6. Failure injection

- Stop the OCR engine: image messages produce a clear error notice; other messages still work.
- Point `VOICE_GATEWAY_*` at an invalid endpoint: voice messages error clearly; bot stays up.
- Set `TELEGRAM_PAID_MEDIA_ENABLED=false` and request paid media: rejected with a notice.

## Done when

- §1 passes from a clean checkout.
- §2–§3 behave as in the tables (SC-003, SC-007..SC-012).
- §4–§6 show graceful, non-crashing failure handling.
