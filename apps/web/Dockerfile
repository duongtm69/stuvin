# Multi-stage Dockerfile for Next.js 16 Web App in Turborepo
# Base image: node:22-alpine

# ----------------------------------------------------------------
# Stage 1: Base image with pnpm and core dependencies
# ----------------------------------------------------------------
FROM node:22-alpine@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS base
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app

# ----------------------------------------------------------------
# Stage 2: Prune monorepo for web app
# ----------------------------------------------------------------
FROM base AS pruner
WORKDIR /app
COPY . .
RUN TURBO_TELEMETRY_DISABLED=1 npx --yes turbo@2.10.8 prune web --docker

# ----------------------------------------------------------------
# Stage 3: Install dependencies (Docker layer cache optimization)
# ----------------------------------------------------------------
FROM base AS installer
WORKDIR /app

# First copy only dependency manifests to leverage layer caching
COPY --from=pruner /app/out/json/ .
RUN pnpm install --frozen-lockfile

# ----------------------------------------------------------------
# Stage 4: Build application and generated Prisma client
# ----------------------------------------------------------------
FROM base AS builder
WORKDIR /app

# Copy cached dependencies
COPY --from=installer /app/ .

# Copy full pruned source code
COPY --from=pruner /app/out/full/ .

# Generate Prisma Client
RUN pnpm --filter @stuvin/db db:generate

# Build Next.js 16 web application
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_APP_DOMAIN=localhost
ARG NEXT_PUBLIC_STUVIN_EDITION=community
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=4096"
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
ENV APP_DATABASE_URL="postgresql://build_app:build@localhost:5432/build"
ENV PLATFORM_DATABASE_URL="postgresql://build_platform:build@localhost:5432/build"
ENV BETTER_AUTH_SECRET="build_time_dummy_secret_32_characters_minimum"
ENV BETTER_AUTH_URL="http://localhost:3000"
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
ENV NEXT_PUBLIC_APP_DOMAIN=${NEXT_PUBLIC_APP_DOMAIN}
ENV NEXT_PUBLIC_STUVIN_EDITION=${NEXT_PUBLIC_STUVIN_EDITION}
ENV STUVIN_EDITION=${NEXT_PUBLIC_STUVIN_EDITION}
ENV PAYMENT_ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
ENV PLATFORM_ADMIN_ENCRYPTION_KEY="0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
ENV IMPERSONATE_SECRET="build_time_dummy_secret_32_characters_minimum"
ENV CRON_SECRET="build_time_dummy_secret_32_characters_minimum"
RUN pnpm --filter web build
RUN mkdir -p /app/prisma-runtime && \
    find /app/node_modules -type f -name 'libquery_engine-*.so.node' -exec cp {} /app/prisma-runtime/ \; && \
    test -n "$(find /app/prisma-runtime -type f -name 'libquery_engine-*.so.node' -print -quit)"

# ----------------------------------------------------------------
# Stage 5: Production Runner
# ----------------------------------------------------------------
FROM node:22-alpine@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914 AS runner
WORKDIR /app

RUN apk add --no-cache libc6-compat curl

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Copy standalone output and static assets with correct permissions
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=nextjs:nodejs /app/prisma-runtime/ ./apps/web/.prisma/client/
COPY --from=builder --chown=nextjs:nodejs /app/prisma-runtime/ ./apps/.prisma/client/
COPY --from=builder --chown=nextjs:nodejs /app/prisma-runtime/ ./apps/web/.next/

RUN mkdir -p /app/apps/web/.next/cache && chown nextjs:nodejs /app/apps/web/.next/cache

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

CMD ["node", "apps/web/server.js"]
