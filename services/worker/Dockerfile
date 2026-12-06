# Multi-stage Dockerfile for BullMQ Worker in Turborepo
# Base image: node:22-alpine

# ----------------------------------------------------------------
# Stage 1: Base image with pnpm and core dependencies
# ----------------------------------------------------------------
FROM node:22-alpine@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app

# ----------------------------------------------------------------
# Stage 2: Prune monorepo for BullMQ worker
# ----------------------------------------------------------------
FROM base AS pruner
WORKDIR /app
COPY . .
RUN TURBO_TELEMETRY_DISABLED=1 npx --yes turbo@2.10.8 prune @stuvin/worker --docker

# ----------------------------------------------------------------
# Stage 3: Install dependencies (Docker layer cache optimization)
# ----------------------------------------------------------------
FROM base AS installer
WORKDIR /app

# First copy only dependency manifests to leverage layer caching
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile

# ----------------------------------------------------------------
# Stage 4: Build worker and Prisma client
# ----------------------------------------------------------------
FROM base AS builder
WORKDIR /app

# Copy cached dependencies
COPY --from=installer /app/ .

# Copy full pruned source code
COPY --from=pruner /app/out/full/ .

# Generate Prisma Client
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
ENV APP_DATABASE_URL="postgresql://build_app:build@localhost:5432/build"
ENV PLATFORM_DATABASE_URL="postgresql://build_platform:build@localhost:5432/build"
RUN pnpm --filter @stuvin/db db:generate

# Build worker service
RUN pnpm --filter @stuvin/worker build

# ----------------------------------------------------------------
# Stage 5: Production Runner
# ----------------------------------------------------------------
FROM base AS runner
WORKDIR /app

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 worker

ENV NODE_ENV=production

# Copy application workspace and built artifacts
COPY --from=builder --chown=worker:nodejs /app .

USER worker

HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
  CMD node services/worker/dist/healthcheck.js

# Run Node as PID 1 so startup needs no package-manager cache and SIGTERM
# reaches the application's graceful shutdown handler directly.
CMD ["node", "--import", "tsx", "services/worker/src/index.ts"]
