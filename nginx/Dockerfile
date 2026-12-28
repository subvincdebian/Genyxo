FROM nginx:1.31-alpine3.24@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8

RUN apk upgrade --no-cache && apk add --no-cache openssl

# Remove default nginx configurations
RUN rm -rf /etc/nginx/conf.d/*

# Copy high-concurrency configurations and shared security header snippets
COPY nginx.conf /etc/nginx/nginx.conf
COPY snippets/ /etc/nginx/snippets/
COPY conf.d/ /etc/nginx/conf.d/

# Setup auto-cert generator in official nginx entrypoint directory
COPY entrypoint-certs.sh /docker-entrypoint.d/40-generate-certs.sh
RUN chmod +x /docker-entrypoint.d/40-generate-certs.sh

EXPOSE 80 443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/nginx-health >/dev/null || exit 1
