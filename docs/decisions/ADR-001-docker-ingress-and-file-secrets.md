# ADR-001: Docker ingress and file-backed runtime secrets

## Status

Proposed

## Date

2026-12-02

## Context

Folio's supported application runtime is Docker Compose. The current default deliberately publishes the app on host loopback, keeps MariaDB off the host network, and runs the app and worker in hardened Linux containers. It is a private local deployment, not a public HTTPS deployment.

Phase 3 of the Docker-only production-readiness plan needs an intentional route for optional TLS/reverse-proxy ingress and a safer way to provide database and application credentials. The current Compose file passes `DB_PASSWORD`, `MARIADB_ROOT_PASSWORD`, `AUTH_PASSWORD` and `SESSION_SECRET` through container environment variables. The Express application also has a production fallback that trusts one proxy hop when `TRUST_PROXY` is unset; Compose currently overrides that with `false`, but a production configuration should fail closed without relying on a Compose-only override.

The data and trust boundaries are:

- **Host operator:** controls the Docker daemon, Compose configuration, source library and secret files. Host/root administrators can read the underlying secret files and container mounts.
- **Browser/client:** untrusted. Forwarded headers supplied by a client must never be treated as proxy-authenticated metadata.
- **Ingress proxy:** the only service permitted to set trusted forwarding metadata for the app.
- **Application and worker:** require the dedicated Folio database account, but not the MariaDB root credential.
- **MariaDB and maintenance utility:** the root credential is required for initialization/administrative backup and restore; it must not be exposed to the web app or indexing worker.
- **Original image library:** remains read-only and is not served directly by the proxy.

## Decision

Propose the following architecture for implementation in Docker readiness Phase 3:

1. **Preserve the existing default.** The app remains published only on `127.0.0.1`; MariaDB remains unpublished. The proxy is an opt-in Compose `ingress` profile, not part of ordinary startup. The app's direct host binding is never changed to a public interface by this phase.
2. **Use Caddy as the supported ingress implementation.** The opt-in Caddy container terminates TLS and reverse-proxies to the app over a dedicated ingress network. Caddy's host ports 80 and 443 bind to loopback by default. Public exposure requires the operator to deliberately change the bind address to an externally reachable interface, provide a public DNS name, persist certificate storage, and allow/forward ports 80 and 443 through the host/router firewall.
3. **Separate ingress and backend networks.** Caddy joins only the ingress network. The app joins the ingress and backend networks. MariaDB, worker and maintenance tools join only the backend network. Keep the ingress network externally connected for public ACME egress; do not mark it internal. The app is dual-homed and can still egress through ingress, so this boundary does not claim to block outbound traffic from the app. The app trusts only the configured, stable Caddy IP on the dedicated ingress subnet; it does not trust every proxy, all private subnets, or a numeric hop count. The default trust setting remains `false`.
4. **Use Compose file-backed secrets for runtime credentials.** Define separate files for the Folio DB password, MariaDB root password, sign-in password and session signing secret. Grant each secret only to the services that require it. The app and worker must never receive the MariaDB root credential. The application reads `*_FILE` paths from `/run/secrets`; MariaDB uses its official `*_FILE` initialization variables; the maintenance utility reads the root secret from its mounted file and writes it to a short-lived MariaDB client option file under the bounded `/tmp` tmpfs. The option file is created in a private directory with restrictive permissions, supplied with `--defaults-file` as the first client argument, and removed on exit. Do not use `MYSQL_PWD` or pass the password as a command-line argument. In production, direct secret environment values are rejected rather than treated as a fallback; direct environment compatibility is limited to non-production development/test runs.
5. **Keep `docker.env` non-secret.** It continues to hold non-secret configuration such as the image-library path, port and DB name/user. Secret files live under an ignored host-only directory excluded from the Docker build context. Provide generation, permission, rotation and recovery instructions.
6. **Bind secure-cookie policy to the trusted ingress proxy.** Compose interpolates `TRUST_PROXY` and `SESSION_COOKIE_SECURE` from `docker.env`, with both defaulting to `false`. The supported pairs are loopback HTTP (`false`/`false`) or Caddy TLS ingress (`TRUST_PROXY` equals the exact validated `FOLIO_PROXY_IP` and `SESSION_COOKIE_SECURE=true`). App startup rejects mismatched or partial configurations before listening; trusting a proxy without a Secure cookie, or enabling a Secure cookie without the configured trusted Caddy IP, is invalid. The loopback HTTP default remains non-secure and host-local.
7. **Harden the Caddy container as an internet-facing boundary.** Run it as a non-root numeric UID/GID; set a read-only root filesystem; drop all Linux capabilities and add only `NET_BIND_SERVICE` if the selected image/runtime requires it to bind container ports 80/443; enable `no-new-privileges`; provide a bounded writable `/tmp`; and make only Caddy's persistent `/data` and `/config` volumes writable. Do not mount the Docker socket, host network, host PID namespace or the image library. Pin both a reviewed Caddy release and its immutable image digest. Disable the admin API unless a real reload requirement is established; it must never be published or reachable from other containers. Validate the exact UID/capability/volume combination in the Docker runtime test before accepting it.
8. **Validate ingress network addresses before startup.** The initial profile supports IPv4 only. Require a valid IPv4 CIDR (`FOLIO_PROXY_SUBNET`), an explicit valid IPv4 gateway (`FOLIO_PROXY_GATEWAY`) and a static valid IPv4 Caddy address (`FOLIO_PROXY_IP`). Set `FOLIO_PROXY_GATEWAY` explicitly in Compose IPAM; do not rely on Docker's gateway auto-selection. Require gateway and Caddy IP to be distinct usable addresses inside the subnet, and reject malformed values, addresses outside the subnet, the network address, broadcast address, or a Caddy IP equal to the gateway. The documented example tuple is `10.255.240.0/24`, `10.255.240.1`, `10.255.240.2`; it is a starting value, not a collision-free promise. The operator must check the subnet against host, VPN and existing Docker routes and replace the subnet/gateway/Caddy-IP tuple if needed; a container cannot reliably establish that host routing condition itself.
9. **Preserve Caddy egress for public certificate issuance.** The ingress network must remain a normal externally connected bridge and must not be marked internal. An internal Compose network has no default route to external networks. Caddy needs outbound DNS/HTTPS access to public ACME services and inbound externally reachable ports 80/443 for the default HTTP/TLS challenges. Local/internal certificates use Caddy's local CA and do not prove the public ACME path. Because the app is also attached to the non-internal ingress network, this Phase 3 topology does not provide outbound Internet isolation for the app; host egress filtering is outside scope.

Compose file-backed secrets are a file-mount mechanism, not an encrypted secret vault. The files remain readable to host/Docker administrators and need restrictive host ACLs. Production services must fail closed when a required secret file is missing or malformed; plaintext secret environment values are not a production fallback. The maintenance utility must avoid both password command-line arguments and `MYSQL_PWD`, using only a temporary permission-restricted client option file on tmpfs. This ADR does not claim protection against a compromised Docker host or daemon administrator.

The official Docker Compose documentation describes per-service grants and mounted secret files at `/run/secrets/<secret_name>`: https://docs.docker.com/compose/how-tos/use-secrets/. MariaDB's official image supports `*_FILE` variables, but its initialization variables do not rotate credentials in a pre-existing data directory: https://mariadb.com/docs/server/server-management/automated-mariadb-deployment-and-administration/docker-and-mariadb/mariadb-server-docker-official-image-environment-variables. MariaDB recommends a more secure password mechanism than `MYSQL_PWD`; its client supports a permission-restricted option file supplied with `--defaults-file` as the first argument: https://mariadb.com/docs/server/server-management/install-and-upgrade-mariadb/configuring-mariadb/mariadb-environment-variables and https://mariadb.com/docs/server/clients-and-utilities/mariadb-client/mariadb-command-line-client.


**File-secret permission constraint:** for file-sourced Compose secrets, Compose uses a bind mount. The `uid`, `gid` and `mode` fields in long secret syntax are not implemented for file sources and are silently ignored, so they are not a permission-setting mechanism. The host permission model differs by supported host:

- **Linux with Docker Engine:** the source file's Linux owner, group, mode and ACL govern access through the bind mount. Verify readability using each service's actual non-root identity. Do not broaden permissions just to make a mount work.
- **Windows with Docker Desktop using Linux containers:** Windows ACLs and Docker Desktop's host file-sharing context govern access to the source. Do not assume a Linux container UID/GID maps to a Windows account or that `stat` ownership/mode inside the container proves the host ACL boundary. Mounted files can appear root-owned while the configured non-root container user can still read/write them. Restrict the host secret directory using Windows ACLs, grant each Compose secret only to the services that require it, and verify the real Docker Desktop behavior. Do not claim host isolation from container UID/GID values alone.

The implementation must test that each non-root service can read its granted secret and cannot see secrets that were not mounted, on both Linux Docker Engine and Docker Desktop for Windows. The Docker Desktop check is a host-specific acceptance item; Linux CI cannot prove Windows ACL behavior. Host/Docker administrators remain trusted. See the [Compose service secrets reference](https://docs.docker.com/reference/compose-file/services/#secrets), [Docker Desktop Windows permissions](https://docs.docker.com/desktop/setup/install/windows-permission-requirements/), and [Microsoft's non-root bind-mount guidance](https://code.visualstudio.com/remote/advancedcontainers/add-nonroot-user).

Caddy's public ACME flow requires external reachability on ports 80 and 443 and outbound access to its ACME services; the Docker ingress bridge must not be configured as an internal network. Compose documents that internal networks have no default external gateway, while a service attached to both internal and normal networks can still reach the Internet through the normal network: https://docs.docker.com/compose/how-tos/networking/. Caddy's automatic HTTPS uses ACME for public names and its local CA for localhost/internal names; clients must trust that local CA: https://caddyserver.com/docs/automatic-https. Caddy's reverse proxy overwrites or augments `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`, ignoring their incoming values by default to prevent spoofing: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy. Express requires the trusted-proxy setting to match the actual proxy topology and warns against trusting forwarded headers from clients: https://expressjs.com/guide/behind-proxies/. The official Caddy image sets a `NET_BIND_SERVICE` file capability on its binary; the runtime must still prove the chosen non-root UID, dropped-capability set, `no-new-privileges` setting and read-only filesystem work together: https://github.com/caddyserver/caddy-docker/blob/master/Dockerfile.tmpl.

## Threat model (STRIDE)

| Threat | Boundary / abuse case | Proposed mitigation and residual limit |
|---|---|---|
| **Spoofing** | An internet client submits fake `X-Forwarded-For`, `X-Forwarded-Host` or `X-Forwarded-Proto` values to influence app IP/protocol/hostname decisions, or a backend-only peer bypasses Caddy. | Caddy is the first and only supported ingress proxy in this phase; its reverse-proxy handler ignores client-provided forwarded values by default. Express trusts only Caddy's configured static container IP, not the backend network or a subnet. Test all three header rewrites through a disposable echo upstream, reject unconfigured Host values at Caddy, and test direct app requests from an untrusted backend peer. Do not place an unreviewed CDN or second proxy in front of Caddy. |
| **Tampering** | A user/process alters a secret file, Compose file, Caddyfile or source library mount. | Secret directory is excluded from Git and image build context; host ACLs restrict secret files; Compose mounts each secret read-only; configuration is operator-controlled; original image library remains read-only. A host/Docker administrator can still modify mounted files and is trusted. |
| **Repudiation** | An operator cannot distinguish credential/configuration changes or recovery actions after an incident. | Record operational procedures for credential rotation, container recreation and backup/restore; never include secret values in logs. This phase does not add a tamper-proof audit log or non-repudiation system. |
| **Information disclosure** | Credentials leak through environment inspection, diagnostics, images, CI logs, persistent temporary files or an unencrypted proxy-to-app hop outside the host. | Use service-scoped Compose file secrets, reject direct secret environment values in production, keep the secret directory out of build context, keep secret values out of logs/arguments, use a short-lived mode-0600 MariaDB client option file on tmpfs rather than `MYSQL_PWD`, and restrict app/worker access to the DB password rather than DB root. TLS terminates at Caddy; Caddy-to-app traffic stays on the single-host Docker network. The app remains dual-homed with outbound connectivity through ingress; this phase does not provide host-level egress filtering. Host/root access to the secret files and Docker daemon remains trusted. |
| **Denial of service** | Public clients flood login or ingress endpoints, or a malformed configuration prevents service startup. | Retain login rate limiting, health checks, container resource/security limits and a loopback-only default; test startup/config failures and document firewall scope. The existing in-memory limiter is per app process; distributed rate limiting and DDoS protection are outside this single-host phase. |
| **Elevation of privilege** | A compromised proxy reaches database/maintenance services, or the app obtains MariaDB administrative rights or Docker daemon control. | Put Caddy on ingress only; app is the only bridge between ingress and backend; DB/worker/maintenance remain backend-only; app and worker use the dedicated DB account; root secret is limited to MariaDB and db-tools; run Caddy non-root with a read-only root filesystem, all capabilities dropped except `NET_BIND_SERVICE` if required, no-new-privileges, bounded writable paths and no Docker socket. |

## Alternatives Considered

### Expose the Folio app directly on a public host interface

Rejected. It bypasses a reviewed TLS termination boundary and makes an accidental port-binding change sufficient to expose the app.

### Trust all forwarded headers or use `trust proxy = true`

Rejected. A client could supply forged `X-Forwarded-For`, `X-Forwarded-Host` or `X-Forwarded-Proto` values if the last trusted proxy does not overwrite them. Exact proxy-address trust is narrower and auditable.

### Keep all credentials as container environment variables

Rejected for the normal Compose runtime. Environment values are broadly visible to processes and can accidentally be included in diagnostics. File-backed Compose secrets give each service a narrower mount boundary. Direct environment values may remain supported for isolated development tests, but the supported production Compose path uses secret files.

### Require an external cloud secrets manager in this phase

Deferred. Folio is a single-host Compose application and has no cloud-provider dependency today. The proposed host-file source is the smallest compatible step, provided the documentation is explicit that it is not encrypted at rest and does not protect against host administrators. A future deployment target with an external secrets manager can add a new adapter/decision.

### Support arbitrary reverse proxies in the first ingress delivery

Deferred. Supporting a generic proxy topology would require operator-specific address and header contracts. The first implementation standardizes on Caddy as the supported Compose ingress; any additional upstream proxy/CDN requires a separate trust-boundary review.

## Consequences

- Local use remains unchanged unless the operator explicitly enables the `ingress` profile.
- Public deployment requires deliberate DNS, firewall, port-binding, proxy-trust and secure-cookie configuration; the app is not automatically public after upgrade.
- The app and worker use mounted file secrets. The DB root secret is restricted to MariaDB and the opt-in maintenance utility.
- Secret files must be provisioned before Compose configuration for the relevant profile. The `secrets/` directory is ignored by Git and Docker build context.
- DB password rotation requires changing the MariaDB account inside the existing data volume and synchronizing the secret file before recreating dependent containers. Changing the file alone does not rotate an initialized DB user's password.
- Changing the sign-in password affects new logins; rotating the session secret invalidates existing signed sessions. The operator guide must explain this distinction.
- Caddy's data/config volumes must persist so certificates and local CA state survive container recreation. Caddy `/data` contains managed certificate private keys and the local CA root private key; treat it as sensitive key storage and include it in Phase 4's independently encrypted, access-restricted backup and clean-host recovery procedure. Losing the local CA root key requires clients to trust a newly generated CA.
- The ingress network uses a dedicated configurable IPv4 CIDR, an explicit IPAM gateway and a static Caddy address. The gateway is configured explicitly rather than left to Docker selection. Startup validation rejects malformed values, addresses outside the subnet, network/broadcast addresses, and a Caddy address equal to the gateway. Operators must choose a subnet that does not overlap existing host/VPN/Docker routes; this remains an explicit operator preflight check, not an automatic in-container route check.
- A public HTTPS profile is not equivalent to production readiness. Phase 1 restore acceptance, real catalog migration, backup/recovery, image release and operations gates remain separate.

## Review and acceptance

This ADR remains **Proposed** until the architecture is reviewed. Implementation must pass unit and integration tests for strict UTF-8/single-line secret-file loading, production rejection of direct secret environment values, maintenance-process environment scoping, IPv4/CIDR configuration validation, exact proxy-header trust, fail-closed proxy/cookie configuration pairing, ingress isolation, no published database port, Caddy TLS forwarding, backup/restore and the loopback-only default.
