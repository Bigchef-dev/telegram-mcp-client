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
  ocr:
    enabled: false
mastra:
  defaultAgent: "assistant-general"
  agents:
    - id: "assistant-general"
      name: "Assistant Général"
      model: "mistral/mistral-small-latest"
      allowedRoles: ["viewer", "admin"]
```

- Invalid documents (missing fields, unknown keys, duplicate/unknown agent ids, unset `${VAR}`)
  stop startup with field-level errors that never echo values.
- Path override: `SYSTEM_CONFIG_PATH`; confinement: `SYSTEM_CONFIG_ALLOW_OUTSIDE=true` to allow an
  outside path. Missing default document ⇒ documented defaults; missing explicit path ⇒ startup error.
- The validated configuration is read-only and shared by both services. Changing it requires a
  restart (no hot-reload).
- Schema: see [contracts/system-config.schema.json](specs/003-declarative-system-config/contracts/system-config.schema.json)
  and [specs/003-declarative-system-config/quickstart.md](specs/003-declarative-system-config/quickstart.md).
