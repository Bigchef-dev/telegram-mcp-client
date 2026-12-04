# Research — 003-declarative-system-config

Format: **Decision / Rationale / Alternatives considered**.

## R1. Document format and parser

**Decision**: Use a human-readable structured document (YAML) parsed with the `yaml` package
(eemeli), added to `packages/shared`.

**Rationale**: YAML is the operator-friendly format chosen in the feature input; `yaml` ships
TypeScript types, handles anchors/aliases safely and gives precise parse errors with line info. It
avoids the security pitfalls of the deprecated `js-yaml` default schema choices.

**Alternatives considered**: `js-yaml` (fine but older API, load-schema security to configure);
JSON (no comments, less operator-friendly); TOML (no nested arrays of objects ergonomics).

## R2. Validation library and strictness

**Decision**: One versioned Zod schema in `packages/shared/src/config/schema.ts`. Every object uses
`.strict()` so unknown keys are rejected. Cross-field checks use `.superRefine` (unique agent ids,
`defaultAgent` must exist, OCR endpoint required when enabled).

**Rationale**: Matches the constitution's "strict schemas (Zod) without `any`" and FR-002/003/004/006.

**Alternatives considered**: Hand-written validators (error-prone, no type inference); JSON Schema
validation only (no inferred TS types). JSON Schema is still published as an external contract.

## R3. Environment interpolation

**Decision**: After parsing, walk string values and replace `${VAR}` with `process.env.VAR`; support
`$${VAR}` as a literal escape. An unset referenced variable fails validation with the variable name.
Do not interpolate inside keys. Interpolation happens on parsed values (never on raw text) so
environment values cannot inject YAML structure.

**Rationale**: FR-008/009 and US3: secrets/URLs come from the environment, are never written in the
document, and cannot alter document structure. Error messages name the variable, never its value.

**Alternatives considered**: Interpolating raw text before parsing (injection risk); dotenv-style
`${VAR:-default}` (extra surface; can be added later without breaking mechanics).

## R4. Configuration source resolution

**Decision**: Resolution order: `SYSTEM_CONFIG_PATH` (explicit) → `config/system.yaml` →
`config.yaml` → built-in defaults. An explicit path that does not exist is an error; absence of the
default paths starts with defaults + a warning. Resolved path must live under the repository root
unless `SYSTEM_CONFIG_ALLOW_OUTSIDE=true`.

**Rationale**: FR-001/FR-013 and edge cases; supports the legacy root file during migration while
keeping a predictable default and preventing path traversal.

**Alternatives considered**: Always require the file (breaks local dev and US4 backward
compatibility); allow arbitrary paths (path traversal risk).

## R5. Read-only shared view

**Decision**: `loadSystemConfig()` returns a deeply frozen typed object. Both services import it from
`packages/shared`; neither can mutate it. Load once at startup.

**Rationale**: FR-011 and SC-005 (identical view). Freezing prevents accidental cross-module
mutation. No hot-reload keeps behavior deterministic (assumption in spec).

**Alternatives considered**: Mutable singleton (risk of divergence); reload on file change (out of
scope, adds watchers and race conditions).

## R6. Error reporting

**Decision**: Throw a `SystemConfigError` carrying an ordered `ValidationIssue[]` of
`{ path: string; message: string }`. Never include field values (which may be interpolated secrets).
Log/print a multi-line, field-path-ordered summary.

**Rationale**: FR-003/FR-015 and SC-002/SC-004; operators get actionable errors without leaks.

**Alternatives considered**: Raw Zod error dump (noisy, may echo values); first-error-only (poor UX).

## R7. Secret / imperative separation

**Decision**: The document schema has no secret-bearing fields. Secrets are read by each service from
`process.env` and passed where needed. Tool implementations, middleware, agent-card signature
verification, rendering/SSE remain code.

**Rationale**: FR-009/FR-010 + constitution (Zero-Trust, Protocol-First). Declarative `allowedRoles`
are inputs; enforcement stays code.

**Alternatives considered**: Allowing secret fields with vault references (out of scope, larger
security surface).

## R8. Versioning and extensibility

**Decision**: Document carries a `version` integer (starts at `1`). Adding optional fields keeps the
version; breaking changes bump it and require a documented migration. Defaults live in
`defaults.ts` and are applied by the schema.

**Rationale**: FR-014 and US4; lets future features (roles, MCP, A2A) extend the same schema without
touching loader mechanics.

**Alternatives considered**: Semantic version strings (fine but heavier for a config file); no
version (cannot detect breaking changes).

## R9. Consumer integration

**Decision**: The gateway merges the validated `gateway` section with env-only secrets into its
existing `AppConfig`. The Mastra server builds agents via an `agentFactory` that maps each
`AgentDefinition` to an `Agent` (model, instructions, tools) and exposes only declared agents.

**Rationale**: FR-005/006/012; reuses existing `AppConfig` and `createPollAgent` patterns.

**Alternatives considered**: Passing the whole document to both services (leaks gateway settings into
the agent server and vice versa); duplicating parsing per service (divergence risk).

## R10. Tests

**Decision**: Vitest unit tests (schema valid/invalid, unknown keys, cross-field, interpolation,
path resolution, freeze) + a contract test that the published example document validates + consumer
tests (gateway reads values, agent factory exposes only declared agents).

**Rationale**: Constitution "Quality & Tests" rule requires unit/contract tests for code tasks.

**Alternatives considered**: Snapshot-only tests (brittle, low signal).
