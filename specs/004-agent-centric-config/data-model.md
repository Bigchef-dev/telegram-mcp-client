# Data Model — 004-agent-centric-config

Derived from [spec.md](./spec.md) and [research.md](./research.md). Configuration types are strict
TypeScript with Zod validation in `packages/shared/src/config/schema.ts`; runtime types are described
by Zod schemas in the module that owns them. No `any`.

## 1. Configuration entities

### SystemConfig (root, unchanged shape)

| Field | Type | Rules |
|-------|------|-------|
| `version` | literal `1` | Required; breaking changes would increment it (none in this feature). |
| `gateway` | `GatewaySettings` | Optional, defaults applied. |
| `mastra` | `AgentPlatformSettings` | Required. |
| `accessControl` | `AccessControlPolicy` | Optional. When present, `gateway.auth` is required. |

Unknown keys rejected at every level. The validated value is deeply frozen (existing behaviour).

### GatewaySettings (extended)

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `debounceMs` | int | `400` | 0–5000 (existing). |
| `timezone` | string | `Europe/Paris` | IANA zone (existing). |
| `maxHistoryMessages` | int | `20` | 1–1000 (existing). |
| `ocr` | `OcrSettings` | `{enabled:false}` | Existing. |
| `botToken` | string | — | NEW. Must be a `${VAR}` reference (checked pre-interpolation); unique against agent tokens. |
| `hitlTtlSeconds` | int | `3600` | NEW. 30–86400. Human-validation suspension lifetime. |
| `auth` | `AuthSettings` | — | NEW. Optional; required when `accessControl` is present. |

### AuthSettings (new)

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `jwtSecret` | string | — | Required. Must be a `${VAR}` reference. |
| `jwtTtlSeconds` | int | `300` | 30–3600. Ephemeral token lifetime. |
| `defaultRoles` | string[] | `[]` | Each must be a declared role; `[]` denies unmapped users. |

### AccessControlPolicy (new)

| Field | Type | Rules |
|-------|------|-------|
| `roles` | `Record<RoleName, RoleGrant>` | Role name: `^[a-z0-9][a-z0-9_-]{0,63}$`. At least one role. |
| `users` | `Record<TelegramUserId, UserEntry>` | Key: digits only (`^[0-9]{1,20}$`). Optional (a policy may only use default roles). |

`RoleGrant`: `{ allowedAgents: string[], allowedMcpServers: string[] }`, each entry either `"*"` as the
sole element or a list of declared ids; unknown ids rejected; `"*"` mixed with ids rejected.

`UserEntry`: `{ username?: string (informational, ≤64 chars), roles: string[] (min 1, unique) }`.
Every role must exist in `roles`.

### AgentPlatformSettings (extended)

| Field | Type | Rules |
|-------|------|-------|
| `defaultAgent` | string | Must reference a declared agent. |
| `mcpServers` | `McpServer[]` | Existing; ids unique. |
| `agents` | `AgentDefinition[]` | Min 1; ids unique; discriminated on `type`. |

### AgentDefinition = LocalAgent | RemoteAgent

**Common**

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `id` | slug | — | Required, `^[a-z0-9][a-z0-9-]{0,63}$`. |
| `type` | `"mastra-local"` \| `"a2a-remote"` | `"mastra-local"` | Discriminator (FR-011). |
| `name` | string | — | 1–200 chars. |
| `description` | string | — | ≤1000 chars. |
| `allowedRoles` | string[] | `[]` | Legacy per-agent restriction; must reference declared roles once `accessControl` exists. |
| `telegram` | `{ botToken }` | — | Existing; token must be a `${VAR}` reference and unique overall. |

**LocalAgent (`type: mastra-local`)**

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `model` | string | — | Required; provider must be wired (`mistral`). |
| `instructions` | string | documented default | 1–8000 chars; plain text; no secret-shaped values. |
| `mcpServers` | string[] | `[]` | Must reference declared integrations. |
| `subAgents` | string[] | `[]` | Must reference declared agents; no self-reference; graph acyclic. |
| `a2aPeers` | `A2APeer[]` | `[]` | Existing; inline peer ids must not collide with agent ids. |
| `hitlTools` | `HitlToolName[]` | `[]` | Each must belong to the fixed catalogue. |

**RemoteAgent (`type: a2a-remote`)**

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `agentCardUrl` | http(s) URL | — | Required. Split at `/.well-known/` into base + card path. |
| `verifyKeyEnv` | string | — | Required. Environment variable **name** holding the public key; must be set at load time. |
| `timeoutMs` | int | `30000` | 1000–120000. |
| `propagateUserJwt` | boolean | `false` | Opt-in (FR-035). |
| `authStrategy` | `"propagate-jwt"` \| `"service"` | `"service"` | Required when `propagateUserJwt` is true, must be `propagate-jwt`. |

Remote agents MUST NOT declare `model`, `instructions` or `mcpServers` (FR-012; contradictory
declaration → startup error). `subAgents` and `hitlTools` are also rejected for remote agents as
meaningless (the remote orchestrates itself and its HITL comes from A2A states). `telegram` IS
allowed: a dedicated bot bound to a remote agent delegates every run straight to it.

### A2APeer (existing, extended)

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `id` | slug | — | Required; unique within the agent; must not match a catalogue agent id. |
| `agentCardUrl` | http(s) URL | — | Required. |
| `verifyKeyEnv` | string | — | OPTIONAL for inline peers (backward compatibility). When absent, every delegation to that peer is refused (fail closed) and startup logs a warning. |
| `timeoutMs` | int | `30000` | 1000–120000. |
| `propagateUserJwt` | boolean | `false` | Opt-in. |

### McpServer (extended, per transport)

Added to both transport variants:

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `forwardUserJwt` | boolean | `false` | Opt-in per integration (FR-035). |
| `requireApprovalTools` | string[] | `[]` | Bare tool names of this server; unique. Unknown runtime names warn. |

Existing fields (`id`, `transport`, `command`/`args`/`env`/`cwd` or `url`/`headers`) keep their rules.

## 2. Runtime entities

### AccessContext (shared)

Derived from a verified token: `{ userId: string; roles: string[]; chatId: string; requestedAgentId?: string; traceId?: string }`.

### AccessDecision (shared, computed by `access/resolve.ts`)

```ts
interface AccessDecision {
  roles: string[];                    // union of mapped roles, or auth.defaultRoles
  allowedAgents: ReadonlySet<string>; // '*' expands to every declared agent
  allowedServers: ReadonlySet<string>;
  denied: boolean;                    // true when no role grants anything
}
```

Rules: agent access = `accessControl` grants (when present) **and** `agent.allowedRoles`
(when non-empty) — intersection; servers = `agent.mcpServers` ∩ `allowedServers`.

### AgentSelection (Redis)

`thread:{threadId}:agent` → `{ agentId, selectedAt, selectedBy }`, TTL `maxHistoryMessages`-independent
(persists until `/clear`). Read on every default-bot message.

### HitlSuspension (Redis + process memory)

`hitl:{suspensionId}` → `{ suspensionId, kind, threadId, chatId, userId, agentId, messageId?,
prompt, options?, createdAt, expiresAt }`, TTL = `hitlTtlSeconds`. In the agent server the matching
in-memory entry holds the pending promise resolver; it is rebuilt as `deny` on restart.

### A2ADelegation (trace only)

`{ peerId, taskId?, state: TaskState, startedAt, endedAt, verifiedCard: boolean }`. Never stores the
card or the key.

### RunTrace (extended contract)

Adds `hitl: HitlRecord[]` and `a2a: A2aRecord[]`, both masked before persistence:
`HitlRecord = { suspensionId, kind, decision, decidedBy?, decidedAt? }`.

## 3. AG-UI additions

- `CUSTOM` event `telegram.hitl` (see [contracts/hitl-protocol.md](./contracts/hitl-protocol.md)).
- `RunAgentInput` gains `tools: string[]` (declared HITL tools for the selected agent) and the
  `Authorization` header carries the ephemeral token.

## 4. Validation order (loader)

1. Parse (duplicate-key detection enabled).
2. Secret-reference checks (pre-interpolation).
3. Interpolation of `${VAR}` plus named-env resolution for `verifyKeyEnv`.
4. Zod shape validation (strict, discriminated unions).
5. Relational validation (references, uniqueness, cycles, wildcards).
6. Deep freeze and exposure.

Every step collects issues into one ordered `SystemConfigError` report.

## 5. Backward-compatibility matrix

| Existing document element | With 004 |
|---------------------------|----------|
| No `type` on an agent | Treated as `mastra-local`; unchanged. |
| No `accessControl` | `allowedRoles` governs; empty list means any authenticated user (legacy). |
| No `gateway.auth` | No token is issued; the agent server accepts unauthenticated runs (F001 parity). |
| `telegram.botToken` only | Behaviour unchanged; no default bot. |
| `a2aPeers` with `id` + `agentCardUrl` only | Validates unchanged; delegation to that peer is refused at runtime (no verification key) with a startup warning. Adding `verifyKeyEnv` enables it. |
