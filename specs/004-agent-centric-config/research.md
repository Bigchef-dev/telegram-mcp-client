# Research — 004-agent-centric-config

Phase 0 decisions. Each entry records the choice, why it was made, and what was rejected. All
choices are compatible with the constitution (v1.2.0) and with the installed dependency versions.

## R1 — Extending the version-1 document without breaking existing deployments

**Decision**: Keep `version: 1` and add the new sections as **optional** fields: `gateway.botToken`,
`gateway.hitlTtlSeconds`, `gateway.auth`, `accessControl`, `agents[].type` (default `mastra-local`),
`agents[].subAgents`, `agents[].hitlTools`, remote-agent fields, `mcpServers[].forwardUserJwt` and
`mcpServers[].requireApprovalTools`. Agents become a discriminated union on `type`.

**Rationale**: FR-030/SC-010 require pre-extension documents to load unchanged; the existing
`config/system.yaml` (calendar, assistant-general, agent-ops) must keep validating without edits.

**Alternatives rejected**:
- Bump to `version: 2` and migrate — breaks every existing document and contradicts SC-010.
- Separate document per concern — contradicts the single-document requirement (FR-001).

## R2 — Referential integrity and cycle detection

**Decision**: A dedicated `packages/shared/src/config/relations.ts` runs after the Zod shape check
and aggregates issues: unknown `defaultAgent`, unknown `agents[].mcpServers[]`,
`subAgents`/`a2aPeers` targets, unknown `roles.*.allowedAgents`/`allowedMcpServers`,
unknown `users.*.roles` and `auth.defaultRoles`, self-delegation, delegation cycles (DFS colouring),
duplicate ids, and inline peer ids colliding with catalogue agent ids. Wildcard `*` is accepted only
as the sole entry of a list.

**Rationale**: FR-005 requires one aggregated, path-addressed report; FR-015/FR-017/FR-019 require
cross-reference checks that a per-field schema cannot express. Keeping it separate keeps `schema.ts`
readable and makes each rule unit-testable.

**Alternatives rejected**:
- Everything in one `superRefine` — already 270 lines in feature 003; unmaintainable and untestable
  per rule.
- Fail on the first error — contradicts FR-005 and SC-002.

## R3 — Keeping secrets out of the document

**Decision**: Two distinct mechanisms, both applied **before** interpolation:
1. **Reference-required slots** (`secret-references.ts`): `gateway.botToken`,
   `agents[].telegram.botToken` and `gateway.auth.jwtSecret` must match `^\$\{[A-Za-z_]\w*\}$`.
   The existing per-agent check is generalised; `mcpServers[].env` / `headers` keep their current
   rule (secret-like values must be references).
2. **Secret-shape scan** (existing `SECRET_PATTERNS` walk): extended exemptions only for the new
   reference slots. `agents[].a2a-remote.verifyKeyEnv` is **not** a secret but the *name* of an
   environment variable; it is validated as an identifier and resolved by the loader (R4).

**Rationale**: FR-006/FR-008/FR-009 and US3. Validating before interpolation is the only moment
`${VAR}` is still visible, which is also what allows errors to name variables, never values.

**Alternatives rejected**:
- Post-interpolation scanning — secret-shaped runtime values (base64, JWTs) would false-positive on
  legitimate data and would already have leaked into memory/logs.
- Storing A2A public keys inline — rejected: keys are environment state, not topology.

## R4 — Resolving named environment variables (`verifyKeyEnv`)

**Decision**: Add `interpolate-env.ts` with `resolveNamedEnv(names, env)` that reads
`env[name]` for every `verifyKeyEnv`, returns the names used, and reports missing names as issues of
the form `env.<NAME>`. Missing key material fails startup (FR-006).

**Rationale**: The document names a variable instead of embedding a key; the value must be present
to guarantee verification (FR-014) and must never be echoed.

**Alternatives rejected**:
- Allowing the key to be absent and enforcing verification at delegation time only — start would
  succeed with an un-verifiable remote agent, contradicting FR-014's spirit.

## R5 — Ephemeral identity token

**Decision**: `jose` `SignJWT`/`jwtVerify`, HS256, secret from `gateway.auth.jwtSecret`. Claims:
`{ sub: <telegram user id>, roles: string[], chatId: string, agentId?: string, iat, exp }`, TTL from
`gateway.auth.jwtTtlSeconds` (default 300 s, bounds 30–3600). The gateway sends
`Authorization: Bearer <token>` plus the existing `X-Trace-Id` on `/run`, `/hitl` and `/agents`.

**Rationale**: Constitution II. HS256 avoids key distribution between two services in the same
compose stack; the token proves identity/roles to the agent server, which never re-reads
`accessControl.users`.

**Alternatives rejected**:
- RS256/EdDSA — better key separation but requires key management; revisit if services split hosts.
- Passing roles as plain headers — forgeable; rejected by zero-trust.
- Reading `accessControl` in the agent server — duplicates identity resolution and lets a caller
  self-declare roles; the token is the single statement of identity.

## R6 — Bot topology and agent selection

**Decision**: The gateway instantiates one bot per **distinct token**: `gateway.botToken` (default,
routes to a user-selected agent) and every `agents[].telegram.botToken` (dedicated, locks its agent).
Tokens must be unique across both; at least one must resolve. On the default bot, the selected
agent for the conversation is stored in Redis at `thread:{threadId}:agent`; when absent, the platform
default agent is used if permitted, otherwise the user is shown a keyboard of permitted agents
(`/agents` also lists and selects). Dedicated bots still enforce role access.

**Rationale**: FR-027/FR-028, US5, and the clarified first-contact rule. Persisting selection per
thread matches the existing session model (`core-session-store` already keys by `threadId`).

**Alternatives rejected**:
- Per-user global selection — leaks a choice between conversations and needs another key namespace.
- Forbidding a default bot — breaks single-entry-point deployments and the user's consolidated model.

## R7 — Mid-run HITL transport

**Decision**: Add `TELEGRAM_HITL_EVENT = 'telegram.hitl'` to the AG-UI contract. Shape:
`{ type:'CUSTOM', name:'telegram.hitl', value:{ suspensionId, kind:'confirm'|'select'|'a2a-input', prompt, options?, threadId, agentId, expiresAt } }`.
The agent server emits it **while the tool is blocked**, then keeps the SSE stream open. The gateway
renders an inline keyboard, persists `hitl:{suspensionId}` in Redis, and answers with
`POST /hitl { suspensionId, decision:'approve'|'deny'|'select', value? }` (JWT required). The server
resolves the pending promise; timeout (from `hitlTtlSeconds`) resolves as `deny`.

**Rationale**: Constitution IV; FR-025. Reuses the existing SSE channel and the per-run tool
factory, so no new inbound protocol is introduced.

**Alternatives rejected**:
- Telegram callback → gateway → new AG-UI event type — AG-UI defines `CUSTOM` for exactly this.
- Ending the run and restarting with the answer — duplicates side effects and loses the tool-call id.
- Polling Redis from the server — couples the agent server to gateway storage.

## R8 — MCP tool approval wrapper

**Decision**: In `agents/factory.ts`, wrap each MCP tool whose bare name appears in that server's
`requireApprovalTools`. The wrapper emits `telegram.hitl` (`kind:'confirm'`) with a description of
the call, awaits the decision, throws on denial, and executes otherwise. Unknown names never seen at
runtime are logged once as warnings (FR-024). Names are matched bare (config) against the namespaced
`${serverId}_${tool}` runtime name.

**Rationale**: FR-024/FR-025; keeps the policy declarative and the enforcement imperative.

**Alternatives rejected**:
- Reusing Mastra's native tool approval — not available in 0.17.1 (verified: no `requireApproval`).
- Filtering tools out entirely — removes the capability instead of gating it.

## R9 — Identity forwarding to integrations

**Decision**: Keep one startup `MCPClient` for servers with `forwardUserJwt: false`. For servers with
`forwardUserJwt: true`, create a per-run client with `Authorization: Bearer <user token>` and
`X-Trace-Id`, cached per `(serverId, token hash)` with a TTL equal to the token TTL and evicted on
idle. Remote A2A calls always add `X-Trace-Id`, and add the bearer token only when
`propagateUserJwt: true`.

**Rationale**: FR-016/FR-035; `@mastra/mcp` fixes headers at construction, so per-user identity
requires per-run clients. Caching bounds the cost.

**Alternatives rejected**:
- One global service credential — violates least privilege and the zero-trust principle.
- Rewriting headers per request via a custom transport — unsupported by the installed SDK version;
  would fork the transport.

## R10 — A2A delegation and agent-card verification

**Decision**: Use a JSON-RPC `message/send` transport implemented with `fetch`, after verifying the
agent card ourselves. `A2AClient` (from `@mastra/core/a2a`) was evaluated but rejected for this path:
its constructor accepts no headers, so it cannot carry `X-Trace-Id` or the propagated user token,
which FR-035 requires. The declared URL is still split at `/.well-known/` for the card location.
Before every delegation:
fetch the **raw** card document, require a non-empty `signatures` array, and verify the detached JWS
with `jose.flattenedVerify` using the key from `verifyKeyEnv` over the RFC 8785 canonicalisation of
the card without `signatures`. Any absence/failure refuses the delegation (fail closed). A local
agent gains one tool per delegation target (`a2a_<sanitisedId>`). A `Task` in `input-required` state
emits `telegram.hitl` (`kind:'a2a-input'`); the decision is sent back with
`sendMessage({ message:{ taskId, ... } })`. A successful result is returned to the model as text.

A run whose selected agent is `a2a-remote` (possible through a dedicated bot or an explicit
`agentId`) bypasses the local model and delegates directly; the RunTrace still records agent, HITL
and A2A records. SDK 0.2.5 has no `suspended` task state; the constitution's suspension semantics map
to `input-required` (human input) and `auth-required` (surfaced as an actionable error).

**Rationale**: Constitution V; FR-012/FR-014/FR-015. The installed SDK 0.2.5 `AgentCard` type has no
`signatures` field, so verification must operate on the raw JSON — verified by reading
`types-CcBgkR2G.d.ts` and the client implementation. Catalogue remote agents MUST declare
`verifyKeyEnv`; inline peers keep it optional so pre-extension documents still load (SC-010), and a
peer without a key is delegation-refused at runtime.

**Alternatives rejected**:
- `A2AClient` — no per-request headers (trace id, user JWT); would lose observability and identity
  propagation. Its card type also omits `signatures`, so verification needed the raw JSON anyway.
- Trusting TLS only — the constitution mandates signed cards.
- Skipping delegation when the card is unsigned — same outcome as fail-closed, but silent; we surface
  a precise error and log it.
- `A2AAgent` from Mastra — not present in 0.17.1 (only the SDK re-export).

## R11 — Degraded startup for external dependencies

**Decision**: `createMcpRuntime` connects per server with `Promise.allSettled` and keeps the tools of
the servers that answered; failures are logged and the server is marked unavailable. A2A clients and
cards are resolved lazily at delegation time (with a short cache). Startup never depends on external
reachability.

**Rationale**: Clarified Q1 and FR-034/SC-012; prevents crash loops during dependency outages while
keeping verification mandatory.

**Alternatives rejected**:
- Fail-fast on any unreachable dependency — rejected in clarification (network flakiness).
- Background health monitor that hides agents — unnecessary complexity for this scope.

## R12 — Observability and traceability

**Decision**: `trace_id` is propagated to the agent server (`X-Trace-Id`), to A2A requests
(`X-Trace-Id`) and to per-run MCP clients. `RunTrace` gains `hitl: [{ suspensionId, kind, decision,
decidedBy, decidedAt }]` and `a2a: [{ peerId, taskId, state, durationMs }]`, both masked by the
existing trace masker. Startup logs one summary line per service: agent count, bots bound, roles,
integrations (counts only).

**Rationale**: Constitution III/VI; FR-005; avoids leaking topology into logs while keeping
diagnostics useful.

**Alternatives rejected**:
- Logging the full effective configuration — would expose integration URLs and user ids.

## R13 — Testing strategy

**Decision**: Vitest only. New suites:
- `packages/shared/tests/config/` — agent union, access control, relations/cycles, secret references,
  named env resolution, backward compatibility of the 003 example.
- `packages/shared/tests/access/` — role resolution, wildcard, intersection, denial.
- `packages/shared/tests/auth/` — sign/verify, expired/tampered tokens, claim validation.
- `packages/shared/tests/a2a/` — card verification (valid, missing signature, bad signature,
  canonicalisation), URL splitting.
- `packages/shared/tests/hitl/` — event and decision schemas.
- `apps/mastra-server/tests/unit/` — suspension registry, approval wrapper, per-server degradation,
  remote-vs-local factory, streaming event mapping.
- `apps/telegram-gateway/tests/unit/` — callback authorisation, Redis correlation, `/agents` listing,
  default-bot fallback, JWT headers on run.
- Integration: fake A2A server (HTTP) for delegation and input-required; fake MCP server for approval.
Contract tests for the example document and the HITL event shape.

**Rationale**: Constitution "Quality & Tests"; mirrors the existing 003 suites and their fixtures.
