#!/bin/sh
set -eu

SSL_DIR="/etc/nginx/ssl"
mkdir -p "$SSL_DIR"

HAS_CERT=0
HAS_KEY=0
[ -f "$SSL_DIR/cert.pem" ] && HAS_CERT=1
[ -f "$SSL_DIR/key.pem" ] && HAS_KEY=1

if [ "$HAS_CERT" -ne "$HAS_KEY" ]; then
    echo "[Nginx] Partial TLS pair detected in $SSL_DIR (cert.pem or key.pem missing). Refusing to overwrite." >&2
    exit 1
fi

if [ "$HAS_CERT" -eq 0 ]; then
    if [ "${NGINX_ALLOW_SELF_SIGNED:-false}" != "true" ]; then
        echo "[Nginx] Production TLS requires cert.pem and key.pem in $SSL_DIR (set NGINX_ALLOW_SELF_SIGNED=true for local dev)." >&2
        exit 1
    fi
    echo "==> [Nginx Entrypoint] SSL certificates not found. Generating fallback self-signed certificates..."
    umask 077
    TMP_DIR="$(mktemp -d "${SSL_DIR}/.tmp.XXXXXX")"
    trap 'rm -rf "$TMP_DIR"' EXIT
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
        -keyout "$TMP_DIR/key.pem" \
        -out "$TMP_DIR/cert.pem" \
        -subj "/C=US/ST=Dev/L=Local/O=Genyxo/CN=localhost" \
        -addext "subjectAltName=DNS:localhost,DNS:genyxo.com,DNS:www.genyxo.com,IP:127.0.0.1"
    chmod 600 "$TMP_DIR/key.pem"
    chmod 644 "$TMP_DIR/cert.pem"
    mv "$TMP_DIR/key.pem" "$SSL_DIR/key.pem"
    mv "$TMP_DIR/cert.pem" "$SSL_DIR/cert.pem"
    echo "==> [Nginx Entrypoint] Self-signed certificates successfully created in $SSL_DIR"
else
    echo "==> [Nginx Entrypoint] Custom SSL certificates detected in $SSL_DIR"
fi
