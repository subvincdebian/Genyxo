ARG BASE_IMAGE
FROM ${BASE_IMAGE}
# Keep Nest-generated relative imports in their original monorepo layout.
USER root
RUN mkdir -p /app/apps/backend /app/packages \
 && mv /app/dist /app/apps/backend/dist \
 && ln -s /app/package.json /app/apps/backend/package.json \
 && ln -s /app/node_modules/@genyxo/db /app/packages/db \
 && ln -s /app/node_modules/@genyxo/contracts /app/packages/contracts
WORKDIR /app/apps/backend
USER nestjs

