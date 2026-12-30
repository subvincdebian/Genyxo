# ==========================================
# Multi-Stage Production Dockerfile for Genyxo Backend
# Framework: NestJS (Fastify) + TypeScript + pnpm + Turborepo
# Runtime: Node.js 24 Alpine (Secured & Hardened)
# ==========================================

FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS pruner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate
COPY . .
# Turbo 2.5 only reads the build graph. Omit host cache limits in this layer.
RUN node -e "const c=require('./turbo.json'); delete c.cacheMaxAge; delete c.cacheMaxSize; require('fs').writeFileSync('turbo.json', JSON.stringify(c))"
RUN pnpm dlx turbo@2.5.4 prune subscription-api-backend --docker

# ------------------------------------------
# Stage 2: Dependencies and Application Builder
# ------------------------------------------
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS builder
WORKDIR /app

RUN apk add --no-cache libc6-compat python3 make g++
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate

COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

COPY --from=pruner /app/out/full/ .

ENV NODE_ENV=production
RUN pnpm turbo run build --filter=subscription-api-backend...
RUN pnpm --filter subscription-api-backend deploy --prod --legacy /prod/backend

# ------------------------------------------
# Stage 3: Minimal Production Runner
# ------------------------------------------
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS runner
WORKDIR /app/apps/backend

RUN apk upgrade --no-cache && apk add --no-cache tini && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production
ENV PORT=3000

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nestjs -u 1001 -G nodejs

COPY --from=builder /prod/backend/package.json ./package.json
COPY --from=builder /prod/backend/node_modules ./node_modules
COPY --from=builder /app/apps/backend/dist ./dist

# Nest Swagger emits workspace-relative imports; resolve them to the same
# deployed packages as the @genyxo imports, rather than copying a second tree.
RUN mkdir -p /app/packages && \
    ln -s ../apps/backend/node_modules/@genyxo/db /app/packages/db && \
    ln -s ../apps/backend/node_modules/@genyxo/contracts /app/packages/contracts && \
    test -d /app/packages/db/dist && test -d /app/packages/contracts/dist

USER nestjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/readiness').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--max-semi-space-size=64", "dist/main.js"]
