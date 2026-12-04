# Contract — Configuration Loader API

**Feature**: 003-declarative-system-config
**Schema**: [system-config.schema.json](./system-config.schema.json)
**Model**: [data-model.md](../data-model.md)

## Public API (`packages/shared/src/config`)

```ts
interface ConfigSource {
  path: string;              // resolved path, '' when defaults used
  usedDefaults: boolean;
  interpolations: string[];  // referenced env var names (never values)
}

interface ValidationIssue {
  path: string;              // e.g. "mastra.agents[1].model"
  message: string;           // reason, never a field value
}

interface LoadOptions {
  /** Explicit path override (defaults to SYSTEM_CONFIG_PATH / config/system.yaml / config.yaml). */
  path?: string;
  /** Repository root used to confine the resolved path. Defaults to process.cwd(). */
  repoRoot?: string;
  /** Environment used for ${VAR} resolution. Defaults to process.env. */
  env?: Record<string, string | undefined>;
}

interface LoadResult {
  config: Readonly<SystemConfig>;
  source: ConfigSource;
}

function loadSystemConfig(options?: LoadOptions): LoadResult;

class SystemConfigError extends Error {
  readonly issues: ValidationIssue[];
  readonly source: ConfigSource;
}
```

## Semantics

1. **Path resolution** (`R4`): explicit `options.path` → `SYSTEM_CONFIG_PATH` → `config/system.yaml`
   → `config.yaml`. Missing explicit path ⇒ `SystemConfigError`. Missing default paths ⇒ built-in
   defaults with `usedDefaults=true` and a warning.
2. **Confinement**: an absolute resolved path outside `repoRoot` is rejected unless
   `SYSTEM_CONFIG_ALLOW_OUTSIDE=true`.
3. **Parsing**: invalid structured document ⇒ `SystemConfigError` with the parse message.
4. **Interpolation**: `${VAR}` in string values is replaced from `env`; `$${VAR}` yields a literal.
   Missing variable ⇒ `SystemConfigError` naming the variable (never its value).
5. **Validation**: strict schema (unknown keys rejected) + cross-field checks. All issues are
   collected and ordered by path; `SystemConfigError.issues` exposes them.
6. **Result**: `config` is deeply frozen; attempts to mutate it have no effect and throw in strict
   mode. `source.interpolations` lists variable names only.
7. **No hot-reload**: the loader is called once at startup; consumers read the same object.

## Error output example

```text
Invalid system configuration (config/system.yaml):
- gateway.ocr.endpoint: required when OCR is enabled
- mastra.agents[1].id: invalid slug
- mastra.defaultAgent: references unknown agent "assistant"
```

## Test obligations

- Unit: each schema constraint, unknown key, cross-field rule, interpolation (incl. missing var and
  `$${VAR}` escape), path resolution/confinement, deep-freeze.
- Contract: [system-config.example.yaml](./system-config.example.yaml) validates successfully.
- Consumer: gateway maps `gateway.*` into `AppConfig`; Mastra agent factory exposes only declared ids.
