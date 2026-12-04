# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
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
CMD ["node", "--import", "tsx", "apps/telegram-gateway/src/main.ts"]
