# Genyxo agent browser: Chromium driven by the chat agent, one session per chat.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS pruner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate
COPY . .
# Turbo 2.5 only reads the build graph. Omit host cache limits in this layer.
RUN node -e "const c=require('./turbo.json'); delete c.cacheMaxAge; delete c.cacheMaxSize; require('fs').writeFileSync('turbo.json', JSON.stringify(c))"
RUN pnpm dlx turbo@2.5.4 prune genyxo-agent-browser --docker

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS dependencies
WORKDIR /srv
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate

COPY --from=pruner /app/out/json/ .
COPY --from=pruner /app/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts

FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 AS runner
WORKDIR /srv
RUN apt-get update && apt-get upgrade -y \
 && apt-get purge -y --auto-remove 'gstreamer1.0-*' 'libgstreamer-plugins-bad1.0-0' \
 && rm -rf /var/lib/apt/lists/* /ms-playwright/firefox-* /ms-playwright/webkit-* \
      /usr/lib/node_modules/npm /usr/lib/node_modules/corepack /root/.cache /root/.npm \
      /usr/bin/npm /usr/bin/npx /usr/bin/corepack /usr/bin/yarn /usr/bin/yarnpkg /usr/bin/pnpm /usr/bin/pnpx

COPY --from=dependencies /srv/node_modules ./node_modules
COPY --from=dependencies /srv/apps/browser ./apps/browser
COPY --from=pruner /app/out/full/apps/browser/*.mjs ./apps/browser/

USER pwuser
ENV NODE_ENV=production PORT=8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8090/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/srv/apps/browser/server.mjs"]
