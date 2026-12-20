# Genyxo agent browser: Chromium driven by the chat agent, one session per chat.
FROM node:22.14-alpine AS pruner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate
COPY . .
RUN pnpm dlx turbo@2.5.4 prune genyxo-agent-browser --docker

FROM mcr.microsoft.com/playwright:v1.55.1-noble AS runner
WORKDIR /srv
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate

COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts

COPY --from=pruner /app/out/full/apps/browser/*.mjs ./apps/browser/

USER pwuser
ENV NODE_ENV=production PORT=8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8090/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/srv/apps/browser/server.mjs"]
