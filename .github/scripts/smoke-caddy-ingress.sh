#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

if [[ ! -f .env || ! -f caddy/Caddyfile ]]; then
  echo "The Caddy ingress smoke test requires the prepared Compose .env and Caddyfile." >&2
  exit 1
fi

backup_dir="$(mktemp -d)"
cp .env "$backup_dir/env"
cp caddy/Caddyfile "$backup_dir/Caddyfile"
echo_name="folio-caddy-smoke-echo-${GITHUB_RUN_ID:-$$}"

cleanup() {
  set +e
  docker rm -f "$echo_name" >/dev/null 2>&1
  docker compose --profile ingress down --remove-orphans >/dev/null 2>&1
  cp "$backup_dir/env" .env
  cp "$backup_dir/Caddyfile" caddy/Caddyfile
  rm -rf -- "$backup_dir"
}
trap cleanup EXIT

cat >> .env <<'ENV'
FOLIO_DOMAIN=localhost
FOLIO_INGRESS_BIND=127.0.0.1
FOLIO_PROXY_SUBNET=10.255.240.0/24
FOLIO_PROXY_GATEWAY=10.255.240.1
FOLIO_PROXY_IP=10.255.240.2
FOLIO_APP_PROXY_IP=10.255.240.3
TRUST_PROXY=10.255.240.2
SESSION_COOKIE_SECURE=true
ENV

python3 - <<'PY'
from pathlib import Path

path = Path("caddy/Caddyfile")
source = path.read_text(encoding="utf-8")
needle = "  reverse_proxy app:5057\n"
injected = """  handle /__echo {
    reverse_proxy folio-caddy-smoke-echo:8080
  }
  reverse_proxy app:5057
"""
if source.count(needle) != 1:
    raise SystemExit("Expected exactly one production app reverse_proxy in Caddyfile.")
path.write_text(source.replace(needle, injected), encoding="utf-8")
PY

if [[ -n "$(docker compose ps -q caddy)" ]]; then
  echo "Caddy must be stopped before the opt-in ingress smoke test." >&2
  exit 1
fi

docker compose --profile ingress config --quiet
docker compose --profile ingress up -d --no-build --force-recreate app caddy

for attempt in $(seq 1 60); do
  if curl --silent --show-error --fail --insecure https://localhost/health >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" -eq 60 ]]; then
    docker compose --profile ingress logs caddy app
    echo "Caddy TLS ingress did not become healthy." >&2
    exit 1
  fi
  sleep 2
done

caddy_id="$(docker compose --profile ingress ps -q caddy)"
app_id="$(docker compose ps -q app)"
db_id="$(docker compose ps -q db)"
test -n "$caddy_id" && test -n "$app_id" && test -n "$db_id"

ingress_network="$(docker inspect "$caddy_id" | jq -r '.[0].NetworkSettings.Networks | keys[] | select(endswith("_ingress"))')"
test -n "$ingress_network"
caddy_ingress_ip="$(docker inspect "$caddy_id" | jq -r --arg network "$ingress_network" '.[0].NetworkSettings.Networks[$network].IPAddress // empty')"
app_ingress_ip="$(docker inspect "$app_id" | jq -r --arg network "$ingress_network" '.[0].NetworkSettings.Networks[$network].IPAddress // empty')"
test "$caddy_ingress_ip" = "10.255.240.2"
test "$app_ingress_ip" = "10.255.240.3"
if [[ "$app_ingress_ip" == "$caddy_ingress_ip" ]]; then
  echo "The app and Caddy share the same ingress IP address." >&2
  exit 1
fi
echo "PASS: Docker assigns distinct static addresses to Caddy and the app."

docker run --detach --rm \
  --name "$echo_name" \
  --network "$ingress_network" \
  --network-alias folio-caddy-smoke-echo \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --user node \
  --entrypoint node \
  folio:local \
  --input-type=module \
  -e 'import { createServer } from "node:http"; createServer((request, response) => { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ headers: request.headers, remoteAddress: request.socket.remoteAddress })); }).listen(8080, "0.0.0.0");' >/dev/null

echo_ready=false
for attempt in $(seq 1 30); do
  if docker exec "$echo_name" node --input-type=module -e 'fetch("http://127.0.0.1:8080").then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1));'; then
    echo_ready=true
    break
  fi
  sleep 1
done
if [[ "$echo_ready" != "true" ]]; then
  docker logs "$echo_name" >&2
  docker compose --profile ingress logs caddy >&2
  echo "Disposable ingress echo upstream did not become ready." >&2
  exit 1
fi
echo "PASS: disposable ingress echo upstream is ready."

echo_json="$backup_dir/echo.json"
curl --silent --show-error --fail --insecure \
  -H 'X-Forwarded-For: 198.51.100.77' \
  -H 'X-Forwarded-Host: attacker.example' \
  -H 'X-Forwarded-Proto: http' \
  https://localhost/__echo > "$echo_json"

forwarded_for="$(jq -r '.headers["x-forwarded-for"] // empty' "$echo_json")"
forwarded_host="$(jq -r '.headers["x-forwarded-host"] // empty' "$echo_json")"
forwarded_proto="$(jq -r '.headers["x-forwarded-proto"] // empty' "$echo_json")"
proxy_peer="$(jq -r '.remoteAddress // empty | sub("^::ffff:"; "")' "$echo_json")"

test -n "$forwarded_for"
if [[ "$forwarded_for" == *"198.51.100.77"* ]]; then
  echo "Caddy forwarded a client-supplied X-Forwarded-For value." >&2
  exit 1
fi
test "$forwarded_host" = "localhost"
test "$forwarded_proto" = "https"
test "$proxy_peer" = "10.255.240.2"
echo "PASS: Caddy overwrites untrusted forwarded headers and the echo peer is the configured proxy IP."

secure_headers="$backup_dir/secure-login.headers"
curl --silent --show-error --fail --insecure \
  --dump-header "$secure_headers" \
  --output /dev/null \
  https://localhost/login
if ! grep -Eiq '^set-cookie:[[:space:]]*ldl_session=[^;]+;.*;[[:space:]]*secure([;[:space:]]|$)' "$secure_headers"; then
  echo "The HTTPS login response did not issue a Secure ldl_session cookie." >&2
  cat "$secure_headers" >&2
  exit 1
fi
echo "PASS: Caddy HTTPS login issues a Secure session cookie."

direct_headers="$backup_dir/direct-login.headers"
curl --silent --show-error \
  --dump-header "$direct_headers" \
  --output /dev/null \
  -H 'X-Forwarded-Proto: https' \
  http://127.0.0.1:5057/login
if grep -Eiq '^set-cookie:[[:space:]]*ldl_session=[^;]+;.*;[[:space:]]*secure([;[:space:]]|$)' "$direct_headers"; then
  echo "A direct untrusted HTTP peer spoofed the Secure session-cookie decision." >&2
  exit 1
fi
echo "PASS: direct app access cannot spoof trusted HTTPS using X-Forwarded-Proto."

folio_network="$(docker inspect "$app_id" | jq -r '.[0].NetworkSettings.Networks | keys[] | select(endswith("_folio"))')"
test -n "$folio_network"
docker run --rm \
  --network "$folio_network" \
  --user node \
  --entrypoint node \
  folio:local \
  --input-type=module \
  -e 'const response = await fetch("http://app:5057/login", { headers: { "X-Forwarded-Proto": "https" } }); const setCookies = response.headers.getSetCookie(); if (!setCookies.some((cookie) => cookie.startsWith("ldl_session="))) { console.error("The backend peer did not receive the expected session cookie; status=" + response.status + ", set-cookie count=" + setCookies.length); process.exit(1); } if (setCookies.some((cookie) => /;\s*secure(?:;|$)/i.test(cookie))) { console.error("A backend-only peer spoofed the Secure session-cookie decision."); process.exit(1); } console.log("PASS: backend-only peer cannot spoof trusted HTTPS using X-Forwarded-Proto.");'

# An unknown TLS hostname may be rejected during the handshake (curl exit 35); that is still a valid non-proxy result.
unknown_host_status="$(curl --silent --output /dev/null --write-out '%{http_code}' --insecure --resolve attacker.example:443:127.0.0.1 https://attacker.example/health || true)"
if [[ "$unknown_host_status" == "200" ]]; then
  echo "Caddy proxied a Host name that is not configured." >&2
  exit 1
fi
echo "PASS: an unconfigured Host is not proxied."

docker compose exec -T caddy sh -ec '
  test -s /data/caddy/pki/authorities/local/root.crt
  test -s /data/caddy/pki/authorities/local/root.key
'
echo "PASS: the local CA root certificate and private key remain in Caddy persistent storage."

caddy_inspect="$(docker inspect "$caddy_id")"
echo "Caddy runtime inspection summary:"
printf '%s' "$caddy_inspect" | jq '.[0] | {
  user: .Config.User,
  readonlyRootfs: .HostConfig.ReadonlyRootfs,
  capDrop: .HostConfig.CapDrop,
  capAdd: .HostConfig.CapAdd,
  securityOpt: .HostConfig.SecurityOpt,
  tmpfs: .HostConfig.Tmpfs,
  mounts: [.Mounts[] | {Destination, Type, RW}],
  portBindings: .HostConfig.PortBindings,
  networks: (.NetworkSettings.Networks | map_values({IPAddress: .IPAddress, Gateway: .Gateway}))
}'
printf '%s' "$caddy_inspect" | jq -e '
  .[0] as $container |
  $container.Config.User == "10001:10001" and
  $container.HostConfig.ReadonlyRootfs == true and
  (($container.HostConfig.CapDrop // []) | index("ALL") != null) and
  (($container.HostConfig.CapAdd // []) == ["CAP_NET_BIND_SERVICE"]) and
  (($container.HostConfig.SecurityOpt // []) | index("no-new-privileges:true") != null) and
  (($container.HostConfig.Tmpfs["/tmp"] // "") | contains("noexec"))
' >/dev/null

printf '%s' "$caddy_inspect" | jq -e '
  .[0] as $container |
  any($container.Mounts[]; .Destination == "/data" and .Type == "volume" and .RW == true) and
  any($container.Mounts[]; .Destination == "/config" and .Type == "volume" and .RW == true) and
  any($container.Mounts[]; .Destination == "/etc/caddy" and .Type == "bind" and .RW == false) and
  all($container.Mounts[]; .Destination != "/var/run/docker.sock" and .Destination != "/library")
' >/dev/null

printf '%s' "$caddy_inspect" | jq -e '
  .[0].HostConfig.PortBindings["80/tcp"][0].HostIp == "127.0.0.1" and
  .[0].HostConfig.PortBindings["443/tcp"][0].HostIp == "127.0.0.1" and
  .[0].HostConfig.PortBindings["443/udp"][0].HostIp == "127.0.0.1" and
  (.[0].NetworkSettings.Networks | keys | length) == 1 and
  ((.[0].NetworkSettings.Networks | keys[0]) | endswith("_ingress"))
' >/dev/null

docker inspect "$app_id" | jq -e '
  .[0] as $container |
  $container.HostConfig.PortBindings["5057/tcp"][0].HostIp == "127.0.0.1" and
  (($container.NetworkSettings.Networks | keys | length) == 2) and
  ([$container.NetworkSettings.Networks | keys[] | endswith("_folio")] | any) and
  ([$container.NetworkSettings.Networks | keys[] | endswith("_ingress")] | any) and
  all($container.Mounts[]; .Destination != "/data" and .Destination != "/config")
' >/dev/null

docker inspect "$db_id" | jq -e '
  .[0] as $container |
  (($container.NetworkSettings.Networks | keys | length) == 1) and
  ((($container.NetworkSettings.Networks | keys[0]) | endswith("_folio"))) and
  (($container.NetworkSettings.Ports | to_entries | map(.value // [] | length) | add // 0) == 0)
' >/dev/null

echo "PASS: Caddy is hardened, loopback-bound and isolated from backend-only MariaDB; the app retains loopback publishing and dual-network membership."
echo "All isolated Caddy ingress runtime checks passed."
