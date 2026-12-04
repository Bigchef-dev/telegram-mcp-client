# Data Model — 003-declarative-system-config

Derived from [spec.md](./spec.md) and [research.md](./research.md). Types are strict TypeScript with
Zod validation in `packages/shared/src/config/schema.ts`. No `any` is permitted. The validated value
is deeply frozen before being returned.

## Entity: SystemConfig (root)

| Field | Type | Rules |
|-------|------|-------|
| `version` | literal `1` | Required. Breaking changes increment it. |
| `gateway` | `GatewaySettings` | Required (may be `{}` → defaults). |
| `mastra` | `AgentPlatformSettings` | Required. |

Unknown keys at any level are rejected (strict schema, FR-004).

## Entity: GatewaySettings

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `debounceMs` | integer | `400` | 0..5000. Streaming edit interval. |
| `timezone` | string | `Europe/Paris` | IANA time zone used to describe the current date as run context. |
| `maxHistoryMessages` | integer | `20` | 1..1000. Conversation history depth. |
| `ocr` | `OcrSettings` | `{ enabled: false }` | Required object (may be `{}`). |

## Entity: OcrSettings

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `enabled` | boolean | `false` | |
| `provider` | string | — | Non-empty when present. |
| `endpoint` | URL string | — | `http(s)` URL. REQUIRED when `enabled = true` (cross-field). |
| `languages` | string[] | `['eng','fra']` | 3-letter codes; passed to the OCR service. |

## Entity: AgentPlatformSettings

| Field | Type | Rules |
|-------|------|-------|
| `defaultAgent` | string | Must reference an existing `agents[].id` (cross-field). |
| `mcpServers` | `McpServer[]` | `[]`; ids unique (cross-field). Servers no agent references are still connected. |
| `agents` | `AgentDefinition[]` | Min 1; ids unique (cross-field). |

## Entity: AgentDefinition

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `id` | string | — | Required, slug `^[a-z0-9][a-z0-9-]{0,63}$`. |
| `name` | string | — | Required, 1..200 chars. |
| `description` | string | — | Optional, ≤ 1000 chars. |
| `model` | string | — | Required, non-empty (e.g. `provider/model`). |
| `instructions` | string | default prompt | Optional, 1..8000 chars. Plain text; no secret-like values. |
| `allowedRoles` | string[] | `[]` | Unique, non-empty strings. Declarative input only. |
| `mcpServers` | string[] | `[]` | Unique ids; each MUST reference `mastra.mcpServers[].id` (cross-field). Tools are namespaced `${serverId}_${toolName}`. |
| `a2aPeers` | `A2APeer[]` | `[]` | Peer ids unique within the agent. |
| `telegram` | `TelegramBinding` | — | Optional. When present, the gateway starts a bot for this agent. |

## Entity: TelegramBinding

| Field | Type | Rules |
|-------|------|-------|
| `botToken` | string | Required, `<bot_id>:<secret>` form, no whitespace. MUST be a `${VAR}` reference in the document (validated before interpolation) and unique across agents. |

**Effect**: every agent declaring a binding gets its own Telegram bot; its messages are routed to
that agent (`agentId` = the agent `id`). At least one binding is required for the gateway to start.

## Entity: McpServer

Discriminated on `transport`.

**stdio**

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `id` | string | — | Required, slug. Unique in the catalog. |
| `transport` | `"stdio"` | — | Required literal. |
| `command` | string | — | Required executable; MUST NOT contain whitespace (arguments belong in `args`). |
| `args` | string[] | `[]` | Arguments passed to the command. |
| `env` | Record<string,string> | `{}` | Secret-like keys MUST contain a `${VAR}` reference (validated before interpolation). |
| `cwd` | string | — | Optional working directory. |

**http-sse**

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `id` | string | — | Required, slug. Unique in the catalog. |
| `transport` | `"http-sse"` | — | Required literal. |
| `url` | URL string | — | Required, `http(s)`. Streamable HTTP with SSE fallback. |
| `headers` | Record<string,string> | `{}` | Secret-like keys MUST contain a `${VAR}` reference; values are also forwarded to the SSE fallback. |

## Entity: A2APeer

| Field | Type | Rules |
|-------|------|-------|
| `id` | string | Required, slug. Unique within its agent. |
| `agentCardUrl` | URL string | Required, `http(s)`. Signature verification remains runtime code. |

## Entity: ConfigSource (load metadata)

| Field | Type | Rules |
|-------|------|-------|
| `path` | string | Resolved document path; empty when defaults used. |
| `usedDefaults` | boolean | True when no document was found at a default path. |
| `interpolations` | string[] | Names of referenced environment variables (never values). |

## Entity: ValidationIssue

| Field | Type | Rules |
|-------|------|-------|
| `path` | string | Dotted/indexed path (e.g. `mastra.agents[1].model`). |
| `message` | string | Human-readable reason. MUST NOT contain a field value. |

## Load state machine

```text
resolvePath --explicit missing--> REJECTED(missing path)
resolvePath --default missing--> DEFAULTS(usedDefaults=true)
resolvePath --found--> parse
parse --invalid YAML--> REJECTED(parse error with position)
parse --> interpolate
interpolate --missing env var--> REJECTED(missing variable name)
interpolate --> validate(strict)
validate --issues--> REJECTED(ordered issues)
validate --ok--> FREEZE --> CONFIG
```

**Invariants**:
- `version` is always `1` for this schema.
- `defaultAgent ∈ agents[].id`.
- `agents[].id` are unique.
- When `gateway.ocr.enabled` is true, `gateway.ocr.endpoint` is present and a valid URL.
- The returned object is deeply frozen; mutation attempts do not affect the validated view.
- No field may hold a secret value; only environment-variable placeholders appear in the source.

## Relationships

```text
SystemConfig 1 ──1 GatewaySettings 1 ──1 OcrSettings
SystemConfig 1 ──1 AgentPlatformSettings 1 ──< AgentDefinition 1 ──< A2APeer
SystemConfig ──produced by── loadSystemConfig(ConfigSource) ──> CONFIG | SystemConfigError
SystemConfigError 1 ──< ValidationIssue
```
