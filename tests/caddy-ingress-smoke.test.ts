import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Docker runtime workflow runs an isolated Caddy ingress smoke test', () => {
  const workflow = readFileSync(path.join(root, '.github/workflows/runtime-smoke.yml'), 'utf8');
  const scriptPath = path.join(root, '.github/scripts/smoke-caddy-ingress.sh');

  assert.match(workflow, /scripts\/smoke-caddy-ingress\.sh/,
    'the Runtime workflow must execute the ingress smoke script');
  assert.ok(existsSync(scriptPath), 'the isolated Caddy ingress smoke script must exist');

  const script = readFileSync(scriptPath, 'utf8');
  for (const pattern of [
    /docker compose --profile ingress/,
    /FOLIO_PROXY_IP=10\.255\.240\.2/,
    /FOLIO_APP_PROXY_IP=10\.255\.240\.3/,
    /TRUST_PROXY=10\.255\.240\.2/,
    /SESSION_COOKIE_SECURE=true/,
    /X-Forwarded-For/,
    /X-Forwarded-Host/,
    /X-Forwarded-Proto/,
    /ldl_session=.*secure/i,
    /root\.crt/,
    /root\.key/,
    /ReadonlyRootfs/,
    /CAP_NET_BIND_SERVICE/,
    /NetworkSettings\.Networks/,
    /Caddy runtime inspection summary/,
    /app_ingress_ip/,
    /caddy_ingress_ip/,
    /docker exec "\$echo_name" node --input-type=module/,
    /All isolated Caddy ingress runtime checks passed/,
    /folio_network=/,
    /docker run --rm \\\n  --network "\$folio_network" \\\n  --user node \\\n  --entrypoint node/,
    /X-Forwarded-Proto/,
    /backend-only peer/,
    /response\.headers\.getSetCookie\(\)/,
    /redirect: "manual"/,
    /setCookies\.some\(\(cookie\) => cookie\.startsWith\("ldl_session="\)\)/,
    /backend-only peer did not receive a session cookie/,
    /setCookies\.some/,
    /unknown_host_status=.*\\|\\| true/,
    /docker compose --profile ingress down/,
  ]) {
    assert.match(script, pattern);
  }
});
