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

**Expected**: every case stops before serving requests; the error lists all offending fields.

## 4. Environment interpolation and secrets (US3 / SC-004, SC-007)

1. Set `OCR_ENDPOINT` in the environment and use `endpoint: "${OCR_ENDPOINT}"` in the document.
2. Start the gateway.

**Expected**: the value resolves at load time; the document still contains only the placeholder.

3. Unset `OCR_ENDPOINT` and restart with OCR enabled.

**Expected**: startup refused, error names `OCR_ENDPOINT`, and no value is printed.

4. Scan the document and validation output for secret values.

**Expected**: zero matches (SC-004).

## 5. Defaults and read-only view (US4 / SC-005, SC-006)

1. Remove optional settings (`debounceMs`, `maxHistoryMessages`, `allowedRoles`, `mcpServers`,
   `a2aPeers`) and restart.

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
