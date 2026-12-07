# syntax=docker/dockerfile:1
FROM node:25-alpine AS base
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/mastra-server/package.json apps/mastra-server/
RUN pnpm install --frozen-lockfile || pnpm install
COPY tsconfig.base.json tsconfig.workspace.json ./
COPY config ./config
COPY packages ./packages
COPY apps/mastra-server ./apps/mastra-server
RUN chown -R node:node /app
USER node
# tsx resolves the workspace `@shared/*` aliases from the app tsconfig.
ENV TSX_TSCONFIG_PATH=apps/mastra-server/tsconfig.json
CMD ["node", "--import", "tsx", "apps/mastra-server/src/main.ts"]
