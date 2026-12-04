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

- `apps/telegram-gateway/` — NestJS + grammY gateway: single evolving message, `/stop`, `/inspect`,
  `/whoami`, legacy commands (`/start`, `/help`, `/ping`, `/memory`, `/memory_stats`, `/clear`),
  inbound multimodal (text, voice, image OCR, poll), and **native outbound messages driven by the
  model through AG-UI** (`telegram.outbound` event: polls, contacts, locations, venues, dice, media).
- `apps/mastra-server/` — Mastra agent server with retained LibSQL memory and the `telegram_outbound`
  tool that produces outbound instructions.
- `packages/shared/` — Zod contracts (`telegram-outbound`, `media-catalog`), ports (OCR, transcription,
  outbound dispatcher, session/trace), secret masking, OTEL mapping, logging.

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
      requireApprovalTools: ["delete_event"]
      forwardUserJwt: false
```

### Two-layer human validation

- **Security layer** — `requireApprovalTools`: every declared tool is suspended until the
  **initiating Telegram user** approves. The model cannot bypass it (the tool is wrapped).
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
| `quality` | `pnpm install --frozen-lockfile`, lint, typecheck, **tests with coverage thresholds**, dependency audit, build |
| `config` | every declarative document (`config/system*.yaml`, the 003 and 004 examples) loads and validates, three negative documents are rejected (unknown key, literal token, unknown reference), and `docker compose config` is valid |
| `security` | Trivy repository scan (dependencies + secrets), failing on HIGH/CRITICAL; `.trivyignore` mirrors `pnpm.auditConfig.ignoreCves` |
| `images` | builds `telegram-gateway` and `mastra-server`, scans the built image (fail closed), and publishes to GHCR unless the run is a pull request |

Images are published to `ghcr.io/<owner>/<repo>/telegram-gateway` and `.../mastra-server` with tags
`sha-<short>`, branch name, `pr-<n>` (build only), `latest` on the default branch, and `X.Y.Z` /
`X.Y` on version tags. Pull them with:

```bash
docker pull ghcr.io/bigchef-dev/telegram-mcp-client/telegram-gateway:latest
docker pull ghcr.io/bigchef-dev/telegram-mcp-client/mastra-server:latest
```

The images embed `TSX_TSCONFIG_PATH` so the `@shared/*` workspace aliases resolve at runtime, and the
gateway image declares the `getMe` healthcheck.
