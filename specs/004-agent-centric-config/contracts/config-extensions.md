# Contract — Configuration Extensions (version 1)

**Feature**: 004-agent-centric-config
**Base schema**: [003 system-config.schema.json](../../003-declarative-system-config/contracts/system-config.schema.json)
**Model**: [data-model.md](../data-model.md)

The document keeps `version: 1`. All fields below are optional unless marked **required**; unknown
keys remain rejected at every level.

## Field contract

```text
gateway:
  botToken?: string                 # ${VAR} reference only
  hitlTtlSeconds?: integer          # 30..86400, default 3600
  auth?:                            # required when accessControl is present
    jwtSecret: string               # ${VAR} reference only          [required]
    jwtTtlSeconds?: integer         # 30..3600, default 300
    defaultRoles?: string[]         # default []; [] denies unmapped users

accessControl?:
  roles:                            # required, min 1 entry
    <roleName>:                     # ^[a-z0-9][a-z0-9_-]{0,63}$
      allowedAgents: string[]       # declared agent ids, or ["*"] as sole entry
      allowedMcpServers: string[]   # declared integration ids, or ["*"] as sole entry
  users?:                           # optional static mapping
    "<telegramUserId>":             # ^[0-9]{1,20}$
      username?: string             # informational, <=64 chars
      roles: string[]               # declared role names, min 1, unique

mastra:
  agents[]:
    type?: "mastra-local" | "a2a-remote"   # default "mastra-local"
    subAgents?: string[]                   # local agents only; declared agent ids; acyclic
    hitlTools?: string[]                   # local agents only; fixed catalogue
    # when type = "a2a-remote":
    agentCardUrl: string                   # http(s) URL                   [required]
    verifyKeyEnv: string                   # env var NAME holding the key  [required]
    timeoutMs?: integer                    # 1000..120000, default 30000
    propagateUserJwt?: boolean             # default false
    authStrategy?: "propagate-jwt" | "service"  # default "service"
  a2aPeers[]:                              # inline peers (backward-compatible)
    verifyKeyEnv?: string                  # optional; absent => delegation refused
    timeoutMs?: integer                    # default 30000
    propagateUserJwt?: boolean             # default false
  mcpServers[]:
    forwardUserJwt?: boolean               # default false
    requireApprovalTools?: string[]        # bare tool names of this server
```

## Validation rules (all failures are startup errors)

| Rule | Error path example |
|------|--------------------|
| Agent `type` discriminates required fields (remote ⇒ no model/instructions/mcpServers/subAgents/hitlTools/telegram) | `mastra.agents[1].model` |
| `subAgents` targets exist, exclude self, and form a DAG | `mastra.agents[0].subAgents[2]` |
| Inline peer ids do not collide with catalogue agent ids | `mastra.agents[0].a2aPeers[0].id` |
| `hitlTools` ⊆ `["telegram_confirm_action","telegram_select_option"]` | `mastra.agents[2].hitlTools[0]` |
| Role grants reference declared agents/integrations; `"*"` only as sole entry | `accessControl.roles.developer.allowedAgents[1]` |
| User roles and `auth.defaultRoles` reference declared roles | `accessControl.users.123456789.roles[0]` |
| User keys are digit-only Telegram ids | `accessControl.users.alice` |
| `gateway.botToken` and `agents[].telegram.botToken` are unique overall and `${VAR}` references | `gateway.botToken` |
| `gateway.auth.jwtSecret` is a `${VAR}` reference | `gateway.auth.jwtSecret` |
| `verifyKeyEnv` names an environment variable that is set | `env.A2A_CODE_AGENT_PUBKEY` |
| `accessControl` present ⇒ `gateway.auth` present | `gateway.auth` |
| Duplicate YAML keys are reported, not silently coalesced | `document` |
| Document contains no secret-shaped literal outside reference slots | `mastra.agents[0].instructions` |

All issues are aggregated, ordered by path, and never contain values.

## Minimal compatible document

A document written for feature 003 validates unchanged: no `type`, no `accessControl`, no `auth`, no
new integration fields. Behaviour is the legacy one (per-agent `allowedRoles`, no token).

## Example

See [system-config.example.yaml](./system-config.example.yaml).
