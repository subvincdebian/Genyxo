# ==========================================
# Multi-Stage Production Dockerfile for Genyxo Frontend
# Framework: Next.js (Standalone Mode) + React 19 + Tailwind v4 + pnpm + Turborepo
# Runtime: Node.js 24 Alpine (Secured & Hardened)
# ==========================================

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS pruner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate
COPY . .
# Turbo 2.5 only reads the build graph. Omit host cache limits in this layer.
RUN node -e "const c=require('./turbo.json'); delete c.cacheMaxAge; delete c.cacheMaxSize; require('fs').writeFileSync('turbo.json', JSON.stringify(c))"
RUN pnpm dlx turbo@2.5.4 prune genyxo-frontend --docker

# ------------------------------------------
# Stage 2: Dependencies and Application Builder
# ------------------------------------------
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder
WORKDIR /app

RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate

COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

COPY --from=pruner /app/out/full/ .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

ARG NEXT_PUBLIC_SOCKET_URL=/
ENV NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL}

RUN pnpm turbo run build --filter=genyxo-frontend...

# ------------------------------------------
# Stage 3: Minimal Production Runner
# ------------------------------------------
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
WORKDIR /app

RUN apk upgrade --no-cache && apk add --no-cache tini && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV BACKEND_URL=http://app:3000
ENV PORT=3001
ENV HOSTNAME="0.0.0.0"

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nextjs -u 1001 -G nodejs

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public

RUN mkdir -p /app/apps/web/.next/cache && chown -R nextjs:nodejs /app/apps/web/.next/cache

ARG GENYXO_REVISION
ENV GENYXO_REVISION=$GENYXO_REVISION
USER nextjs
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/web/server.js"]
