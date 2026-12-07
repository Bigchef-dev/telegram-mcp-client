# syntax=docker/dockerfile:1
FROM node:25-alpine AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/telegram-gateway/package.json apps/telegram-gateway/
RUN pnpm install --frozen-lockfile || pnpm install
COPY tsconfig.base.json tsconfig.workspace.json ./
COPY config ./config
COPY packages ./packages
COPY apps/telegram-gateway ./apps/telegram-gateway
RUN chown -R node:node /app
USER node
# tsx resolves the workspace `@shared/*` aliases from the app tsconfig.
ENV TSX_TSCONFIG_PATH=apps/telegram-gateway/tsconfig.json

# Readiness: every declared bot token must pass Telegram `getMe`.
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD node --import tsx apps/telegram-gateway/src/healthcheck.ts || exit 1

CMD ["node", "--import", "tsx", "apps/telegram-gateway/src/main.ts"]
