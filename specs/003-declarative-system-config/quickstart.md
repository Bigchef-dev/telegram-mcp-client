# Quickstart — Validating 003-declarative-system-config

Runnable validation guide. See [data-model.md](./data-model.md) and
[contracts/loader-api.md](./contracts/loader-api.md) for details.

## Prerequisites

- Node.js 22+, pnpm 10.
- The `packages/shared` dependency `yaml` installed (`pnpm install`).
- A repository checkout; optional `.env` for secret values.

## 1. Load the canonical example

```bash
# Use the documented example as the active document
cp specs/003-declarative-system-config/contracts/system-config.example.yaml config/system.yaml
pnpm run typecheck
```

**Expected**: the example is accepted by the schema (contract test) and both services start using it.

## 2. Agent declared without code change (US1 / SC-001)

1. Add a third agent to `config/system.yaml` under `mastra.agents` with a unique `id`, `name` and
   `model`.
2. Restart `pnpm run start:mastra` and `pnpm run start:gateway`.
3. Query the exposed agents (`GET /agents` on the Mastra server).

**Expected**: the new agent is exposed; no source-code change; the default agent still resolves.

### 2b. Agent prompt declared in the document (US1 / SC-008)

1. Edit `mastra.agents[].instructions` for an agent in `config/system.yaml`.
2. Restart the services and converse with that agent.

**Expected**: the agent follows the new instructions; no source-code change; omitting `instructions`
falls back to the documented default prompt.

## 3. Fail-fast validation (US2 / SC-002, SC-003)

Try each document in turn and restart a service:

| Broken document | Expected |
|-----------------|----------|
| Remove `mastra.defaultAgent` | startup refused, error names `mastra.defaultAgent` |
| Set `gateway.debounceMs: "fast"` | startup refused, error names `gateway.debounceMs` |
| Add `gateway.unknownKey: true` | startup refused, error names `gateway.unknownKey` |
| Set `defaultAgent` to an undeclared id | startup refused, cross-reference error |
| Duplicate two agent `id`s | startup refused, duplicate id reported |
| Reference an undeclared `mcpServers` id from an agent | startup refused, cross-reference error |
| Declare `Authorization: "Bearer abc"` in an MCP server | startup refused, secret must use `${VAR}` |

**Expected**: every case stops before serving requests; the error lists all offending fields.

## 4. Environment interpolation and secrets (US3 / SC-004, SC-007)

1. Set `OCR_ENDPOINT` in the environment and use `endpoint: "${OCR_ENDPOINT}"` in the document.
2. Start the gateway.

**Expected**: the value resolves at load time; the document still contains only the placeholder.

3. Unset `OCR_ENDPOINT` and restart with OCR enabled.

**Expected**: startup refused, error names `OCR_ENDPOINT`, and no value is printed.

4. Scan the document and validation output for secret values.

**Expected**: zero matches (SC-004).

## 4a. Bind Telegram bots to agents (env → yaml → telegram)

1. Give an agent a bot token reference:

   ```yaml
   mastra:
     agents:
       - id: "calendar"
         name: "Calendrier Suivi"
         model: "mistral/mistral-medium-latest"
         telegram:
           botToken: "${TELEGRAM_BOT_TOKEN}"
   ```

2. Export `TELEGRAM_BOT_TOKEN` and start the gateway.

**Expected**: one bot is started per declaring agent, each routing to its own agent; the startup log
names the bound agent. Writing the token literally in the document is refused, and binding the same
token to two agents is refused. With no binding at all the gateway refuses to start
(`No Telegram bot is configured`).

## 4b. Declare and use MCP servers (stdio and HTTP-SSE)

1. Add a catalog under `mastra.mcpServers` (secret-bearing values use `${VAR}`):

   ```yaml
   mastra:
     mcpServers:
       - id: "docs-mcp"
         transport: "http-sse"
         url: "http://docs-mcp:7001/sse"
         headers:
           Authorization: "Bearer ${DOCS_MCP_TOKEN}"
       - id: "docker-mcp"
         transport: "stdio"
         command: "docker"
         args: ["run", "-i", "--rm", "mcp/docker"]
         env:
           DOCKER_HOST: "${DOCKER_HOST}"
   ```

2. Reference the ids from an agent (`mcpServers: ["docs-mcp"]`) and restart the Mastra server.

**Expected**: startup connects to each declared server, tools are exposed to the referencing agent
only (namespaced `docs-mcp_<tool>`), and shutdown disconnects the clients. If a declared server fails
to start, the Mastra server logs `MCP servers unavailable; continuing without MCP tools` and still
serves requests (degraded, no MCP tools). `command` is the executable only: put arguments in `args`.

3. Remove the catalog or leave it empty.

**Expected**: no MCP connection is attempted and agents expose only the built-in Telegram tools.

## 4c. Current date sent as run context

1. Set `gateway.timezone` (default `Europe/Paris`) in `config/system.yaml`.
2. Send a message such as « demain 18h » and inspect the AG-UI `/run` body.

**Expected**: the request carries `context: [{ description: "current_datetime", value: "<ISO 8601> (<zone> : <local date>)" }]`,
and the Mastra server prefixes it to the user prompt, so the agent resolves relative dates without guessing.
An invalid IANA zone is refused at startup.

## 5. Defaults and read-only view (US4 / SC-005, SC-006)

1. Remove optional settings (`debounceMs`, `maxHistoryMessages`, `allowedRoles`, `mcpServers`
   catalog and references, `a2aPeers`) and restart.

**Expected**: documented defaults apply; startup succeeds; both services report the same effective
values.

2. Attempt to mutate the returned configuration object in either service.

**Expected**: mutation has no effect on the shared validated view.

## 6. Path handling

| Setup | Expected |
|-------|----------|
| No `SYSTEM_CONFIG_PATH`, no config file | built-in defaults + warning |
| `SYSTEM_CONFIG_PATH=/does/not/exist` | startup refused (missing explicit path) |
| `SYSTEM_CONFIG_PATH` pointing outside the repo | refused unless `SYSTEM_CONFIG_ALLOW_OUTSIDE=true` |

## Done when

- §1–§6 behave as described, unit/contract tests pass, and `pnpm run typecheck && pnpm run test`
  are green.
