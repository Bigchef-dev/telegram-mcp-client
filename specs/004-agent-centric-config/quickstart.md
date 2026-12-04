# Quickstart — validating 004-agent-centric-config

Runnable scenarios proving the feature end-to-end. Each maps to the spec's success criteria. The
contracts are in [contracts/](./contracts) and the entities in [data-model.md](./data-model.md).

## Prerequisites

```bash
pnpm install
cp .env.example .env.local            # never commit real secrets
# Required for the full stack:
#   TELEGRAM_BOT_TOKEN, TELEGRAM_CALENDAR_BOT_TOKEN
#   INTERNAL_JWT_SECRET (>=32 random chars)
#   CALDAV_* / MCP_DOCS_URL / MCP_DOCS_TOKEN
#   A2A_CODE_AGENT_PUBKEY / A2A_RESEAU_PUBKEY  (PEM or JWK public keys)
docker compose up -d agui-redis ocr
SYSTEM_CONFIG_PATH=specs/004-agent-centric-config/contracts/system-config.example.yaml \
  pnpm start:mastra
SYSTEM_CONFIG_PATH=specs/004-agent-centric-config/contracts/system-config.example.yaml \
  pnpm start:gateway
```

Unit and contract checks (fast, no external services):

```bash
pnpm vitest run packages/shared/tests/config packages/shared/tests/access \
  packages/shared/tests/auth packages/shared/tests/a2a packages/shared/tests/hitl
pnpm vitest run apps/mastra-server/tests apps/telegram-gateway/tests
pnpm run quality            # lint + typecheck + test + audit
```

## Scenario 1 — Pre-extension documents still work (SC-010)

```bash
git show 003-declarative-system-config:config/system.yaml > /tmp/legacy.yaml || cp config/system.yaml /tmp/legacy.yaml
SYSTEM_CONFIG_PATH=/tmp/legacy.yaml pnpm start:mastra     # starts, no new fields required
SYSTEM_CONFIG_PATH=/tmp/legacy.yaml pnpm start:gateway    # starts on the per-agent bots
```

Expected: both services start; no token is issued (no `gateway.auth`), legacy role behaviour applies.

## Scenario 2 — Invalid or inconsistent documents fail fast (SC-002, SC-003)

For each mutation of the example document, startup must exit non-zero and print **one** report naming
every offending path:

| Mutation | Expected path in the report |
|----------|-----------------------------|
| `assistant-general.subAgents: ["ghost"]` | `mastra.agents[1].subAgents[0]` |
| `code-assistant` also declares `model` | `mastra.agents[3].model` |
| `developer.allowedAgents: ["*", "calendar"]` | `accessControl.roles.developer.allowedAgents` |
| `users."987654321".roles: ["nobody"]` | `accessControl.users.987654321.roles[0]` |
| `users.alice: {...}` | `accessControl.users.alice` |
| `gateway.auth` removed while `accessControl` stays | `gateway.auth` |
| duplicate YAML key `defaultAgent` twice | `document` |
| `agent-ops.subAgents: ["agent-ops"]` | `mastra.agents[2].subAgents[0]` |

```bash
SYSTEM_CONFIG_PATH=/tmp/broken.yaml pnpm start:mastra; echo "exit=$?"   # expect exit=1
```

## Scenario 3 — No secret escapes the document (SC-004)

```bash
grep -nE 'sk-[A-Za-z0-9]{16,}|Bearer [A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]+\.' \
  specs/004-agent-centric-config/contracts/system-config.example.yaml   # expect no match
# A literal token in the document is rejected at startup:
sed 's|botToken: "${TELEGRAM_BOT_TOKEN}"|botToken: "123:AAsecret"|' \
  specs/004-agent-centric-config/contracts/system-config.example.yaml > /tmp/leak.yaml
SYSTEM_CONFIG_PATH=/tmp/leak.yaml pnpm start:mastra 2>&1 | grep -c 'gateway.botToken'  # expect >=1
```

Unset `INTERNAL_JWT_SECRET` before startup and confirm the error names the variable, never a value.

## Scenario 4 — Roles decide what each user reaches (SC-006, SC-007)

With the example document running, message the default bot as:

| Telegram id | Role | Expected |
|-------------|------|----------|
| 987654321 | developer | `/agents` lists assistant-general, agent-ops, code-assistant |
| 123456789 | admin | every agent listed |
| unmapped | viewer (default) | only calendar and assistant-general |
| unmapped with `defaultRoles: []` | none | generic refusal, no agent name |
| 987654321 asks for `calendar` | developer | generic refusal (not granted) |
| 987654321 asks for a non-existent agent | — | the **same** generic refusal |

## Scenario 5 — Default bot and dedicated bot (SC-008)

1. Message the default bot as developer → `assistant-general` (platform default) answers.
2. Send `/agents` → choose `agent-ops` → the next message is handled by `agent-ops`.
3. Message the calendar bot (`TELEGRAM_CALENDAR_BOT_TOKEN`) → always routed to `calendar`; a viewer
   is accepted, an unmapped user with empty defaults is refused.
4. Set `gateway.botToken` equal to `TELEGRAM_CALENDAR_BOT_TOKEN` → startup fails naming both paths.

## Scenario 6 — Human validation for MCP tools (SC-009)

Ask `calendar` to delete an event. Expected: a Telegram message with Approve/Reject buttons appears
**before** the tool runs; the run stays open; approving executes the tool and finishes the turn;
rejecting reports the refusal to the model. Clicking as a different user answers "not authorised".
Waiting past `hitlTtlSeconds` edits the message to "expired" and denies the call.

## Scenario 7 — A2A delegation with a signed card

Start the fake A2A server (`apps/mastra-server/tests/helpers/fake-a2a.ts`, added during
implementation), sign its card with the key in `A2A_CODE_AGENT_PUBKEY`, then ask `assistant-general`
to use `code-assistant`.

- Valid signature → delegation runs; tokens appear in `RunTrace.a2a`.
- Corrupted signature or a card without `signatures` → delegation refused (`unverified-card`), no HTTP
  call to the remote agent, run continues with an error result.
- Remote returns `input-required` → Telegram confirmation appears; approving continues the task with
  `taskId`; trace records state `completed`.

## Scenario 8 — Degraded startup (SC-012)

```bash
docker compose stop ocr
SYSTEM_CONFIG_PATH=... pnpm start:mastra    # starts; logs caldav/docs unavailable
```

Stop the fake A2A server and confirm `assistant-general` still runs; only the delegation tool fails
with `a2a-unreachable`.

## Scenario 9 — Identity token integrity

- Forge a token with another `sub` and post it to `/hitl` → `403`.
- Use a token older than `jwtTtlSeconds` → `401`; the gateway re-signs per run, so users are unaffected.
- Inspect logs and `/inspect <trace_id>`: no token, key or card content appears (SC-004).

## Scenario 10 — Multi-bot migration note

Existing documents that declare inline `a2aPeers` without `verifyKeyEnv` still start, but delegation
to those peers is refused (fail closed) with a startup warning. Add `verifyKeyEnv` to enable them.
