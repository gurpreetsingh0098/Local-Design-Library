#!/bin/sh
set -eu

if [ "${TRUST_PROXY:-}" != "${FOLIO_PROXY_IP:-}" ]; then
  echo "Caddy ingress requires TRUST_PROXY to exactly match FOLIO_PROXY_IP." >&2
  exit 1
fi

if [ "${SESSION_COOKIE_SECURE:-}" != "true" ]; then
  echo "Caddy ingress requires SESSION_COOKIE_SECURE=true." >&2
  exit 1
fi

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
