# ==========================================
# Multi-Stage Production Dockerfile for Genyxo
# Framework: NestJS (Fastify) + TypeScript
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

# Install build tools if any native modules require compilation
RUN apk add --no-cache libc6-compat python3 make g++

COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --prefer-offline --no-audit --no-fund

COPY . .

ENV NODE_ENV=production
RUN npm run build

# Prune devDependencies to keep image lean
RUN npm prune --omit=dev && npm cache clean --force

# ------------------------------------------
# Stage 2: Minimal Production Runner
# ------------------------------------------
FROM node:22.14-alpine AS runner
WORKDIR /app

# Install tini for PID 1 zombie reaping and proper POSIX signal propagation (SIGTERM/SIGINT)
RUN apk upgrade --no-cache && apk add --no-cache tini && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ENV NODE_ENV=production
ENV PORT=3000

# Create dedicated non-root user and group
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nestjs -u 1001 -G nodejs

# Copy runtime assets and build output (read-only owned by root; non-root user executes)
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# Switch to non-root user
USER nestjs

# Expose internal application port
EXPOSE 3000

# Docker native healthcheck probe using built-in Node fetch
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health/readiness').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Signal handling with tini
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--max-semi-space-size=64", "dist/main.js"]
