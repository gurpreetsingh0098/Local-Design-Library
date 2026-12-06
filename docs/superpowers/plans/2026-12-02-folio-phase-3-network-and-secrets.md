# Docker Network and Secret Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in, TLS-terminating Docker ingress path and service-scoped file-backed secrets without weakening Folio's loopback-only default.

**Architecture:** Keep the current direct app binding on host loopback and leave MariaDB unpublished. Add a Caddy `ingress` profile on a dedicated ingress network; only the app joins both ingress and backend networks, while database, worker and maintenance services remain backend-only. Move production credentials from environment values into Compose file secrets, with a small shared Node secret loader and an equivalent reader in the database maintenance script.

**Tech Stack:** Docker Compose, Caddy, Node.js 26, Express, MariaDB 11.4, TypeScript, Node test runner, GitHub Actions Docker/Chromium runtime workflow.

**External references:** [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/), [MariaDB Docker `_FILE` variables](https://mariadb.com/docs/server/server-management/automated-mariadb-deployment-and-administration/docker-and-mariadb/mariadb-server-docker-official-image-environment-variables), [Express behind proxies](https://expressjs.com/guide/behind-proxies/), [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https), [Caddy reverse-proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

**Spec:** [ADR-001 — Docker ingress and file-backed runtime secrets](../../decisions/ADR-001-docker-ingress-and-file-secrets.md) (Accepted 2026-12-06; implement only the approved scope and preserve the loopback-only default).

## Global Constraints

- Docker Compose remains the only supported application runtime; Docker Desktop Linux containers on Windows and Docker Engine/Compose on Linux remain the supported hosts.
- The existing application host binding remains `127.0.0.1`; MariaDB has no published host port.
- The `ingress` profile is opt-in. Caddy host ports 80/443 bind to loopback by default; public exposure requires an explicit `FOLIO_INGRESS_BIND` change to an externally reachable interface and firewall/router access.
- Express trusts only the exact stable Caddy container IP configured as `FOLIO_PROXY_IP` on the dedicated ingress subnet. `FOLIO_APP_PROXY_IP` is a separate static address for the app; both service addresses must be distinct usable hosts alongside the gateway. `FOLIO_PROXY_SUBNET` defines Docker network addressing only; it is not an Express trust range. Never trust all forwarded headers, all private networks, a proxy subnet, or a hop count.
- Phase 3 ingress addressing is IPv4-only and explicitly configured: `FOLIO_PROXY_SUBNET=10.255.240.0/24`, `FOLIO_PROXY_GATEWAY=10.255.240.1`, `FOLIO_PROXY_IP=10.255.240.2` and `FOLIO_APP_PROXY_IP=10.255.240.3` are documented starting values, not guaranteed conflict-free defaults. The operator must check the subnet against host, VPN and existing Docker routes and replace the subnet/gateway/Caddy/app values together if it overlaps. Parse the CIDR and all three addresses strictly; require gateway and Caddy IP to be distinct usable addresses inside the subnet, and require the app IP to be a further distinct usable address. Reject a gateway or Caddy IP outside the subnet, and require the gateway, Caddy IP and app IP to be neither equal to the network nor broadcast address. Reject a Caddy IP equal to the configured gateway or an app IP that collides with either. Require at least a /29 subnet. Set the gateway explicitly in Compose IPAM; do not rely on Docker's gateway auto-selection. Reject malformed values and fail closed for any address collision. Assign both services static addresses in Compose; do not rely on dynamic allocation for either ingress participant.
- Caddy is the only service attached to ingress besides the app. Database, worker and db-tools must not join that network.
- The ingress bridge must retain outbound DNS/HTTPS connectivity for Caddy's public ACME certificate issuance; do not set Compose `internal: true` on it. Public ACME also requires inbound externally reachable ports 80/443. Local/internal Caddy CA tests do not prove public ACME egress or reachability.
- The app is dual-homed on ingress and backend, so it can still use the non-internal ingress network for outbound traffic. This topology isolates backend-only services from Caddy but does not claim to deny outbound Internet access from the app; host egress filtering is outside this phase.
- Caddy is an internet-facing boundary: run it non-root with a read-only root filesystem, drop all capabilities and add only `NET_BIND_SERVICE` if required for container ports 80/443, enable `no-new-privileges`, bound `/tmp`, and leave only persistent `/data` and `/config` writable. Do not mount the Docker socket, host network/PID namespace or `/library`. Disable the admin API unless a reviewed reload need exists; never publish it. Pin a reviewed Caddy release by immutable image digest.
- The source image library remains read-only. App and worker retain non-root users, read-only root filesystems, dropped capabilities and `no-new-privileges`.
- Caddy `/data` is sensitive key storage, not a disposable cache: it contains managed certificate private keys and the local CA root key. Persist `/data` and `/config`; Phase 4 must back them up separately from SQL in an encrypted, access-restricted archive and restore them before ingress is re-enabled on a replacement host.
- Local/internal HTTPS clients do not automatically trust Caddy's container-local CA. Set Caddy's global `skip_install_trust` option; export only `root.crt`, verify its SHA-256 fingerprint and install it into each required host/browser/client trust store. Never copy or distribute `root.key`; it remains private in `/data`. Public ACME certificates do not require local-root trust installation.
- Secret files are host files mounted read-only under `/run/secrets`; Compose file secrets do not encrypt the host files or protect against host/Docker administrators.
- For file-sourced Compose secrets, `uid`, `gid` and `mode` overrides are ignored because Compose bind-mounts the source file. On Linux Docker Engine, verify source owner/group/mode/ACL against each non-root service identity. On Windows Docker Desktop with Linux containers, Windows ACLs and Docker Desktop file sharing govern host access; do not assume container UID/GID values map to Windows accounts or use container `stat` output as proof of host ACL enforcement. Restrict the host secret directory and verify the actual Docker Desktop behavior. Never widen host permissions to make a mount work.
- Secret values must not be placed in `.env`, image layers, build args, logs, command-line arguments, CI output or committed files. Exclude the host-only `secrets/` directory from Git and Docker build context.
- MariaDB initialization variables and their `_FILE` forms do not rotate an existing database user's password when a data volume already exists. DB rotation must explicitly update the database account and the secret file.
- The owner confirmed the real catalog migration complete on 2026-12-04; the one-time Windows exporter, SQLite importer and source-path remapper are retired by this repository cleanup.

## Review Focus

1. **Existing initialized MariaDB volume:** changing a password file alone must not be reported as successful DB credential rotation; the operator procedure must update the database account and restart dependents.
2. **Forwarded-header spoofing:** direct requests and untrusted containers must not change the effective client IP, host or protocol by supplying `X-Forwarded-*` headers.
3. **Ingress profile disabled:** a normal `docker compose up` must retain loopback-only access and must not start or publish Caddy.
4. **Local versus public TLS:** a localhost/internal Caddy certificate requires client trust of its local CA; public ACME issuance requires correct DNS and externally reachable ports 80/443.
5. **Missing or malformed secret files:** startup must fail closed with a useful message that never includes a secret value; files with a trailing newline must be read consistently.
6. **Host file permissions and container identities:** Compose file-secret `uid/gid/mode` overrides are ignored for file sources. On Linux Engine, verify actual source owner/group/mode/ACL against the `node` and maintenance UIDs/GIDs. On Windows Docker Desktop, verify host ACLs and service readability; do not assume Linux UIDs/GIDs map to Windows accounts or treat container `stat` output as an ACL check.
7. **Caddy runtime hardening:** verify the Caddy process uses a non-root UID/GID, root filesystem is read-only, only `NET_BIND_SERVICE` is added when needed, no-new-privileges is active, only `/data` and `/config` are writable persistent paths, `/tmp` is bounded, the admin API is not exposed, and no Docker socket/host namespace/original library mount exists. Prove it can still bind 80/443 and persist certificate/CA data.
8. **Ingress address validation:** malformed IPv4/CIDR values, an address outside the configured subnet, and network/broadcast/gateway addresses must fail before the profile starts; the exact configured Caddy address must be the peer address seen by the app.

---

### Task 1: File-backed credentials for the app, worker and maintenance path

**Files:**
- Create: `src/config/secrets.ts`
- Create: `tests/secrets.test.ts`
- Create: `tests/docker-secret-boundary.test.ts`
- Create: `scripts/verify-docker-secret-access.ps1`
- Modify: `src/database/database-config.ts`
- Modify: `server.ts`
- Modify: `scripts/docker-db-maintenance.sh`
- Modify: `compose.yaml`
- Modify: `.env.example`
- Modify: `.gitignore`
- Modify: `.dockerignore`
- Test: `tests/database-config.test.ts`
- Test: `tests/session.test.ts`
- Test: `tests/docker-only-deployment.test.ts`
- Modify: `.github/workflows/ci.yml` and `.github/workflows/runtime-smoke.yml`
- Modify: `README.md` and `docs/deployment/docker.md`

**Interfaces:**
- `readSecret(name: string, env?: NodeJS.ProcessEnv): string | undefined` reads `name_FILE` when configured. Direct `name` values are allowed only outside production for development/test compatibility; production requires the file form and rejects direct environment values. Supplying both forms is an error, even when the direct value is empty. Decode files as strict UTF-8, remove at most one final LF or CRLF, and reject empty or multi-line values. Missing, unreadable, malformed-UTF-8 and empty files fail without echoing the value or file contents.
- The app and worker receive `DB_PASSWORD_FILE=/run/secrets/db_password`; the app receives `AUTH_PASSWORD_FILE` and `SESSION_SECRET_FILE`; db-tools receives `MARIADB_ROOT_PASSWORD_FILE`.
- MariaDB receives its native `MARIADB_PASSWORD_FILE` and `MARIADB_ROOT_PASSWORD_FILE` initialization variables.

- [x] **Step 1: Write secret-loader tests.** Cover direct environment fallback outside production; production rejection of direct environment values and requirement for `*_FILE`; file reading; one trailing LF or CRLF; rejection of embedded or multiple line breaks; strict UTF-8 rejection; conflict when both forms are present (including an empty direct value); missing, empty and unreadable files. Assert error text never contains secret content.
- [x] **Step 2: Run the focused tests and verify RED.**

Run: `node --test tests/secrets.test.ts` on the test-only commit.
Expected: FAIL because the loader module and behavior did not exist yet.

**RED confirmed:** the initial test-only commit failed in application CI on the missing `src/config/secrets.ts` module.

- [x] **Step 3: Implement the minimal secret loader.** Use Node's standard filesystem API; do not add a dependency. Keep the function limited to resolving one named secret and return only its value.
- [x] **Step 4: Run the focused tests and verify GREEN.**

Run: `node --test tests/secrets.test.ts`.
Expected: PASS for every loader case.

**GREEN confirmed:** exact-head application CI passed the strict loader suite and complete project checks.

- [x] **Step 5: Wire the loader into application credentials.** Update the DB config, auth password and cookie signing key reads to use it. Preserve direct environment compatibility only outside production. Production app and worker startup must fail closed unless required credentials come from `*_FILE` paths; do not silently fall back to plaintext secret environment variables.
- [x] **Step 6: Wire Compose and the maintenance script.** Declare separate file-backed Compose secrets for DB password, MariaDB root password, sign-in password and session key; grant only the required secrets to each service. The maintenance script requires `MARIADB_ROOT_PASSWORD_FILE`, reads its single-line value without logging it, and writes a short-lived MariaDB client option file inside the existing size-bounded `/tmp` tmpfs. Create a private temporary directory and option file with mode `0700`/`0600`, use the documented option-file escaping for quotes and backslashes, pass `--defaults-file=<path>` as the first argument to `mariadb` and `mariadb-dump`, and remove the directory on exit. Do not use `MYSQL_PWD`, put the password in command-line arguments or leave a persistent credential file. Remove secret values from `.env.example`; ignore `secrets/` in Git and Docker build context.
- [x] **Step 7: Extend regression tests.** Assert that production app/worker reject direct secret environment values and use only required `*_FILE` paths; app/worker do not receive the MariaDB root secret; db-tools does not receive app sign-in/session secrets; secret paths are read-only mounts; and no Compose service has literal secret values in its environment. Add a shell-script regression check that the password is not passed as an argument or `MYSQL_PWD` environment variable, that `--defaults-file` is the first MariaDB client argument, and that the temporary option file uses restrictive permissions and cleanup. On Linux Docker Engine, verify granted-secret readability and unmounted-secret absence under the actual non-root UIDs/GIDs. Add a separate Docker Desktop for Windows acceptance check for the same service-scoped mounts and host ACL setup; do not assume Linux UIDs/GIDs map to Windows accounts or treat container `stat` output as proof of Windows ACL enforcement. Do not rely on Compose `uid/gid/mode` overrides for file-source permissions.
- [x] **Step 8: Run the focused integration tests.**

Run: `node --test tests/secrets.test.ts tests/database-config.test.ts tests/session.test.ts tests/docker-only-deployment.test.ts`.
Expected: PASS.

**Exact-head verification:** PR #299 passed [application CI #47612659935](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47612659935), [MariaDB/Chromium and Docker runtime #47612659909](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47612659909), [full-history secret scan #47612659991](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47612659991), and [advisory Biome lint #47612659932](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47612659932). The Docker run exercises backup/restore with a root password containing a quote and backslash.

**Owner-only Windows acceptance — service-scope verifier RUN/PASS; NTFS ACL review separate:** the owner ran `powershell -ExecutionPolicy Bypass -File .\\scripts\\verify-docker-secret-access.ps1` on Docker Desktop on 2026-12-06. The complete output confirmed required/forbidden mounts, read-only flags and readability for app, worker, MariaDB and maintenance. This does not independently inspect the host's NTFS ACL entries; verify those Windows ACL grants separately before claiming host ACL acceptance.

- [x] **Step 9: Commit Task 1.**

```bash
Implemented and squash-merged in [PR #299](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/299) as `98682ebc31ce810d47850e5d8c4c5b4cdac148b7` from exact head `935bb719a757957b90b87b3c6ee9791558b1be7e`. The merged 17-file scope includes `tests/docker-secret-boundary.test.ts`, the Windows acceptance script, CI/runtime smoke fixtures and deployment docs.

The Task 1 automated acceptance criteria are satisfied. The owner-run Windows Docker Desktop service-scope verifier subsequently passed on 2026-12-06; a separate review of the actual NTFS ACL entries remains an owner action. Do not claim the full production-readiness exit gate until that host review and the ingress subnet route preflight are complete.
```

### Task 2: Isolated Caddy ingress, exact proxy trust and runtime verification

**Files:**
- Create: `caddy/Caddyfile` (global `skip_install_trust` option) and `caddy/entrypoint.sh` (fail-closed proxy/cookie startup validation)
- Modify: `compose.yaml`, `server.ts` and `src/security/trusted-proxy.ts`
- Modify: `.env.example` (safe false defaults and the static Caddy/app ingress tuple)
- Modify: `tests/docker-only-deployment.test.ts`, `tests/trusted-proxy.test.ts` and `tests/session.test.ts`
- Create: `tests/caddy-ingress-smoke.test.ts` and `.github/scripts/smoke-caddy-ingress.sh`
- Modify: `.github/workflows/runtime-smoke.yml`

**Interfaces:**
- Compose profile name: `ingress`; enabling it requires `docker compose --profile ingress up`.
- `FOLIO_DOMAIN` selects the Caddy site address. Default to `localhost` for a local integration test; no real public domain is assumed.
- `FOLIO_INGRESS_BIND` defaults to `127.0.0.1`; public use requires an explicit operator change to a reachable interface.
- `FOLIO_PROXY_SUBNET` is a strict IPv4 CIDR used only for Docker IPAM; `FOLIO_PROXY_GATEWAY` is the explicit IPv4 gateway in `networks.ingress.ipam.config.gateway`; `FOLIO_PROXY_IP` is Caddy's static IPv4 address; and `FOLIO_APP_PROXY_IP` is the app's separate static IPv4 address. The documented starting values are `10.255.240.0/24`, `10.255.240.1`, `10.255.240.2` and `10.255.240.3`; replace all four values together if the host/VPN/Docker route preflight finds an overlap. Validate the subnet and all three addresses before startup: the gateway, Caddy and app IPs must be distinct usable addresses within the subnet, not its network or broadcast address; reject malformed, out-of-subnet and colliding values. Require at least a /29 subnet. The gateway must be explicit in Compose; never rely on automatic gateway selection. Route-overlap avoidance remains an operator preflight, not a promise of route discovery from inside the container.
- `compose.yaml` interpolates these app settings from `.env`, defaulting to the safe loopback HTTP mode:

  ```yaml
  SESSION_COOKIE_SECURE: "${SESSION_COOKIE_SECURE:-false}"
  TRUST_PROXY: "${TRUST_PROXY:-false}"
  FOLIO_PROXY_IP: "${FOLIO_PROXY_IP:-10.255.240.2}"
  FOLIO_APP_PROXY_IP: "${FOLIO_APP_PROXY_IP:-10.255.240.3}"
  ```

  `.env.example` documents `SESSION_COOKIE_SECURE=false` and `TRUST_PROXY=false` as the local defaults, plus replaceable sample values `FOLIO_PROXY_SUBNET=10.255.240.0/24`, `FOLIO_PROXY_GATEWAY=10.255.240.1`, `FOLIO_PROXY_IP=10.255.240.2` and `FOLIO_APP_PROXY_IP=10.255.240.3` for ingress. These are not claimed to be collision-free; perform the host/VPN/Docker route preflight and replace all four values together if needed. The supported configurations are exactly: (a) loopback HTTP: `TRUST_PROXY=false`, `SESSION_COOKIE_SECURE=false`; or (b) Caddy TLS ingress: `TRUST_PROXY` equals the exact static `FOLIO_PROXY_IP`, `FOLIO_PROXY_IP` is a valid IPv4 address in the configured subnet, and `SESSION_COOKIE_SECURE=true`. Pass `FOLIO_PROXY_IP` separately to the app so startup can verify the exact match. Reject every mismatched pair, malformed address, boolean `true`, subnet or hop-count trust value before the app listens. `FOLIO_PROXY_SUBNET` is used only for Docker network addressing and must never be passed to Express as a trust range.
- Caddy's host HTTP/HTTPS bindings default to `127.0.0.1:80` and `127.0.0.1:443`. Public deployment requires an explicit bind change to an externally reachable interface while retaining ports 80/443 for the normal ACME HTTP/TLS challenges.

- [x] **Step 1: Write the failing ingress contract and runtime tests first.** Assert that the ingress bridge retains external connectivity and is not declared internal-only; assert Compose explicitly sets `FOLIO_PROXY_GATEWAY` as the IPAM gateway and that Caddy's static address is separately set; also assert that Caddy alone uses ingress apart from the app. Record that public ACME reachability is a separate operator acceptance check, not proven by a local-CA smoke test. Assert that Compose interpolates `TRUST_PROXY` and `SESSION_COOKIE_SECURE` with safe `false` defaults, and add configuration tests for the only two supported pairs (loopback HTTP false/false and Caddy TLS exact-proxy-IP/true). Reject proxy trust without a Secure cookie, Secure cookie without the configured Caddy proxy, mismatched `TRUST_PROXY`/`FOLIO_PROXY_IP`, malformed IPs, `true`, subnets and hop counts. Assert that Caddy is profile-gated, host bindings default to loopback, the app remains loopback-published, MariaDB has no host ports, and only the app and Caddy join ingress. Assert the Caddy container security contract (non-root, read-only root filesystem, `cap_drop: ALL`, only `NET_BIND_SERVICE` if required, no-new-privileges, bounded `/tmp`, persistent writable `/data` and `/config`, no admin API publication, no Docker socket/host namespace/library mount). Add fail-closed configuration tests for malformed IPv4/CIDR values, gateway or Caddy IP outside the subnet, subnet/network/broadcast addresses, gateway/Caddy IP collisions, and gateway omission. Add a Docker smoke fixture that creates dummy secret files, starts the localhost TLS ingress, verifies a Secure session cookie and Caddy-to-app routing, and sends forged `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` values through a disposable echo upstream. Assert Caddy overwrites all three with transport/host-derived values, an unconfigured Host is not proxied, and the app's direct endpoint cannot trust spoofed headers from a backend-only peer.
- [x] **Step 2: Run the focused tests and verify RED.**

Run: `node --test tests/docker-only-deployment.test.ts` and the new ingress Docker smoke scenario.
Expected: FAIL because the ingress profile, proxy network and Caddy container do not exist yet.

- [x] **Step 3: Implement the ingress network contract.** Give app both backend and ingress membership with its validated static `FOLIO_APP_PROXY_IP`; keep MariaDB, worker and maintenance services on backend only. Give Caddy only ingress membership and its validated static `FOLIO_PROXY_IP`; ensure both static addresses are inside the strict IPv4 IPAM subnet, distinct from one another and the gateway, and neither is the network or broadcast address. Configure the ingress IPAM `gateway` explicitly from `FOLIO_PROXY_GATEWAY`; require at least a /29 subnet so the gateway and both services fit. Keep the ingress bridge externally connected (never internal-only) so Caddy can resolve and reach public ACME services; record public DNS, outbound ACME access and inbound port 80/443 reachability as operator prerequisites. Do not claim that the backend network blocks app egress while the app is also attached to ingress. Keep database host ports unpublished and preserve the existing loopback app binding.
- [x] **Step 4: Add the Caddy reverse-proxy service.** Gate it behind the `ingress` profile, proxy only to `app:5057`, persist its data/config volumes, and pin a reviewed Caddy release by immutable image digest. Run it non-root with a read-only root filesystem, `cap_drop: [ALL]` and only `NET_BIND_SERVICE` added if required for container ports 80/443, `no-new-privileges`, bounded `/tmp`, writable persistent `/data` and `/config`, and no Docker socket, host namespace or library mount. Set the global Caddyfile option `skip_install_trust` so the container never attempts to mutate a host trust store. Disable the admin API unless a reviewed reload requirement exists. Keep its default host bindings at `127.0.0.1:80` and `127.0.0.1:443` so the documented local HTTPS and public ACME flows use the standard HTTP/HTTPS ports. Rely on Caddy's normal forwarded-header handling; do not add an unreviewed CDN/upstream proxy mode in this phase.
- [x] **Step 5: Make proxy trust and cookie security fail closed as one configuration.** Change the server default to `false`; validate `FOLIO_PROXY_SUBNET`, `FOLIO_PROXY_GATEWAY`, `FOLIO_PROXY_IP` and `FOLIO_APP_PROXY_IP` before startup and, when ingress is configured, accept only the exact configured `FOLIO_PROXY_IP`. Require `SESSION_COOKIE_SECURE=true` whenever an exact proxy IP is trusted, and require `TRUST_PROXY=false` when `SESSION_COOKIE_SECURE=false`. Also reject `SESSION_COOKIE_SECURE=true` without the configured exact Caddy proxy. Reject mismatched `TRUST_PROXY`/`FOLIO_PROXY_IP`, malformed values, subnet, boolean-true and hop-count trust configurations before listening. Verify the actual socket peer address is the configured Caddy IP. Interpolate both settings from `.env` with `false` defaults so the ordinary loopback HTTP deployment remains unchanged.
- [x] **Step 6: Wire the Docker runtime smoke fixture.** Use disposable secret files and isolated Compose project names. Exercise the default loopback HTTP configuration (`TRUST_PROXY=false`, `SESSION_COOKIE_SECURE=false`) and the Caddy TLS ingress configuration (exact `TRUST_PROXY`/`FOLIO_PROXY_IP` match and `SESSION_COOKIE_SECURE=true`) separately; prove mismatched combinations fail before the app listens. For ingress use Caddy's localhost certificate and an insecure test client rather than public DNS or a public ACME endpoint. Verify Caddy local-CA issuance creates `/data/caddy/pki/authorities/local/root.crt`, the container uses `skip_install_trust`, and no `root.key` is exported or mounted to clients. Host/browser trust installation remains an explicit operator acceptance check. Verify forged `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` values are replaced by Caddy based on the actual request; reject an unconfigured Host; prove the app observes Caddy's exact configured IPv4 socket address and direct requests from a backend-only peer are not trusted; verify the Secure cookie, Caddy's non-root/read-only/capability boundary, no published DB port, and that Caddy cannot reach the backend-only DB network.
- [x] **Step 7: Run unit, structural and Docker tests and verify GREEN.**

Run: `node --test tests/docker-only-deployment.test.ts tests/session.test.ts`, then the Docker Compose deployment smoke job in GitHub Actions.
Expected: the default profile remains loopback-only; ingress succeeds only when explicitly enabled; MariaDB has no host port and is unreachable from the Caddy-only network.

- [x] **Step 8: Commit Task 2.**

```bash
git add Caddyfile compose.yaml server.ts .env.example tests/docker-only-deployment.test.ts tests/runtime-smoke.test.ts .github/workflows/runtime-smoke.yml tests/session.test.ts
git commit -m "feat(security): add opt-in isolated Caddy ingress"
```

**Task 2 exact-head verification — MERGED — VERIFIED:** PR #301 squash-merged to `main` as `67627cddfe467dd2a13e70ecae3613a5a479f7e7` from exact tested head `7601f70f33f6ab5ea1d8d83c806db66ba6b801c6`. Its application CI [#47664836379](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836379), MariaDB/Chromium and Caddy Docker runtime [#47664836438](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836438), full-history secret scan [#47664836413](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836413), and advisory Biome [#47664836363](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836363) all passed. Runtime coverage includes separate static app/Caddy IPs, forwarded-header replacement, Secure session cookies on Caddy HTTPS, rejection of spoofed HTTPS from direct and backend-only peers, unknown-host rejection, local-CA key/certificate persistence, loopback publishing, service hardening and backend isolation.

### Task 3: Operator setup, rotation and recovery instructions

**Files:**
- Modify: `docs/deployment/docker.md`
- Modify: `.env.example`
- Modify: `docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md`
- Modify: `docs/roadmap/MASTER-ROADMAP.md` and `docs/DEVELOPMENT-CHECKPOINT.md`
- Create: `tests/docker-operator-docs.test.ts` and `docs/DEVELOPMENT-CHECKPOINT.md`
- Create: `tests/docker-operator-docs.test.ts`

- [x] **Step 1: Document local secret-file provisioning.** Explain the four file names, safe generation, Linux owner/group/mode requirements, Windows Docker Desktop host ACL behavior, ignored path, backup/recovery of secret files, missing-file failure, and that Compose file secrets do not encrypt host storage.
- [x] **Step 2: Document secret rotation.** Separate DB account rotation (SQL credential update plus secret-file replacement and dependent container recreation) from sign-in password rotation and session-secret rotation (which invalidates existing sessions). Include safe rollback if a recreated service cannot authenticate.
- [x] **Step 3: Document the opt-in ingress profile.** Explain the default loopback bindings, the required explicit profile, strict IPv4 subnet/gateway/static proxy address validation, reserved-address rejection, and the operator preflight to avoid host/VPN/Docker route overlap, secure-cookie and trusted-proxy configuration, local CA export, fingerprint verification, and public DNS/firewall/80/443 requirements. For local/internal HTTPS, document this client-trust procedure:

  1. Export only the public root certificate: `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./folio-caddy-root.crt`.
  2. Verify its SHA-256 fingerprint before installing trust. Windows: `certutil -hashfile .\\folio-caddy-root.crt SHA256`; Linux: `sha256sum ./folio-caddy-root.crt`.
  3. Windows (elevated terminal): `certutil -addstore -f "ROOT" .\\folio-caddy-root.crt`.
  4. Linux: `sudo install -m 0644 ./folio-caddy-root.crt /usr/local/share/ca-certificates/folio-caddy-root.crt && sudo update-ca-certificates`.
  5. Install it in a browser-specific trust store as well when that browser does not use the OS trust store. Remove the old root from client trust stores before importing a replacement after CA loss/rotation.

  The Caddy global `skip_install_trust` option prevents container-side trust-store installation. Never copy or distribute `/data/caddy/pki/authorities/local/root.key`; it remains protected in the Caddy data volume. Public ACME certificates do not require this local root installation. Do not add a real domain or public host binding to the example file.
- [x] **Step 4: Document boundaries and recovery.** State that Caddy terminates TLS, proxy-to-app traffic remains inside the single-host Docker network, DB is never published, app and worker are not directly public, originals remain read-only, and secret files/DB/library/Caddy state require separate recovery paths. Explain that Caddy `/data` includes certificate private keys and the local CA root key, so Phase 4 must protect its backup with encryption and restricted access; restore this volume before ingress starts, or perform the documented client re-trust procedure if the CA key is lost. Explain that file-sourced Compose secrets bind-mount host files and `uid/gid/mode` overrides are ignored: Linux hosts rely on source owner/group/mode/ACL, while Windows Docker Desktop uses Windows ACLs and its host file-sharing context, not a Linux UID-to-Windows-account mapping.
- [x] **Step 5: Run documentation/roadmap assertions and the full quality gate.** Completed on exact PR #301 head `7601f70f33f6ab5ea1d8d83c806db66ba6b801c6`: CI #47664836379 and Runtime #47664836438 passed; full-history secret scan #47664836413 and advisory Biome #47664836363 passed.

Run: `npm run check` plus `docker compose config --quiet` and `docker compose --profile ingress config --quiet` using disposable secret fixtures.
Expected: all source, test, asset and Compose checks pass; documentation describes exactly the behavior verified by the runtime smoke test.

- [x] **Step 6: Commit Task 3.**

The operator runbook, documentation contract test, readiness register, master roadmap, Phase 3 plan and checkpoint are committed on the PR #301 topic branch. They remain part of this same reviewable Phase 3 change; no local `.env` or secret material is included.

```bash
git add docs/deployment/docker.md .env.example docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md docs/roadmap/MASTER-ROADMAP.md
git commit -m "docs(docker): document ingress and secret rotation"
```

---

## Plan self-review

- **Spec coverage:** each Phase 3 requirement is mapped: safe loopback default (Tasks 2–3), TLS/reverse proxy (Tasks 2–3), service-scoped file secrets (Task 1), trusted proxy and cookies (Tasks 2–3), rotations/recovery/firewall (Task 3), no published DB port and network isolation (Tasks 2–3).
- **Scope boundary:** no public domain, DNS change, firewall edit, cloud account, external secrets manager or database-volume migration is included in this phase. The one-time legacy catalog migration utilities were retired separately after the owner-confirmed cutover.
- **Tests:** source-level secret and proxy unit tests; Compose structure tests; Docker runtime tests with dummy secrets and a local Caddy certificate. Proxy tests use a disposable echo upstream to inspect all three forwarded headers without adding a production diagnostic endpoint. Caddy runtime tests verify non-root/read-only/capability constraints as well as certificate persistence. Public ACME issuance is an operator prerequisite, not a CI dependency.
- **Known limit:** Compose file secrets are bind-mounted host files. They reduce environment-variable exposure and scope container access, but do not protect against a host/Docker administrator or provide encrypted secret storage.

## Execution handoff

This plan is authorized by the owner-accepted ADR-001 (2026-12-06). Task 1 (file-backed credentials), Task 2 (isolated Caddy ingress, exact proxy trust, Secure-cookie pairing and backend-peer spoofing coverage) and Task 3 (operator setup, rotation and recovery) are MERGED — VERIFIED in PRs #299 and #301. PR #301 squash-merged as `67627cddfe467dd2a13e70ecae3613a5a479f7e7` from exact tested head `7601f70f33f6ab5ea1d8d83c806db66ba6b801c6`; application CI #47664836379, Runtime #47664836438, full-history secret scan #47664836413 and Biome #47664836363 passed. The owner-run Windows service-scope verifier passed, while review of actual host NTFS ACL entries and host/VPN route overlap remain separate owner checks. Keep public/LAN ingress disabled until these owner checks and the remaining production-readiness exit gates are complete.
