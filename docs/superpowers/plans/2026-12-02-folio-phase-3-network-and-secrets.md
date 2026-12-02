# Docker Network and Secret Boundary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in, TLS-terminating Docker ingress path and service-scoped file-backed secrets without weakening Folio's loopback-only default.

**Architecture:** Keep the current direct app binding on host loopback and leave MariaDB unpublished. Add a Caddy `ingress` profile on a dedicated ingress network; only the app joins both ingress and backend networks, while database, worker and maintenance services remain backend-only. Move production credentials from environment values into Compose file secrets, with a small shared Node secret loader and an equivalent reader in the database maintenance script.

**Tech Stack:** Docker Compose, Caddy, Node.js 26, Express, MariaDB 11.4, TypeScript, Node test runner, GitHub Actions Docker/Chromium runtime workflow.

**Spec:** [ADR-001 — Docker ingress and file-backed runtime secrets](../../decisions/ADR-001-docker-ingress-and-file-secrets.md) (Proposed architecture; implement only after the ADR is reviewed).

## Global Constraints

- Docker Compose remains the only supported application runtime; Docker Desktop Linux containers on Windows and Docker Engine/Compose on Linux remain the supported hosts.
- The existing application host binding remains `127.0.0.1`; MariaDB has no published host port.
- The `ingress` profile is opt-in. Caddy host ports bind to loopback by default; public binding and ports 80/443 require explicit operator edits.
- Express trusts only the fixed Caddy proxy address configured on the dedicated ingress subnet. Never trust all forwarded headers, all private networks, or a hop count.
- Caddy is the only service attached to ingress besides the app. Database, worker, db-tools and catalog-tools must not join that network.
- The source image library remains read-only. App and worker retain non-root users, read-only root filesystems, dropped capabilities and `no-new-privileges`.
- Secret files are host files mounted read-only under `/run/secrets`; Compose file secrets do not encrypt the host files or protect against host/Docker administrators.
- Secret values must not be placed in `docker.env`, image layers, build args, logs, command-line arguments, CI output or committed files. Exclude the host-only `secrets/` directory from Git and Docker build context.
- MariaDB initialization variables and their `_FILE` forms do not rotate an existing database user's password when a data volume already exists. DB rotation must explicitly update the database account and the secret file.
- Preserve the one-time legacy Windows catalog exporter and path remapper until the user's real catalog migration is verified.

## Review Focus

1. **Existing initialized MariaDB volume:** changing a password file alone must not be reported as successful DB credential rotation; the operator procedure must update the database account and restart dependents.
2. **Forwarded-header spoofing:** direct requests and untrusted containers must not change the effective client IP, host or protocol by supplying `X-Forwarded-*` headers.
3. **Ingress profile disabled:** a normal `docker compose up` must retain loopback-only access and must not start or publish Caddy.
4. **Local versus public TLS:** a localhost/internal Caddy certificate requires client trust of its local CA; public ACME issuance requires correct DNS and externally reachable ports 80/443.
5. **Missing or malformed secret files:** startup must fail closed with a useful message that never includes a secret value; files with a trailing newline must be read consistently.

---

### Task 1: File-backed credentials for the app, worker and maintenance path

**Files:**
- Create: `src/config/secrets.ts`
- Create: `tests/secrets.test.ts`
- Modify: `src/database/database-config.ts`
- Modify: `server.ts`
- Modify: `scripts/docker-db-maintenance.sh`
- Modify: `compose.yaml`
- Modify: `docker.env.example`
- Modify: `.gitignore`
- Modify: `.dockerignore`
- Test: `tests/database-config.test.ts`
- Test: `tests/session.test.ts`
- Test: `tests/docker-only-deployment.test.ts`

**Interfaces:**
- `readSecret(name: string, env?: NodeJS.ProcessEnv): string | undefined` reads `name_FILE` when configured, otherwise the direct `name` value for non-Compose development/test compatibility. Supplying both forms is an error. A file value is UTF-8 with one final LF or CRLF removed; an empty/missing/unreadable file is an error without echoing its contents.
- The app, worker and catalog-tools receive `DB_PASSWORD_FILE=/run/secrets/db_password`; the app receives `AUTH_PASSWORD_FILE` and `SESSION_SECRET_FILE`; db-tools receives `MARIADB_ROOT_PASSWORD_FILE`.
- MariaDB receives its native `MARIADB_PASSWORD_FILE` and `MARIADB_ROOT_PASSWORD_FILE` initialization variables.

- [ ] **Step 1: Write secret-loader tests.** Cover direct environment fallback, file reading, single trailing newline removal, file precedence conflict, missing file, empty file and read failure. Assert error text never contains secret content.
- [ ] **Step 2: Run the focused tests and verify RED.**

Run: `node --test tests/secrets.test.ts`
Expected: FAIL because the loader module and behavior do not exist yet.

- [ ] **Step 3: Implement the minimal secret loader.** Use Node's standard filesystem API; do not add a dependency. Keep the function limited to resolving one named secret and return only its value.
- [ ] **Step 4: Run the focused tests and verify GREEN.**

Run: `node --test tests/secrets.test.ts`
Expected: PASS for every loader case.

- [ ] **Step 5: Wire the loader into application credentials.** Update the DB config, auth password and cookie signing key reads to use it. Preserve development/test environment compatibility. Production Compose must provide only `*_FILE` paths.
- [ ] **Step 6: Wire Compose and the maintenance script.** Declare separate file-backed Compose secrets for DB password, MariaDB root password, sign-in password and session key; grant only the required secrets to each service. Update the maintenance shell reader without printing or passing the secret as a CLI argument. Remove secret values from `docker.env.example`; ignore `secrets/` in Git and Docker build context.
- [ ] **Step 7: Extend regression tests.** Assert that the app/worker do not receive the MariaDB root secret, db-tools does not receive app sign-in/session secrets, secret paths are read-only mounts, and no Compose service has the literal secret values in its environment.
- [ ] **Step 8: Run the focused integration tests.**

Run: `node --test tests/secrets.test.ts tests/database-config.test.ts tests/session.test.ts tests/docker-only-deployment.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit Task 1.**

```bash
git add src/config/secrets.ts tests/secrets.test.ts src/database/database-config.ts server.ts scripts/docker-db-maintenance.sh compose.yaml docker.env.example .gitignore .dockerignore tests/database-config.test.ts tests/session.test.ts tests/docker-only-deployment.test.ts
git commit -m "feat(security): load Compose credentials from secret files"
```

### Task 2: Isolated Caddy ingress and exact proxy trust

**Files:**
- Create: `Caddyfile`
- Modify: `compose.yaml`
- Modify: `server.ts`
- Modify: `docker.env.example`
- Modify: `tests/docker-only-deployment.test.ts`
- Test: `tests/session.test.ts`

**Interfaces:**
- Compose profile name: `ingress`; enabling it requires `docker compose --profile ingress up`.
- `FOLIO_DOMAIN` selects the Caddy site address. Default to `localhost` for a local test; no real public domain is assumed.
- `FOLIO_PROXY_SUBNET` and `FOLIO_PROXY_IP` configure a dedicated ingress subnet and stable Caddy address. The default subnet must be documented as replaceable when it overlaps a host, VPN or existing Docker route.
- `TRUST_PROXY` defaults to `false`; an ingress operator sets it to the exact `FOLIO_PROXY_IP`. The server passes that address/subnet to Express, not `true` or a numeric hop count.
- Caddy's host HTTP/HTTPS bindings default to loopback on ports 8080/8443. Public deployment requires explicit bind/port changes to an externally reachable interface and ports 80/443.

- [ ] **Step 1: Add Compose contract tests.** Assert that Caddy is profile-gated, host bindings default to loopback, app remains loopback-published, database has no host ports, and only the app and Caddy join ingress.
- [ ] **Step 2: Run the focused test and verify RED.**

Run: `node --test tests/docker-only-deployment.test.ts`
Expected: FAIL on the missing ingress profile/network contract.

- [ ] **Step 3: Implement network segmentation and the Caddy profile.** Give app both backend and ingress membership; keep MariaDB, worker and maintenance services on backend only. Give Caddy only ingress membership and a stable address. Persist Caddy data/config volumes and make its configuration read-only.
- [ ] **Step 4: Add a minimal Caddy reverse-proxy site.** Proxy only to `app:5057`, preserve Caddy's safe forwarded-header behavior, use a reviewed Caddy version pinned by immutable image digest, and do not add a CDN/upstream proxy mode in this phase.
- [ ] **Step 5: Make proxy trust fail closed.** Change the server default to `false`; accept only the explicitly configured proxy IP/subnet. Remove the production one-hop fallback. Keep `SESSION_COOKIE_SECURE=false` for the default HTTP loopback mode and require the operator to set it to `true` for HTTPS ingress.
- [ ] **Step 6: Run unit/contract tests and verify GREEN.**

Run: `node --test tests/docker-only-deployment.test.ts tests/session.test.ts`
Expected: PASS; normal Compose remains loopback-only and proxy trust is disabled unless explicitly configured.

- [ ] **Step 7: Commit Task 2.**

```bash
git add Caddyfile compose.yaml server.ts docker.env.example tests/docker-only-deployment.test.ts tests/session.test.ts
git commit -m "feat(security): add opt-in isolated Caddy ingress"
```

### Task 3: Prove both runtime modes in Docker CI

**Files:**
- Modify: `.github/workflows/runtime-smoke.yml`
- Modify: `tests/runtime-smoke.test.ts`
- Modify: `tests/docker-only-deployment.test.ts`

**Interfaces:**
- The CI Docker job creates disposable secret files under `$RUNNER_TEMP`; it must not print their values or upload them as artifacts.
- The existing default-mode smoke test continues to run with no ingress profile and only loopback host bindings.
- The ingress-mode smoke test starts Caddy with a local `localhost` certificate, exercises a real HTTPS request through the proxy and checks secure-cookie/proxy-header behavior without requiring public DNS or contacting a public CA.
- Both modes use separate Compose project names/isolated volumes so the test cannot touch an operator's or another job's data.

- [ ] **Step 1: Add the integration assertions.** Include Caddy health/TLS reachability, redirect/forwarded-protocol behavior, login cookie `Secure`, spoofed forwarded-header rejection, app-to-proxy route success, no DB host port, and no proxy-to-database network path.
- [ ] **Step 2: Run the new Docker integration test against the pre-change stack and verify RED.**

Run: the dedicated ingress smoke command added to the runtime workflow.
Expected: FAIL because no ingress profile or secret-file contract exists yet.

- [ ] **Step 3: Implement the Docker CI fixture.** Generate dummy secrets under the runner temp directory, validate the inactive default profile and active ingress profile, and clean up both Compose projects on success or failure.
- [ ] **Step 4: Run the workflow and verify GREEN.**

Run: GitHub Actions `CI`, `MariaDB server, indexing and SQLite import`, `Docker Compose deployment smoke test`, and `Full-history secret scan` on the exact PR head.
Expected: all required checks pass; the Docker job proves both modes without public network exposure or production credentials.

- [ ] **Step 5: Commit Task 3.**

```bash
git add .github/workflows/runtime-smoke.yml tests/runtime-smoke.test.ts tests/docker-only-deployment.test.ts
git commit -m "test(security): verify default and proxied Compose modes"
```

### Task 4: Operator setup, rotation and recovery instructions

**Files:**
- Modify: `docs/deployment/docker.md`
- Modify: `docker.env.example`
- Modify: `docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md`
- Modify: `docs/roadmap/MASTER-ROADMAP.md`

- [ ] **Step 1: Document local secret-file provisioning.** Explain the four file names, safe generation, host ACLs, ignored path, backup/recovery of secret files, missing-file failure, and that Compose file secrets do not encrypt host storage.
- [ ] **Step 2: Document secret rotation.** Separate DB account rotation (SQL credential update plus secret-file replacement and dependent container recreation) from sign-in password rotation and session-secret rotation (which invalidates existing sessions). Include safe rollback if a recreated service cannot authenticate.
- [ ] **Step 3: Document the opt-in ingress profile.** Explain the default loopback bindings, the required explicit profile, the proxy subnet/address, secure cookie and trusted-proxy configuration, Caddy local CA trust, and public DNS/firewall/80/443 requirements. Do not add a real domain or public host binding to the example file.
- [ ] **Step 4: Document boundaries and recovery.** State that Caddy terminates TLS, proxy-to-app traffic remains inside the single-host Docker network, DB is never published, app and worker are not directly public, originals remain read-only, and secret files/DB/library require separate recovery paths.
- [ ] **Step 5: Run documentation/roadmap assertions and the full quality gate.**

Run: `npm run check` plus `docker compose --env-file docker.env config --quiet` and `docker compose --env-file docker.env --profile ingress config --quiet` using disposable secret fixtures.
Expected: all source, test, asset and Compose checks pass; documentation describes exactly the behavior verified by the runtime smoke test.

- [ ] **Step 6: Commit Task 4.**

```bash
git add docs/deployment/docker.md docker.env.example docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md docs/roadmap/MASTER-ROADMAP.md
git commit -m "docs(docker): document ingress and secret rotation"
```

---

## Plan self-review

- **Spec coverage:** each Phase 3 requirement is mapped: safe loopback default (Tasks 2–3), TLS/reverse proxy (Tasks 2–3), service-scoped file secrets (Task 1), trusted proxy and cookies (Tasks 2–3), rotations/recovery/firewall (Task 4), no published DB port and network isolation (Tasks 2–3).
- **Scope boundary:** no public domain, DNS change, firewall edit, cloud account, external secrets manager, database-volume migration, or removal of one-time legacy catalog migration tools is part of this plan.
- **Tests:** source-level secret and proxy unit tests; Compose structure tests; Docker runtime tests with dummy secrets and a local Caddy certificate. Public ACME issuance is an operator prerequisite, not a CI dependency.
- **Known limit:** Compose file secrets are bind-mounted host files. They reduce environment-variable exposure and scope container access, but do not protect against a host/Docker administrator or provide encrypted secret storage.

## Execution handoff

This plan is saved alongside a **Proposed** ADR. Review the architecture and task boundaries before implementation. The recommended execution style is native, task-by-task with a fresh red/green check at each task; the four tasks share Compose and credential interfaces, and the runtime/security boundary is better reviewed as one coherent branch.
