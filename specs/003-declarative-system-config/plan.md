# Implementation Plan: Declarative System Configuration

**Branch**: `003-declarative-system-config` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-declarative-system-config/spec.md`

## Summary

Introduce a single declarative configuration document (`config/system.yaml`, with root
`config.yaml` as a legacy fallback) validated by a shared, versioned Zod schema in
`packages/shared`. Both services load the same read-only validated view at startup:

- **Telegram gateway** reads operational parameters (debounce, history depth, OCR activation).
- **Mastra server** instantiates exactly the agents declared in the document (identity, model,
  roles, integration identifiers, A2A peers).

Secrets and imperative/security logic stay in code or `.env`. Environment interpolation `${VAR}`
resolves at load time. Invalid documents fail fast with field-level errors that never leak values.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Node.js 22+, pnpm 10 workspace.

**Primary Dependencies**: `yaml` (structured document parsing, anchor/alias safe), `zod` (schema +
cross-field validation), `pino` (warnings/errors), existing `@mastra/core`, grammY gateway.

**Storage**: Filesystem only (the configuration document). No database.

**Testing**: Vitest — unit tests for schema/validation/interpolation/path resolution, contract tests
for the documented example document, integration tests for gateway/mastra consumers.

**Target Platform**: Linux containers (Docker Compose) and local dev.

**Project Type**: pnpm monorepo — shared library consumed by two Node services.

**Performance Goals**: Configuration load + validation < 50 ms for typical documents; no impact on
request latency (loaded once at startup).

**Constraints**: Fail-fast at startup; strict schema (unknown keys rejected); no secrets in the
document; read-only view; no hot-reload; path confined to the repository unless explicitly allowed.

**Scale/Scope**: Single document; tens of agents; hundreds of settings.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment | Evidence / Mitigation |
|-----------|------------|-----------------------|
| I. Protocol-First Decoupling | **PASS** | The gateway keeps consuming only the AG-UI contract; configuration only supplies transport/UI parameters. No agent SDK enters the gateway. |
| II. End-to-End Identity & Zero-Trust | **PASS** | `allowedRoles` are declarative **inputs**; role enforcement, JWT propagation and agent-card verification remain imperative code. Secrets stay in env. |
| III. Progressive Chat Observability | **PASS** | Debounce/history parameters come from config with validated bounds; tracing is unchanged. |
| IV. Human-in-the-Loop Integrity | **PASS** | HITL logic and callbacks remain code-driven; not configurable. |
| V. Mastra-Centric Orchestration | **PASS** | The Mastra server remains the hub and instantiates agents declared in config; no alternative orchestration engine. |
| VI. Auditable Run Traces | **PASS** | Unchanged. Validation warnings/errors are logged without secret values. |
| Tech constraints | **PASS** | Strict TS + Zod (no `any`), pnpm workspace, single Vitest runner, Docker/Compose unaffected. |

**Gate result: PASS** — no unjustified violations.

## Project Structure

### Documentation (this feature)

```text
specs/003-declarative-system-config/
├── plan.md
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── system-config.schema.json
│   ├── system-config.example.yaml
│   └── loader-api.md
└── tasks.md             # Phase 2 (/speckit-tasks — NOT created here)
```

### Source Code (repository root)

```text
config/
└── system.yaml                       # default declarative document (NEW)

packages/shared/
├── src/config/
│   ├── schema.ts                     # versioned Zod schema + cross-field checks (NEW)
│   ├── interpolation.ts              # ${VAR} resolution (NEW)
│   ├── loader.ts                     # path resolution + parse + validate + freeze (NEW)
│   ├── defaults.ts                   # documented built-in defaults (NEW)
│   └── index.ts                      # public API (loadSystemConfig, types) (NEW)
├── tests/config/
│   ├── schema.spec.ts
│   ├── interpolation.spec.ts
│   └── loader.spec.ts
└── package.json                      # add `yaml`, `@types` if needed

apps/telegram-gateway/
├── src/config/env.ts                 # merge secrets env + system config (EDIT)
└── tests/unit/system-config.spec.ts  # gateway consumes validated view (NEW)

apps/mastra-server/
├── src/main.ts                       # instantiate declared agents (EDIT)
├── src/agents/factory.ts             # build Agent from AgentDefinition (NEW)
└── tests/unit/agent-factory.spec.ts  # declared agents only (NEW)

.env.agui.example                     # add SYSTEM_CONFIG_PATH (EDIT)
README.md                             # document config document + secrets separation (EDIT)
```

**Structure Decision**: The loader lives in `packages/shared` so both services consume one schema
and one validated view. Services only read the returned frozen object; secret-bearing environment
values are read separately by each service.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Declarative `allowedRoles` / A2A peer declarations | The spec requires agents and their roles/peers to be declared without code changes. | Hardcoding agents in TypeScript contradicts FR-006/FR-012 and US1. Enforcement remains code, so no security regression. |

## Phase 0: Outline & Research

Decisions recorded in [research.md](./research.md):

- Parser: `yaml` (eemeli) — TS types, safe anchors/aliases, preserves structure.
- Schema: versioned Zod object with `.strict()` at every level; cross-field refinements.
- Interpolation: `${VAR}` (and `$${VAR}` escape) resolved before parsing? No — after parsing values,
  string-only substitution on the loaded tree to avoid YAML injection; fail on missing var.
- Read-only: deep-freeze validated result (`Object.freeze` recursively).
- Path resolution: `SYSTEM_CONFIG_PATH` override; default `config/system.yaml` then `config.yaml`;
  absolute path must stay under repo root unless `SYSTEM_CONFIG_ALLOW_OUTSIDE=true`.
- Error format: ordered list `{ path, message }`, never values; Zod issue paths joined.
- Defaults: documented in `defaults.ts`, applied by Zod `.default()`; invalid explicit values still fail.
- No hot-reload; restart required.

## Phase 1: Design & Contracts

- [data-model.md](./data-model.md) — `SystemConfig`, `GatewaySettings`, `OcrSettings`,
  `AgentPlatformSettings`, `AgentDefinition`, `A2APeer`, `ConfigSource`, `ValidationReport`.
- [contracts/system-config.schema.json](./contracts/system-config.schema.json) — JSON Schema of the
  accepted document.
- [contracts/system-config.example.yaml](./contracts/system-config.example.yaml) — canonical example.
- [contracts/loader-api.md](./contracts/loader-api.md) — `loadSystemConfig()` API and error contract.
- [quickstart.md](./quickstart.md) — runnable validation scenarios.

## Post-Design Constitution Re-Check

| Principle | Post-design result |
|-----------|--------------------|
| I. Protocol-First | **PASS** — config feeds transport parameters only. |
| II. Zero-Trust | **PASS** — roles declared, enforcement and signature verification in code; secrets env-only. |
| III. Observability | **PASS** — validated bounds for debounce/history. |
| IV. HITL | **PASS** — not configurable. |
| V. Mastra-centric | **PASS** — agent factory still uses Mastra. |
| VI. Auditable traces | **PASS** — no change; errors logged without values. |
| Tech constraints | **PASS** — Zod strict, single runner, pnpm. |

**Post-design gate result: PASS.**
