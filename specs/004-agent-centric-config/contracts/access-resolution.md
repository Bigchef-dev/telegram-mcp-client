# Contract — Access Resolution

**Feature**: 004-agent-centric-config
**Module**: `packages/shared/src/access`

Pure functions; no I/O. Both services call them so the decision is identical everywhere.

```ts
export interface AccessDecision {
  roles: string[];
  allowedAgents: ReadonlySet<string>;
  allowedServers: ReadonlySet<string>;
  denied: boolean;
}

export function resolveAccess(config: SystemConfig, userId: string): AccessDecision;
export function canUseAgent(config: SystemConfig, decision: AccessDecision, agentId: string): boolean;
export function effectiveServers(
  config: SystemConfig,
  decision: AccessDecision,
  agentId: string,
): string[];                                  // agent.mcpServers ∩ decision.allowedServers
export function exposedHitlTools(
  config: SystemConfig,
  agentId: string,
): string[];                                  // declared hitlTools, catalogue-validated
```

## Algorithm

1. **Roles**: `accessControl.users[userId]?.roles` when `accessControl` exists; otherwise
   `auth.defaultRoles`; otherwise `[]`. Roles are de-duplicated, order preserved.
2. **Denied**: `true` when the role list is empty, or when no role grants any agent.
3. **Agent grants**: union of `roles[*].allowedAgents`; `"*"` expands to every declared agent id.
   With no `accessControl`, every declared agent is a candidate.
4. **Server grants**: union of `roles[*].allowedMcpServers`; `"*"` expands to every integration id.
   With no `accessControl`, every declared integration is a candidate.
5. **Agent decision**: an agent is usable when it is in the agent grants **and**, if
   `agent.allowedRoles` is non-empty, at least one of the user's roles is listed there
   (intersection, least privilege).
6. **Remote agents** follow the same rule; a delegation tool is offered only for targets the owner
   agent declares, and the run itself is already access-checked.

## Guarantees

- Deterministic and side-effect free; same inputs ⇒ same decision in both services.
- Never reveals undeclared ids: unknown ids resolve to "denied", never to an error at request time
  (unknown ids are rejected at startup instead).
- The set returned for a denied user is empty; callers must reply with the generic refusal
  (no agent or integration names).

## Examples

| Document | User | Result |
|----------|------|--------|
| roles: admin `["*"]`, developer `["orchestrator","code-assistant"]`, viewer `["orchestrator"]` | mapped to `developer` | agents: orchestrator, code-assistant |
| same, unmapped user, `defaultRoles: ["viewer"]` | unknown id | agents: orchestrator |
| same, unmapped user, `defaultRoles: []` | unknown id | `denied=true` |
| agent also declares `allowedRoles: ["admin"]` | `developer` | agent denied |
| no `accessControl` | anyone | every declared agent (legacy) |
