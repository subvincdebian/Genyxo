# ==========================================
# Multi-Stage Production Dockerfile for Genyxo Frontend
# Framework: Next.js (Standalone Mode) + React 19 + Tailwind v4
# Runtime: Node.js 22 Alpine (Secured & Hardened)
# ==========================================

# ------------------------------------------
# Stage 1: Dependencies and Application Builder
# One stage, so node_modules is stored once instead of being copied
# into a second layer. The npm cache mount keeps downloaded packages
# between builds without adding them to any image layer.
# ------------------------------------------
# Pin minor tag; update digest via Dependabot docker ecosystem
FROM node:22.14-alpine AS builder
WORKDIR /app

RUN apk add --no-cache libc6-compat

COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

# Define build arguments that might be baked into client bundles
ARG NEXT_PUBLIC_SOCKET_URL=/
ENV NEXT_PUBLIC_SOCKET_URL=${NEXT_PUBLIC_SOCKET_URL}

RUN npm run build

# ------------------------------------------
# Stage 2: Minimal Production Runner
# ------------------------------------------
FROM node:22.14-alpine AS runner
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

# Copy standalone output
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

RUN mkdir -p /app/.next/cache && chown -R nextjs:nodejs /app/.next/cache

# Switch to unprivileged user
USER nextjs

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]

