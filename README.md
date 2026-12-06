# Telegram MCP Client

Un client Telegram pour les opérations Model Context Protocol (MCP) construit avec NestJS.

## Prérequis

- Node.js (version 18 ou supérieure)
- pnpm
- Un bot Telegram (token obtenu via @BotFather)

## Installation

1. Clonez le repository :
```bash
git clone <repository-url>
cd telegram-mcp-client
```

2. Installez les dépendances :
```bash
pnpm install
```

3. Configurez les variables d'environnement :
```bash
cp .env.example .env
```

4. Éditez le fichier `.env` et ajoutez votre token de bot Telegram :
```
TELEGRAM_BOT_TOKEN=your_telegram_bot_token_here
```

## Utilisation

### Développement
```bash
pnpm start:dev
```

### Production
```bash
pnpm build
pnpm start:prod
```

### Tests
```bash
pnpm test
pnpm test:watch
pnpm test:cov
```

## Fonctionnalités

- 🤖 Bot Telegram intégré
- 📱 Gestion des commandes de base (/start, /help, /status, /ping)
- 🔧 Structure modulaire avec NestJS
- 📝 Logging complet
- 🛡️ Gestion d'erreurs robuste
- 🔄 Arrêt gracieux

## Commandes du Bot

- `/start` - Démarre le bot
- `/help` - Affiche l'aide
- `/status` - Vérifie le statut du bot
- `/ping` - Test de connectivité

## Structure du Projet

```
src/
├── app.module.ts       # Module principal de l'application
├── app.service.ts      # Service principal
├── main.ts            # Point d'entrée de l'application
└── telegram/          # Module Telegram
    ├── telegram.module.ts
    └── telegram.service.ts
```

## Configuration

Le bot utilise les variables d'environnement suivantes :

- `TELEGRAM_BOT_TOKEN` - Token du bot Telegram (requis)
- `NODE_ENV` - Environnement d'exécution
- `LOG_LEVEL` - Niveau de logging

## Développement Futur

- [ ] Intégration MCP (Model Context Protocol)
- [ ] Commandes avancées pour les opérations MCP
- [ ] Interface utilisateur conversationnelle
- [ ] Gestion des sessions utilisateur
- [ ] Base de données pour la persistance

## Licence

MIT

## Monorepo — AG-UI gateway + Mastra agent

A decoupled Telegram ↔ Mastra bridge over the **AG-UI** protocol. NestJS is the application runtime;
grammY is the Telegram client.

- `apps/telegram-gateway/` — NestJS + grammY gateway with a two-pass renderer (escaped streaming,
  final Markdown → Telegram HTML), collapsible activity block, `/verbose`, structured HITL cards,
  receipt reactions/chat actions, `/stop`, `/inspect`, `/whoami`, legacy commands and inbound
  multimodal (text, voice, image OCR, poll).
- `apps/mastra-server/` — Mastra agent server with retained LibSQL memory. Native sends go through a
  **closed client-tool catalogue** (`telegram_send`, `telegram_send_poll`,
  `telegram_attach_url_button`) executed by the gateway, plus server-suspended HITL tools
  (`telegram_confirm_action`, `telegram_select_option`). The former `telegram.outbound` path is
  rejected.
- `packages/shared/` — Zod contracts (`telegram-outbound`, `client-tools`, `media-catalog`), ports
  (OCR, transcription, outbound dispatcher, Telegram interactions, user preferences, session/trace),
  secret masking, OTEL mapping, logging.

### Rendering and native interactions

- **Streaming**: the first message is created immediately; edits are debounced and serialized, with
  `429 retry_after`, not-modified and deleted-message recovery.
- **Final render**: Markdown is converted once to Telegram-safe HTML (`<b>`, `<i>`, `<code>`,
  `<pre><code>`, `<a>`); long answers are split into ordered replies below 4 096 characters.
- **Activity**: tool steps appear in an expandable blockquote with running/done/error/pending icons.
  `/verbose on` adds masked, truncated arguments and durations; in groups it asks for confirmation
  because every participant sees the details.
- **Polls**: full Bot API 10.5 parity (option media/links, description/explanation media, entities,
  quiz `correctOptionIds`, advanced flags) via `telegram_send_poll`.
- **HITL**: a blockquote card (summary + ordered context + prompt) with approve/deny or option
  buttons; short `callbackId` keeps `callback_data` ≤64 bytes and the full record lives in Redis.
  Updates are processed concurrently (`@grammyjs/runner`): grammY's built-in polling is sequential,
  so a suspended run would otherwise block the `callback_query` that resumes it.

### Commands

```bash
pnpm install
pnpm run lint        # ESLint flat config (no any)
pnpm run typecheck   # tsc --noEmit (strict)
pnpm run test        # Vitest (single runner)
pnpm run audit       # pnpm audit --audit-level=high
pnpm run quality     # lint + typecheck + test + audit
pnpm run start:gateway
pnpm run start:mastra
docker compose -f docker-compose.yml up
```

### Environment (see `.env.agui.example`)

`TELEGRAM_BOT_TOKEN`, `AGUI_ENDPOINT`, `AGENT_ID`, `AGENT_NAME`, `REDIS_URL`, `HISTORY_DEPTH`,
`RUN_MAX_DURATION_MS`, `LOCK_TTL_MS`, `DEBOUNCE_MS`, `OUTBOUND_MAX_PER_TURN`,
`TELEGRAM_PAID_MEDIA_ENABLED`, `OCR_ENGINE` (tesseract), `OCR_MIN_CONFIDENCE`, `MISTRAL_API_KEY`,
`VOICE_GATEWAY_MODEL`. Images require the system `tesseract` binary (or run via the Docker image).

See [specs/002-legacy-behavior-parity/quickstart.md](specs/002-legacy-behavior-parity/quickstart.md)
for validation scenarios.

### OCR via Docker

`docker compose up --build` starts the `ocr` service using
[`hertzg/tesseract-server`](https://hub.docker.com/r/hertzg/tesseract-server) (port `8884`) with
French and English language packs installed. The gateway runs with
`SYSTEM_CONFIG_PATH=config/system.docker.yaml`, whose `gateway.ocr` section points to
`http://ocr:8884/tesseract` with `languages: ["fra","eng"]`.

The gateway posts a multipart request (`options` + `file`) and reads the recognised text from the
`data.stdout` field. Local development keeps OCR disabled in `config/system.yaml`; to enable it
locally, run the OCR image (`docker run -p 8884:8884 hertzg/tesseract-server:latest`) and point a
local config at `http://127.0.0.1:8884/tesseract`.

## Declarative system configuration (003)

Both services read a single declarative document at startup — default `config/system.yaml`
(root `config.yaml` is also accepted). It drives the gateway parameters (`debounceMs`,
`maxHistoryMessages`, OCR activation) and the agents exposed by the Mastra server. Secrets stay in
`.env`; the document may only reference them with `${VAR}`.

```yaml
version: 1
gateway:
  debounceMs: 400
  maxHistoryMessages: 20
  timezone: "Europe/Paris"   # date/time sent as run context
  ocr:
    enabled: false
mastra:
  defaultAgent: "assistant-general"
  agents:
    - id: "assistant-general"
      name: "Assistant Général"
      model: "mistral/mistral-small-latest"
      allowedRoles: ["viewer", "admin"]
      telegram:
        botToken: "${TELEGRAM_BOT_TOKEN}"
```

Every agent declaring `telegram.botToken` gets its own Telegram bot, and that bot's messages are
routed to that agent (`env → system.yaml → telegram`). The token must be a `${VAR}` reference and
can only be bound to one agent; the gateway refuses to start without at least one binding.

- Invalid documents (missing fields, unknown keys, duplicate/unknown agent ids, unset `${VAR}`)
  stop startup with field-level errors that never echo values.
- Path override: `SYSTEM_CONFIG_PATH`; confinement: `SYSTEM_CONFIG_ALLOW_OUTSIDE=true` to allow an
  outside path. Missing default document ⇒ documented defaults; missing explicit path ⇒ startup error.
- The validated configuration is read-only and shared by both services. Changing it requires a
  restart (no hot-reload).
- Schema: see [contracts/system-config.schema.json](specs/003-declarative-system-config/contracts/system-config.schema.json)
  and [specs/003-declarative-system-config/quickstart.md](specs/003-declarative-system-config/quickstart.md).

## Agent-centric configuration (004)

The same document now also declares remote A2A agents, the delegation graph, approval-required
integration tools, role-based access and the bot topology. All new sections are optional: a
feature-003 document keeps working unchanged.

```yaml
version: 1
gateway:
  botToken: "${TELEGRAM_BOT_TOKEN}"     # optional shared bot
  hitlTtlSeconds: 3600                  # human-validation lifetime
  auth:                                 # required with accessControl
    jwtSecret: "${INTERNAL_JWT_SECRET}"
    jwtTtlSeconds: 300
    defaultRoles: ["viewer"]

accessControl:
  roles:
    admin:   { allowedAgents: ["*"], allowedMcpServers: ["*"] }
    viewer:  { allowedAgents: ["calendar"], allowedMcpServers: ["caldav-mcp"] }
  users:
    "123456789": { username: "matheo", roles: ["admin"] }

mastra:
  defaultAgent: "calendar"
  agents:
    - id: "calendar"
      type: "mastra-local"              # default; omit for existing documents
      name: "Calendrier"
      model: "mistral/mistral-medium-latest"
      allowedRoles: ["viewer"]
      mcpServers: ["caldav-mcp"]
      hitlTools: ["telegram_confirm_action"]
      subAgents: ["code-assistant"]
    - id: "code-assistant"
      type: "a2a-remote"
      name: "Agent Dev"
      agentCardUrl: "${A2A_CODE_AGENT_URL}/.well-known/agent-card.json"
      verifyKeyEnv: "A2A_CODE_AGENT_PUBKEY"
      propagateUserJwt: true
  mcpServers:
    - id: "caldav-mcp"
      transport: "stdio"
      command: "npx"
      args: ["-y", "@ni-c/caldav-mcp@0.2.1"]
      # Bare (unprefixed) tool names; each becomes `${serverId}_${tool}`.
      requireApprovalTools: ["create_event", "update_event", "delete_event"]
      forwardUserJwt: false
```

### Two-layer human validation

- **Security layer** — `requireApprovalTools`: every declared tool is suspended until the
  **initiating Telegram user** approves. The model cannot bypass it (the tool is wrapped). The
  validation card shows the action, the target tool and the masked arguments (title, calendar,
  dates, event id) so a create/update/delete is never approved blind.
- **UX layer** — `hitlTools`: the operator authorises the agent to *ask* (`telegram_confirm_action`,
  `telegram_select_option`). The agent chooses when to ask; this is never a security boundary.

Suspensions are correlated in Redis (`hitl:{suspensionId}`) with `hitlTtlSeconds` expiry and are
refused for any other user.

### Roles and routing

- With `accessControl`, a user only sees agents and integrations granted to their roles (intersection
  with per-agent `allowedRoles`); unmapped users get `auth.defaultRoles` (`[]` denies).
- Without `accessControl`, the legacy per-agent `allowedRoles` behaviour applies.
- The gateway signs a short-lived token carrying the identity and roles; the agent server verifies
  it and filters `/agents`, `/run` and `/hitl`.

### Bots

- `gateway.botToken` is the shared bot: it routes to the agent selected with `/agents <id>`, falling
  back to `mastra.defaultAgent` when permitted.
- `agents[].telegram.botToken` still binds a dedicated bot, locked to its agent.
- A token can only be bound once; at least one binding is required.

### Localization

Deterministic bot messages are translated through the official grammY Fluent plugin
(`@grammyjs/i18n`). Translation files live in `apps/telegram-gateway/locales/<locale>.ftl`
(currently `en` and `fr`).

- **Default language**: `gateway.language.defaultLocale` in `system.yaml` (default `en`); it must
  be one of the loaded locales or the gateway refuses to start.
- **Resolution order** per interaction: explicit `/language` preference → Telegram client language
  (base form, e.g. `fr-FR` → `fr`) → configured default → `en`.
- **`/language`** lists the available locales and stores the choice in Redis
  (`user:<id>:language`, persists across restarts).
- **Fallback**: a key missing from a locale falls back per message to the default locale; a key
  missing everywhere is a bug the contract test (`tests/contract/catalogue.spec.ts`) prevents.
- **Adding a language**: add `locales/<code>.ftl`, translate the keys, restart. No code change.
  Message ids are kebab-case and **must not contain dots**; use Fluent selects for plurals/gender.
  Static HTML (`<b>`, `<blockquote>`) lives in the catalogue; dynamic values are HTML-escaped by
  the caller before interpolation.
- Agent answers, agent names, tool labels and internal logs/traces are **not** translated.

### Remote A2A agents

Every delegation fetches the agent card and verifies its detached JWS with the key named by
`verifyKeyEnv` before sending anything. Missing or invalid signatures refuse the delegation. Inline
`a2aPeers` without `verifyKeyEnv` still load (backward compatible) but are refused at delegation time
with a startup warning. Credentials are forwarded only when `propagateUserJwt` / `forwardUserJwt` is
explicitly enabled.

- Feature design: [specs/004-agent-centric-config/](specs/004-agent-centric-config/)
- Validation guide: [quickstart.md](specs/004-agent-centric-config/quickstart.md)


## Gateway healthcheck

The gateway image declares a Docker `HEALTHCHECK` that validates every declared bot token with
Telegram's `getMe` (via `apps/telegram-gateway/src/healthcheck.ts`):

- healthy (exit 0) only when `gateway.botToken` and every `agents[].telegram.botToken` resolve;
- unhealthy (exit 1) on 401/404, network error or timeout (`HEALTHCHECK_TIMEOUT_MS`, default 5000);
- prints one JSON line per run with the bot label, `username` and latency — never the token.

Run it manually: `node --import tsx apps/telegram-gateway/src/healthcheck.ts`.

## CI/CD

`.github/workflows/ci.yml` runs on every pull request, on `main` and on `v*` tags:

| Job | What it proves |
|-----|----------------|
| `quality` | `pnpm install --frozen-lockfile`, lint, typecheck, **tests with coverage thresholds**, dependency audit (`pnpm audit` at `high`, allowlist in `pnpm.auditConfig.ignoreGhsas`), build |
| `config` | every declarative document (`config/system*.yaml`, the 003 and 004 examples) loads and validates, three negative documents are rejected (unknown key, literal token, unknown reference), and `docker compose config` is valid |
| `security` | Trivy repository scan (dependencies + secrets), failing on HIGH/CRITICAL; `.trivyignore` is intentionally empty |
| `images` | builds `telegram-gateway` and `mastra-server`, scans the built image's OS packages (fail closed), and publishes to GHCR unless the run is a pull request |

The image scan is scoped to OS packages (`vuln-type: os`): the `node:*-alpine` base image bundles its
own `npm`/`pnpm` payload under `/usr/local/lib/node_modules`, which is never executed at runtime and
cannot be patched from this repository. Application dependencies are covered by the `security` job,
which scans `pnpm-lock.yaml` in production scope.

Images are published to `ghcr.io/<owner>/<repo>/telegram-gateway` and `.../mastra-server` with tags
`sha-<short>`, branch name, `pr-<n>` (build only), `latest` on the default branch, and `X.Y.Z` /
`X.Y` on version tags. Pull them with:

```bash
docker pull ghcr.io/bigchef-dev/telegram-mcp-client/telegram-gateway:latest
docker pull ghcr.io/bigchef-dev/telegram-mcp-client/mastra-server:latest
```

The images embed `TSX_TSCONFIG_PATH` so the `@shared/*` workspace aliases resolve at runtime, and the
gateway image declares the `getMe` healthcheck.

### Dependency security policy

`pnpm audit --audit-level=high` is the gate for application dependencies. It only understands **GHSA**
identifiers (`pnpm.auditConfig.ignoreGhsas` in [package.json](./package.json)); `ignoreCves` is not
recognized by pnpm 10, because the registry's bulk advisory endpoint returns no CVE ids — a real cause
of "audit passes locally, fails in CI".

Vulnerable transitive dependencies are fixed with `pnpm.overrides` instead of being silenced:

| Override | Reason |
|----------|--------|
| `jsondiffpatch@^0.7.7` | prototype pollution in the copy pulled by `ai@4` |
| `undici@^6.29.1` | WebSocket/TLS advisory in the copy pulled by `@ai-sdk/provider-utils` |
| `@fastify/busboy@^3.2.1` | DoS in the copy pulled by `undici` |
| `@opentelemetry/{sdk-node,exporter-prometheus,auto-instrumentations-node,propagator-jaeger}` | Prometheus exporter / propagator advisories in `@mastra/core` telemetry |
| `protobufjs@^8.4.2` | advisories in the OTLP transformer used by OpenTelemetry |

A single advisory remains allowlisted, with its reason recorded in `package.json`:
`GHSA-mrhx-c7xc-m3w5` (zod 3 memory exhaustion). The fix exists only in zod 4, which `@mastra/core`
0.17 cannot consume (peer `zod ^3.25`); it is removed together with the Mastra 1.x + zod 4 migration.

Trivy's `.trivyignore` is intentionally **empty**: its advisory database lags behind npm's, so mirroring
the pnpm allowlist there would hide findings rather than document accepted risks.

## Dependency updates (Dependabot)

`.github/dependabot.yml` opens grouped weekly PRs (Mondays 06:00, Europe/Paris) for three ecosystems:

| Ecosystem | Scope | Grouping |
|-----------|-------|----------|
| `npm` | pnpm workspace root (all `apps/*` and `packages/*`) | `nestjs`, `mastra-and-ai`, `tooling` (dev), `production-patch` |
| `github-actions` | workflow action pins | single `actions` group |
| `docker` | `apps/telegram-gateway`, `apps/mastra-server` base images | single `base-images` group |

Major bumps of `typescript`, `@types/node`, `eslint`, `vitest` and `@mastra/*` are ignored: they need
a coordinated migration, not a drive-by update. Every Dependabot PR must pass the full `ci` workflow,
so a bump that breaks lint, types, tests or the declarative config never lands.

Versions pinned through the pnpm `catalog` (`pnpm-workspace.yaml`) are updated there, so a bump may
touch `pnpm-workspace.yaml` and `pnpm-lock.yaml` together.
