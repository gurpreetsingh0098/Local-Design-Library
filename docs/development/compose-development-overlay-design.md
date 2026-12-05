# Development Compose overlay — design and acceptance gate

**Status:** IMPLEMENTATION IN PR #277 — NOT MERGED
**Authority:** Architecture Workstream A4 / contributor workflow
**Production baseline:** `compose.yaml` remains the only default stack.

## Decision

A development overlay may be added only as a separately named file and passed explicitly:

```powershell
docker compose -f compose.yaml -f compose.development.yaml config --quiet
docker compose -f compose.yaml -f compose.development.yaml up --build
```

Do not name it `compose.override.yaml`: Docker Compose auto-loads that conventional override beside the base file, which would silently change the default production/deployment command for every contributor. Do not change the base `compose.yaml` to depend on a development profile.

The branch implementation adds only compose.development.yaml and a development Dockerfile stage. Production compose.yaml and the default runtime image remain unchanged; the overlay is opt-in and must be passed explicitly.

## Security and data boundaries

- Bind the app's development port to `127.0.0.1` only. Do not publish MariaDB or worker ports to the host.
- Keep `AUTH_REQUIRED=true` in the development app so the local stack continues to exercise the login and CSRF flow; use the ignored local `.env` for its password and session secret.
- Run the client TypeScript compiler through a small content-hash polling supervisor over `client/**/*.ts` and `client/**/*.tsx`; it launches a one-shot `tsc` build only when source content changes, avoiding reliance on `fs.watch` notifications from bind mounts. The Vite build watcher uses Chokidar polling, and its native config loader avoids writes into the read-only dependencies volume.
- Keep the original image-library bind mount read-only in every environment. Use a disposable synthetic directory for indexing and browser smoke fixtures; never use the owner's real library for watcher/worker tests.
- Use a separate development Compose project name and separate named MariaDB/app-data volumes. Never attach the production volume names or reuse a production database.
- Read secrets from the ignored local `.env` or process environment; do not add committed fallback passwords, session secrets or a sample file containing live values.
- Do not mount the Docker socket, use privileged mode, host networking, added capabilities, or a writable original-library mount.
- Preserve non-root execution, dropped capabilities, no-new-privileges and a private service network. If source watching requires a writable build cache, confine it to a named cache volume.
- Mount source code read-only where possible. Direct generated browser output and transient caches into a dedicated named volume or container filesystem so local source and committed generated artifacts do not get silently rewritten by a watcher.
- Keep development dependencies in a dedicated development image target. Do not add them to the production runtime image.

## Source-watch design

The development target preserves devDependencies, runs as the non-root node user, and has separate app, worker, client-builder and ui-builder service commands. The app and worker use Node watch for imported TypeScript; the app's existing Nunjucks no-cache configuration refreshes templates on the next request. The client builder uses TypeScript watch; the UI builder uses Vite build watch. Both write into a project-scoped static volume shared read-only with the app. Their runtime networks are disabled. App/worker source is mounted through an explicit file/directory allowlist, not the checkout root. The .env file is read by Compose on the host and is not mounted into any container.

The source-watch smoke mutates only temporary sentinel files under client, ui/src, src and views and restores them in a finally block. It also verifies that generated files appear only in the named static volume and that no host static files change.

## Required smoke tests before enabling

The overlay must remain opt-in until all of the following pass in Linux CI and a Docker Desktop owner-run test:

1. `docker compose config --quiet` succeeds with the base file alone and its service graph, ports and mounts remain unchanged.
2. The explicitly combined base + development files validate. Starting the base alone does not load development services or watchers.
3. App port bindings are loopback-only; MariaDB and worker have no published host ports.
4. Container inspection verifies non-root user, no privileged mode, no Docker socket, dropped capabilities and no-new-privileges.
5. Original-image mounts remain read-only. Create a temporary synthetic image folder and record fixture hashes before and after; watcher/worker execution must leave every fixture byte unchanged.
6. App source and UI source edits trigger the documented rebuild/HMR path. The smoke test waits for the actual changed content/build version rather than sleeping for a fixed interval.
7. Generated assets and dependency caches are written only to their intended isolated volume/container paths; the host checkout's generated assets do not drift unexpectedly.
8. Development DB and app-data volume names are distinct from production. A disposable run must not discover or reuse an existing production volume.
9. Health, login/CSRF and a representative browser route remain functional after a source rebuild.
10. Stop/restart and cleanup leave no containers, volumes, published ports or processes outside the development project.

## Explicit non-goals

- No automatic override or changed default `docker compose up`.
- No public ingress, domain, TLS, reverse proxy or firewall changes.
- No writable access to original images or access to production volumes.
- No change to production Dockerfile stages, runtime dependencies, resource policy or deploy command in this A4 design slice.

The development Compose smoke runs as a separate `development-compose` job in the existing Runtime smoke workflow, so it is exercised on the pull request before merge. It verifies the Linux container source-watch path and its own cleanup. The overlay remains opt-in until that job passes and the owner completes the Docker Desktop file-watcher validation; Linux CI does not establish Windows host bind-mount behavior.
