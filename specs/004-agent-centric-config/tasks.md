---

description: "Task list for 004-agent-centric-config (regenerated after clarification)"
---

# Tasks: Agent-Centric Declarative Platform Configuration

**Input**: Design documents from `/specs/004-agent-centric-config/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts), [quickstart.md](./quickstart.md)

**Tests**: Included — the project constitution ("Quality & Tests") requires Vitest unit/contract
tests for every code implementation task.

**Organization**: Tasks are grouped by user story from [spec.md](./spec.md) (P1 → P5). Each story is
independently testable on top of the previous ones.

**Regenerated** after the clarification session that added FR-036 and SC-013…SC-015 (two-layer HITL:
operator-declared approvals are the only non-bypassable boundary; agent-requested confirmations are
an authorised UX capability), plus the analysis fixes H1/H2/M1/M2/M4/M5/M6.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no incomplete dependency)
- **[Story]**: US1…US5 (user story phases only)
- Every task names the exact file(s) to create or change

## Path Conventions

pnpm monorepo (see plan.md): shared code in `packages/shared/src`, services in
`apps/telegram-gateway/src` and `apps/mastra-server/src`, tests next to each package under
`tests/`, configuration documents in `config/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: New dependency and environment plumbing required before any code.

- [X] T001 Add `jose` to the workspace catalog and to both apps: `pnpm-workspace.yaml` (`jose: '^6.2.19'`), `apps/telegram-gateway/package.json`, `apps/mastra-server/package.json`, then `pnpm install`
- [X] T002 [P] Declare the new runtime environment variables in `docker-compose.yml` for both services: `INTERNAL_JWT_SECRET`, and pass-through `A2A_CODE_AGENT_PUBKEY` / `A2A_RESEAU_PUBKEY`
- [X] T003 [P] Update `.env.example` with the new variables (`INTERNAL_JWT_SECRET` ≥32 chars, `A2A_*_PUBKEY` as PEM or JWK public key), no values

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared protocol primitives and the token module every story consumes. **No story work
before this finishes.** The token module is foundational so that `/run` and `/hitl` are authenticated
from US1 onward (analysis finding H1), instead of only from US4.

- [X] T004 Create the closed HITL tool catalogue in `packages/shared/src/hitl/catalog.ts` exporting `HITL_TOOL_NAMES = ['telegram_confirm_action','telegram_select_option'] as const`, the `HitlToolName` type, and a `isHitlToolName` guard
- [X] T005 [P] Create HITL protocol schemas in `packages/shared/src/hitl/protocol.ts`: `HitlSuspensionEventSchema` (`suspensionId`, `kind: 'confirm'|'select'|'a2a-input'`, `prompt` ≤3000 chars, `options` 2–10 when kind is `select`, `threadId`, `agentId`, `expiresAt` ISO) and `HitlDecisionSchema` (`suspensionId`, `decision: 'approve'|'deny'|'select'`, optional `value`)
- [X] T006 [P] Add `TELEGRAM_HITL_EVENT = 'telegram.hitl'` and an `isHitl` type guard to `packages/shared/src/contracts/agui-events.ts`, mirroring the existing `TELEGRAM_OUTBOUND_EVENT`
- [X] T007 [P] Extend `packages/shared/src/contracts/run-trace.ts` with `hitl: HitlRecord[]` (`{ suspensionId, kind, decision, decidedBy?, decidedAt? }`) and `a2a: A2aRecord[]` (`{ peerId, taskId?, state, startedAt, endedAt, verifiedCard }`), both optional on existing traces
- [X] T008 [P] Export the new modules from `packages/shared/src/index.ts` (`./hitl/catalog`, `./hitl/protocol`, `./access`, `./auth`, `./a2a`, `./config/relations`, `./config/secret-references`, `./config/interpolate-env`)
- [X] T009 [P] Extend logger redaction in `packages/shared/src/logging/logger.ts` with `*.publicKey` and `*.jwtSecret` (keep existing paths)
- [X] T010 Verify the masking in `packages/shared/src/trace/mask.ts` covers the new `hitl`/`a2a` trace fields (no token, card or key persisted) and extend if needed
- [X] T011 Implement `packages/shared/src/auth/token.ts` and `claims.ts` with `jose` HS256: `signToken({ sub, roles, chatId, agentId? }, secret, ttlSeconds)` and `verifyToken(token, secret)` returning `{ sub, roles, chatId, agentId?, exp }`; support a `service` subject used before user identity exists, and validate claims with a strict Zod schema
- [X] T012 [P] Add `packages/shared/tests/auth/token.spec.ts`: sign/verify round-trip, `exp` enforced, tampered signature rejected, wrong secret rejected, invalid claims rejected, `service` subject accepted

**Checkpoint**: Shared contracts and token module ready — user stories can start.

---

## Phase 3: User Story 1 - One agent-centric document declares the whole platform (Priority: P1) 🎯 MVP

**Goal**: The document declares local and remote agents, the delegation graph, integrations with
approval/identity options, and the interaction tools each agent may request; both services behave
accordingly, including remote A2A execution and human validations. Operator-marked approvals are
enforced unconditionally (FR-036).

**Independent Test**: With the example document, add a remote agent, point a local agent at it, mark
an integration tool approval-required and confirm the Telegram confirmation appears before execution;
restart and verify the exposed agents match the document (quickstart scenarios 1, 6, 7).

### Tests for User Story 1

- [X] T013 [P] [US1] Agent-union schema tests in `packages/shared/tests/config/agent-types.spec.ts`: `type` defaults to `mastra-local`; `a2a-remote` requires `agentCardUrl` and `verifyKeyEnv` and rejects `model`/`instructions`/`mcpServers`/`subAgents`/`hitlTools` but accepts `telegram`; `mastra-local` rejects remote-only fields; `hitlTools` accepts only the two catalogue names (a typo fails); `timeoutMs` 1000–120000; `requireApprovalTools`/`forwardUserJwt` on both MCP transports
- [X] T014 [P] [US1] Backward-compatibility and invariants test in `packages/shared/tests/config/backward-compat.spec.ts`: the feature-003 example and `config/system.yaml` validate unchanged (SC-010); both consumers receive the same deeply frozen view for the 004 example (FR-002); an interpolated value containing `${...}` is inserted literally, never re-parsed (FR-007)
- [X] T015 [P] [US1] Contract test in `packages/shared/tests/config/example-document-004.spec.ts` parsing `specs/004-agent-centric-config/contracts/system-config.example.yaml` and asserting the declared agents, roles and integrations
- [X] T016 [P] [US1] A2A card tests in `packages/shared/tests/a2a/card.spec.ts`: URL split at `/.well-known/`, valid detached JWS accepted, missing `signatures` refused, tampered payload refused, wrong key refused; an inline peer without `verifyKeyEnv` loads but every delegation is refused with a warning (SC-013)
- [X] T017 [P] [US1] HITL protocol tests in `packages/shared/tests/hitl/protocol.spec.ts`: valid confirm/select/a2a-input events, options bounds 2–10, prompt ≤3000, decision schema
- [X] T018 [P] [US1] Suspension registry tests in `apps/mastra-server/tests/unit/hitl-registry.spec.ts`: register/resolve, unknown id, double resolve, TTL expiry resolves as `deny`, `clearAll()` on shutdown
- [X] T019 [P] [US1] HITL tool and approval tests in `apps/mastra-server/tests/unit/hitl-tools.spec.ts`: `telegram_confirm_action` returns `{approved}`, `telegram_select_option` returns the chosen value, denial throws `HitlDeniedError`, and **a tool marked approval-required is gated even when the agent never requests a confirmation** (FR-036/SC-015)
- [X] T020 [P] [US1] MCP runtime tests in `apps/mastra-server/tests/unit/mcp-runtime.spec.ts`: one failing server does not stop startup, per-server tool maps, approval-required names matched bare against `${serverId}_${tool}`, unknown approval name logged once as a warning (FR-024), per-run client used when `forwardUserJwt` is true
- [X] T021 [P] [US1] Tool-exposure test in `apps/mastra-server/tests/unit/tool-exposure.spec.ts`: an agent receives exactly its declared `hitlTools` (none when the list is empty) and no other front-end tool exists at run time (FR-023/SC-009)
- [X] T022 [P] [US1] Agent-routing test in `apps/mastra-server/tests/unit/agent-routing.spec.ts`: an `a2a-remote` agent is executed by delegation and never by the local model; converting a local agent to remote in the document changes the execution path after restart (SC-001)

### Implementation for User Story 1

- [X] T023 [US1] Extend `packages/shared/src/config/schema.ts` with `contracts/config-extensions.md`: `gateway.botToken` (`${VAR}` only), `hitlTtlSeconds` 30–86400 default 3600, `gateway.auth` (`jwtSecret`, `jwtTtlSeconds` 30–3600 default 300, `defaultRoles` default `[]`), `accessControl` (`roles` min 1 keyed by `^[a-z0-9][a-z0-9_-]{0,63}$`, `users` keys `^[0-9]{1,20}$`), the agent discriminated union on `type`, `subAgents`, `hitlTools`, remote fields, peer `verifyKeyEnv`/`timeoutMs`/`propagateUserJwt`, MCP `forwardUserJwt`/`requireApprovalTools`; keep every existing field and `.strict()`. Cross-field checks currently in `superRefine` move to `relations.ts` in T041 (analysis M2)
- [X] T024 [US1] Update `packages/shared/src/config/defaults.ts` with defaults for the new optional fields (`hitlTtlSeconds: 3600`, `auth.jwtTtlSeconds: 300`, `defaultRoles: []`, `subAgents: []`, `hitlTools: []`, `forwardUserJwt: false`, `requireApprovalTools: []`, `propagateUserJwt: false`, `timeoutMs: 30000`) so the built-in default document still validates
- [X] T025 [US1] Implement `packages/shared/src/a2a/card.ts`: split `agentCardUrl` at `/.well-known/` into base + card path, fetch the raw card, require `signatures[0]`, verify the detached JWS with `jose.flattenedVerify` over the RFC 8785 canonicalisation of the card without `signatures`, accept `ES256`/`RS256`/`EdDSA`, cache 60 s; a missing key refuses verification (fail closed)
- [X] T026 [US1] Implement `packages/shared/src/a2a/delegate.ts`: `A2AClient` wrapper with `timeoutMs` `AbortSignal`, `X-Trace-Id` always, bearer token only when `propagateUserJwt`, and the result matrix from `contracts/a2a-delegation.md`
- [X] T027 [US1] Rework `apps/mastra-server/src/mcp/client.ts`: connect per server with `Promise.allSettled` and keep successful tools (FR-034), expose per-server tool maps, build per-run clients with `Authorization`/`X-Trace-Id` for `forwardUserJwt` servers (LRU keyed by `serverId` + token hash), keep `selectToolsForAgent`
- [X] T028 [US1] Create `apps/mastra-server/src/hitl/registry.ts`: pending suspensions keyed by `suspensionId` with promise resolver, `resolve(decision)`, `expire(id)` after `hitlTtlSeconds` resolving `deny`, `clearAll()` on shutdown
- [X] T029 [US1] Create `apps/mastra-server/src/tools/hitl.tool.ts` with `createTelegramConfirmTool` and `createTelegramSelectTool` (per-run `emit` sink + registry), returning `{ approved }` / `{ value }` and throwing `HitlDeniedError` on denial; export the approval wrapper that gates `requireApprovalTools`
- [X] T030 [US1] Extend `apps/mastra-server/src/agents/factory.ts`: attach only declared `hitlTools`, wrap MCP tools listed in `requireApprovalTools` unconditionally (never conditional on `hitlTools`), add one `a2a_<sanitisedId>` delegation tool per declared sub-agent/peer, and add the remote-agent path that bypasses the local model
- [X] T031 [US1] Rework `apps/mastra-server/src/main.ts`: require a valid bearer token on `/run` and `/hitl` (T011/T033) before any work, replace buffered `generateVNext` with `streamVNext` mapping parts to `TEXT_MESSAGE_CONTENT`/`TOOL_CALL_*`/`STATE_DELTA`, emit `CUSTOM telegram.hitl` while a tool is suspended, add `POST /hitl`, route `a2a-remote` runs through delegation, and honour the request `tools` allow-list
- [X] T032 [US1] Create `apps/mastra-server/src/a2a/runtime.ts`: verified client cache per remote target, delegation execution, `input-required` → suspension (`kind:'a2a-input'`) → `sendMessage({ message:{ taskId, ... } })`, `a2a` trace records, and a one-time warning for inline peers without `verifyKeyEnv`
- [X] T033 [US1] Create `apps/telegram-gateway/src/auth/service-token.ts` and send a `service`-subject token signed with `INTERNAL_JWT_SECRET` on `/run`, `/agents` and `/hitl` from `apps/telegram-gateway/src/ingress/run-orchestrator.ts` (US4 replaces it with user tokens)
- [X] T034 [US1] Create gateway HITL pieces: `apps/telegram-gateway/src/hitl/store.ts` (`hitl:{suspensionId}` record with TTL) and `apps/telegram-gateway/src/hitl/callbacks.ts` rendering inline keyboards and handling `callback_query`; the callback handler MUST reject the press unless `from.id`, `chat.id` and `message_id` all match the stored record (constitution IV)
- [X] T035 [US1] Extend `apps/telegram-gateway/src/ingress/run-orchestrator.ts` to handle `CUSTOM telegram.hitl` (delegate to T034) and add inline-keyboard send/edit helpers to `apps/telegram-gateway/src/egress/sender.ts`
- [X] T036 [US1] Extend `apps/telegram-gateway/src/config/env.ts` with the raw new settings only: `AUTH` (`jwtSecret`, `jwtTtlSeconds`, `defaultRoles`), `ACCESS_CONTROL`, `HITL_TTL_SECONDS`, `DEFAULT_BOT_TOKEN` (`gateway.botToken`); bot bindings are built later in T070 (analysis M1)
- [X] T037 [US1] Log one startup summary per service (agent count, bots bound, roles, integrations; counts only) in `apps/mastra-server/src/main.ts` and `apps/telegram-gateway/src/app.module.ts`
- [X] T038 [US1] Update `config/system.yaml` and `config/system.docker.yaml` with the new sections (default bot, auth, accessControl, remote agent, approval-required tools) using `${VAR}` references only

**Checkpoint**: US1 fully functional — new agents, remote agents and HITL driven by the document.

---

## Phase 4: User Story 2 - Invalid or inconsistent configuration fails fast (Priority: P2)

**Goal**: Every broken shape, reference, duplicate, cycle or contradiction is rejected at startup in
one aggregated, path-addressed report.

**Independent Test**: Apply the eight mutations from quickstart scenario 2 and confirm each startup is
refused with the exact path(s) listed (SC-002, SC-003).

### Tests for User Story 2

- [X] T039 [P] [US2] Relational validation tests in `packages/shared/tests/config/relations.spec.ts`: unknown `defaultAgent`, unknown agent/integration in role grants, unknown role in user/default roles, digit-only user keys, `"*"` mixed with ids, self-delegation, delegation cycle, inline peer id colliding with an agent id, `accessControl` without `gateway.auth`, remote/local contradictory fields
- [X] T040 [P] [US2] Aggregation tests in `packages/shared/tests/config/error-aggregation.spec.ts`: multiple independent faults produce one report ordered by path, each with a reason, and no field value is echoed

### Implementation for User Story 2

- [X] T041 [US2] Implement `packages/shared/src/config/relations.ts` with the checks from `contracts/config-extensions.md` and **move the existing cross-field checks out of `schema.ts`** (duplicate agent ids, unknown default agent, unknown MCP server refs) so each rule has one home (analysis M2); include DFS cycle detection and wildcard rules
- [X] T042 [US2] Wire `relations.ts` into `packages/shared/src/config/loader.ts` after the Zod parse, enable duplicate-key detection (`parse(text, { uniqueKeys: true })`) reported at the `document` path, and return non-fatal warnings (inline peer without `verifyKeyEnv`, FR-015) alongside the config
- [X] T043 [US2] Ensure `packages/shared/src/config/errors.ts` `formatConfigError` prints every issue once, sorted by path, with no values, and add the `env.<NAME>` rendering used by US3
- [X] T044 [US2] Add startup-refusal integration tests for both services in `apps/mastra-server/tests/integration/config-fail-fast-relations.spec.ts` and `apps/telegram-gateway/tests/integration/config-fail-fast-relations.spec.ts`

**Checkpoint**: US1 and US2 both work; invalid documents never start.

---

## Phase 5: User Story 3 - Secrets and security behaviour stay out of the document (Priority: P3)

**Goal**: Reference-only secrets, named environment keys resolved at load, and zero secret material
in logs, errors or traces.

**Independent Test**: Quickstart scenario 3 — the example contains no secret, a literal token is
rejected naming `gateway.botToken`, and an unset `INTERNAL_JWT_SECRET` is reported by name only.

### Tests for User Story 3

- [X] T045 [P] [US3] Reference-required tests in `packages/shared/tests/config/secret-references.spec.ts`: `gateway.botToken`, `agents[].telegram.botToken`, `gateway.auth.jwtSecret` must match `^\$\{[A-Za-z_]\w*\}$`; literal equivalents rejected before interpolation; secret-shaped values in free text rejected
- [X] T046 [P] [US3] Named-environment tests in `packages/shared/tests/config/named-env.spec.ts`: `verifyKeyEnv` resolved from `process.env`, missing variable reported as `env.<NAME>`, value never echoed

### Implementation for User Story 3

- [X] T047 [US3] Implement `packages/shared/src/config/secret-references.ts` (reference-required slots) and generalise `packages/shared/src/config/telegram-bindings.ts` to delegate to it
- [X] T048 [US3] Implement `packages/shared/src/config/interpolate-env.ts` `resolveNamedEnv(names, env)` returning `{ values, missing }`, never values in issues
- [X] T049 [US3] Extend `packages/shared/src/config/mcp-secrets.ts` and the secret-shape walk in `schema.ts` so the new reference slots are the only exemptions and `verifyKeyEnv` is validated as an identifier, not a secret
- [X] T050 [US3] Order the loader pipeline in `packages/shared/src/config/loader.ts` per data-model §4: parse → secret references → `${VAR}` interpolation + named env → Zod → relations → freeze
- [X] T051 [P] [US3] Add `packages/shared/tests/config/no-leak.spec.ts` asserting that validation reports and `pino` output for the example document contain none of the secret values injected through the test environment

**Checkpoint**: US1–US3 delivered; documents are safe to commit and share.

---

## Phase 6: User Story 4 - Identity and roles determine what each user can reach (Priority: P4)

**Goal**: The gateway signs an ephemeral user token from the Telegram identity; the agent server
verifies it, filters agents and integrations, refuses denials with one generic message, and binds
HITL decisions to the initiating user.

**Independent Test**: Quickstart scenario 4 + 9 — developer/viewer/admin/unmapped users see exactly
their granted agents; a forged token or a decision by another user is refused with 401/403 (SC-014).

### Tests for User Story 4

- [X] T052 [P] [US4] Access-resolution tests in `packages/shared/tests/access/resolve.spec.ts`: the five examples of `contracts/access-resolution.md`, union of roles, `"*"` expansion, intersection with `agent.allowedRoles`, empty `defaultRoles` denial, no-`accessControl` legacy behaviour
- [X] T053 [P] [US4] Gateway authorisation tests in `apps/telegram-gateway/tests/unit/access-guard.spec.ts`: user token in the `Authorization` header (not the service token), `tools` list equals `exposedHitlTools`, generic refusal for unknown and unpermitted agents, callback rejected when sender/chat/message mismatch (SC-014)

### Implementation for User Story 4

- [X] T054 [US4] Implement `packages/shared/src/access/resolve.ts` and `policy.ts` exactly as `contracts/access-resolution.md` (`resolveAccess`, `canUseAgent`, `effectiveServers`, `exposedHitlTools`); pure, no I/O
- [X] T055 [US4] Extend the port in `packages/shared/src/ports/agent-target-resolver.ts` to `resolve({ threadId, userId, requestedAgentId?, signal? })`, keeping `AgentTarget` unchanged
- [X] T056 [US4] Create `apps/telegram-gateway/src/auth/resolver.ts` implementing the port: config lookup → `resolveAccess` → denial or target selection → user token signing (replacing the service token of T033); wire it in `apps/telegram-gateway/src/app.module.ts` and delete `apps/telegram-gateway/src/agui/static-agent-resolver.ts`
- [X] T057 [US4] Send the user `Authorization: Bearer` and `tools: exposedHitlTools(...)` from `apps/telegram-gateway/src/ingress/run-orchestrator.ts` and `apps/telegram-gateway/src/auth/service-token.ts` (retire the service-token path when `gateway.auth` is configured)
- [X] T058 [US4] Create `apps/mastra-server/src/auth/verify.ts` and enforce it in `apps/mastra-server/src/main.ts` for `/run`, `/agents` and `/hitl`: 401 missing/invalid, 403 when the token subject is not the suspension owner (SC-014), and `canUseAgent` checked before any agent is built
- [X] T059 [US4] Apply `effectiveServers` when building agent tools in `apps/mastra-server/src/agents/factory.ts` and `apps/mastra-server/src/mcp/client.ts` so a role-restricted user cannot reach a declared-but-ungranted integration
- [X] T060 [US4] Update `apps/telegram-gateway/src/commands/whoami.ts` to show resolved roles, active agent and last trace (constitution "built-in diagnostics")
- [X] T061 [US4] Implement the single generic refusal (no agent or integration names, identical for unknown and unpermitted agents) in `apps/telegram-gateway/src/ingress/message.handler.ts`, used by text and media paths
- [X] T062 [P] [US4] Add `apps/mastra-server/tests/unit/auth-verify.spec.ts`: 401/403 matrix including approver ≠ owner, role filtering of `/agents`, and rejection of a service token where a user token is required

**Checkpoint**: US1–US4 delivered; multi-user access is enforced end to end.

---

## Phase 7: User Story 5 - One default bot with optional per-agent bots (Priority: P5)

**Goal**: A default bot routes to the selected agent (falling back to the platform default), dedicated
bots lock their agent, and every binding is declared in the same document.

**Independent Test**: Quickstart scenario 5 — default bot answers with the platform default, `/agents`
switches the conversation, the dedicated bot always routes to its agent, and a duplicated token is
rejected at startup.

### Tests for User Story 5

- [X] T063 [P] [US5] Bot-binding tests in `packages/shared/tests/config/bot-bindings.spec.ts`: default token with no agent binding, per-agent overrides, duplicate token across default and agent, no token at all, `${VAR}` requirement preserved
- [X] T064 [P] [US5] Selection-store tests in `apps/telegram-gateway/tests/unit/agent-selection.spec.ts`: set/get/clear per `threadId`, rejected agent not storable, cleared by `/clear`

### Implementation for User Story 5

- [X] T065 [US5] Rework `packages/shared/src/config/telegram-bindings.ts`: `listBots(config)` returning `{ default?: AgentBotBinding; dedicated: AgentBotBinding[] }`, enforcing one token per position, uniqueness overall, and at least one binding
- [X] T066 [US5] Create `apps/telegram-gateway/src/session/agent-selection-store.ts` with Redis key `thread:{threadId}:agent` (`{ agentId, selectedAt, selectedBy }`)
- [X] T067 [US5] Instantiate the default bot plus every dedicated bot in `apps/telegram-gateway/src/app.module.ts` and pass the binding mode into `apps/telegram-gateway/src/bot/bot.ts` (dedicated bot locks its agent)
- [X] T068 [US5] Create `apps/telegram-gateway/src/commands/agents.ts`: list only permitted agents (`resolveAccess`) and select one via callback or `/agents <id>`; register it in `apps/telegram-gateway/src/bot/bot.ts`
- [X] T069 [US5] Implement first-contact routing in `apps/telegram-gateway/src/ingress/message.handler.ts`: stored selection → platform default if permitted → permitted-agent keyboard → generic refusal
- [X] T070 [US5] Build `AGENT_BOTS` in `apps/telegram-gateway/src/config/env.ts` from `listBots` (default + dedicated) and fail with a clear message when none is resolvable
- [ ] T071 [P] [US5] Add `apps/telegram-gateway/tests/integration/multi-bot.spec.ts` covering default-bot fallback, dedicated-bot lock, duplicate-token refusal and role denial on a dedicated bot

**Checkpoint**: All five stories independently functional.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, migration guidance and final quality gates.

- [X] T072 [P] Update `README.md` with the new sections, roles/`accessControl`, the two-layer HITL model, A2A verification requirements, multi-bot topology and the `verifyKeyEnv` migration note
- [X] T073 [P] Update `config/system.docker.yaml` and the comments in `docker-compose.yml` so the compose stack exercises a remote agent and a forwarded-identity integration
- [X] T074 [P] Add an A2A test helper (signed card + JSON-RPC server) in `apps/mastra-server/tests/helpers/fake-a2a.ts`, used by the tests of T016, T032 and T071
- [X] T075 Review `packages/shared/src/config/schema.ts` and `README.md` to confirm no imperative/security behaviour became configurable (FR-032) and record the check in `specs/004-agent-centric-config/plan.md`
- [X] T076 [P] Run the secret scan from quickstart scenario 3 over `config/system.yaml`, `config/system.docker.yaml`, `specs/004-agent-centric-config/contracts/system-config.example.yaml` and `packages/shared/tests/config/fixtures.ts`
- [ ] T077 Execute the scenarios of `specs/004-agent-centric-config/quickstart.md` (1–10), recording pass/fail **and the measured diagnosis time for the SC-011 five-fault exercise**
- [X] T078 Run the `quality` and `build` scripts declared in `package.json` (`pnpm run quality && pnpm run build`); fix any failure introduced by this feature

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: after Setup; blocks every story.
- **US1 (Phase 3)**: after Foundational (uses the token module for `/run` and `/hitl`).
- **US2 (Phase 4)**: after US1 (validates the shapes US1 introduces).
- **US3 (Phase 5)**: after US2 (edits the same loader pipeline; ordering matters).
- **US4 (Phase 6)**: after US1 and US3 (needs policy shapes and `jwtSecret` reference rules).
- **US5 (Phase 7)**: after US4 (role gating) and US1 (`gateway.botToken`).
- **Polish (Phase 8)**: after all desired stories.

### User Story Dependencies

| Story | Depends on | Why |
|-------|------------|-----|
| US1 | Foundational | Schema + runtime foundation; token guard for `/run`/`/hitl` |
| US2 | US1 | Validates the new shapes/references |
| US3 | US2 | Loader pipeline order is established in US2 |
| US4 | US1, US3 | Needs `accessControl`/`auth` shapes and secret rules |
| US5 | US1, US4 | Needs `gateway.botToken` and role gating |

### Within Each Story

Tests first (must fail), then models/schemas, then services, then wiring, then integration tests.

### Parallel Opportunities

- Setup: T002 and T003 in parallel after T001.
- Foundational: T005–T010 and T012 in parallel (distinct files).
- US1 tests T013–T022 are all parallel; implementation is mostly sequential because
  `schema.ts` → `factory.ts` → `main.ts` share consumers.
- US2–US5 test tasks are parallel within their phase.

---

## Parallel Example: User Story 1 tests

```bash
Task: "Agent-union schema tests in packages/shared/tests/config/agent-types.spec.ts"
Task: "Backward-compatibility and invariants test in packages/shared/tests/config/backward-compat.spec.ts"
Task: "Contract test in packages/shared/tests/config/example-document-004.spec.ts"
Task: "A2A card tests in packages/shared/tests/a2a/card.spec.ts"
Task: "HITL protocol tests in packages/shared/tests/hitl/protocol.spec.ts"
Task: "Suspension registry tests in apps/mastra-server/tests/unit/hitl-registry.spec.ts"
Task: "HITL tool and approval tests in apps/mastra-server/tests/unit/hitl-tools.spec.ts"
Task: "MCP runtime tests in apps/mastra-server/tests/unit/mcp-runtime.spec.ts"
Task: "Tool-exposure test in apps/mastra-server/tests/unit/tool-exposure.spec.ts"
Task: "Agent-routing test in apps/mastra-server/tests/unit/agent-routing.spec.ts"
```

## Parallel Example: User Story 4

```bash
Task: "Access-resolution tests in packages/shared/tests/access/resolve.spec.ts"
Task: "Gateway authorisation tests in apps/telegram-gateway/tests/unit/access-guard.spec.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 only)

1. Phase 1 (Setup) → Phase 2 (Foundational, including the token module).
2. Phase 3 (US1): schema, A2A runtime, MCP runtime, HITL runtime, authenticated `/run` + `/hitl`,
   gateway wiring, example configs.
3. **STOP and VALIDATE**: quickstart scenarios 1, 6, 7.
4. Demo: a document declares a local agent, a remote agent, an approval-gated tool and the front-end
   tools; both services follow it, and no approval can be bypassed by the model.

### Incremental Delivery

1. US1 → MVP (declarative topology + HITL + A2A, authenticated endpoints).
2. US2 → fail-fast guarantees; documents can be handed to operators.
3. US3 → documents are safe to commit; keys stay in the environment.
4. US4 → multi-user enforcement with ephemeral user identity.
5. US5 → single entry point with dedicated bots.

### Notes

- [P] means different files with no incomplete dependency.
- Story labels enable traceability and selective release.
- Commit after each task or logical group; run the targeted Vitest suite before moving on.
- Keep the document free of values: every secret is a `${VAR}` reference or an environment variable
  name.

---

## Implementation Status (2026-12-04)

- **76 of 78 tasks complete.** `pnpm run lint`, `pnpm run typecheck`, `pnpm test` (74 files / 249
  tests) and `pnpm run build` all pass; `pnpm run audit` exits 0 with only the project's ignored
  advisories remaining.
- **T071 — multi-bot integration test**: the binding logic is covered by
  `packages/shared/tests/config/bot-bindings.spec.ts` and the dedicated-bot lock by
  `apps/telegram-gateway/tests/unit/resolver.spec.ts`. A true end-to-end test needs live GrammY bots
  and Telegram credentials, so it is left open.
- **T052 note**: `apps/telegram-gateway/src/agui/static-agent-resolver.ts` is no longer used by the
  runtime (replaced by `ConfigAgentTargetResolver`), but is kept because several existing contract
  tests construct it directly. Removing it is a follow-up cleanup.
- **T077 — live quickstart scenarios**: scenarios 1–4, 6 (automated parts), 8 and 9 are covered by
  the suites above; scenarios 5 and 7 (default/dedicated bots, signed A2A peer) require a running
  Telegram bot, Redis and a reachable remote agent. The A2A helper and delegation path themselves are
  covered by `apps/mastra-server/tests/unit/a2a-runtime.spec.ts`.
