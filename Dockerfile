# syntax=docker/dockerfile:1

# Verify official age release assets before placing any binary in the maintenance image.
FROM --platform=$BUILDPLATFORM golang:1.27.4-bookworm@sha256:4fa7c968ba93f1635670522dbb01a2c78150443e1385746924566079f36570ea AS age-verification
ARG TARGETARCH
ENV CGO_ENABLED=0
RUN go install sigsum.org/sigsum-go/cmd/sigsum-verify@v0.13.1
COPY docker/age-sigsum-keys.pub /tmp/age-sigsum-keys.pub
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /tmp/age-amd64.tar.gz
ADD --checksum=sha256:ceca6514c1e74e3e17de97e17736b0b1cfc59deab9a11bb9ac12ef4b2477f865 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz.proof /tmp/age-amd64.tar.gz.proof
ADD --checksum=sha256:2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz /tmp/age-arm64.tar.gz
ADD --checksum=sha256:a44288eeefa0fa2a03dcd2bab72ad44224964c9511aabbe02c56f64fce43df2e https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz.proof /tmp/age-arm64.tar.gz.proof
RUN set -eu; \
    case "${TARGETARCH}" in \
      amd64) archive=/tmp/age-amd64.tar.gz; proof=/tmp/age-amd64.tar.gz.proof; expected=63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd ;; \
      arm64) archive=/tmp/age-arm64.tar.gz; proof=/tmp/age-arm64.tar.gz.proof; expected=2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 ;; \
      *) echo "Unsupported age target architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    sigsum-verify -k /tmp/age-sigsum-keys.pub -P sigsum-generic-2025-1 "${proof}" < "${archive}"; \
    printf '%s  %s\n' "${expected}" "${archive}" | sha256sum --check --status; \
    mkdir -p /tmp/age-release /out; \
    tar --no-same-owner --no-same-permissions -xzf "${archive}" -C /tmp/age-release; \
    for tool in age age-keygen age-inspect; do \
      test -s "/tmp/age-release/age/${tool}"; \
      install -m 0755 "/tmp/age-release/age/${tool}" "/out/${tool}"; \
    done

# The maintenance target has the MariaDB client and archive tools but is opt-in.
FROM mariadb:11.4.14@sha256:221c31c85c2243416cd7067326bc803694243bcf1d1edd3e655bee3e3124a476 AS maintenance
LABEL org.opencontainers.image.title="Folio maintenance tools" \
      org.opencontainers.image.description="Opt-in database maintenance with Sigsum-verified age v1.4.0"
COPY --from=age-verification /out/age /usr/local/bin/age
COPY --from=age-verification /out/age-keygen /usr/local/bin/age-keygen
COPY --from=age-verification /out/age-inspect /usr/local/bin/age-inspect
RUN set -eux; \
    for tool in bash mariadb mariadb-dump gzip tar sha256sum age age-keygen age-inspect find cmp awk sed grep date stat wc sort tr; do command -v "${tool}"; done; \
    command -v flock; \
    tar --version >/dev/null; \
    age --version | grep -F 'v1.4.0'; \
    age-keygen --version | grep -F 'v1.4.0'; \
    tar --help | grep -F -- '--acls'; \
    tar --help | grep -F -- '--xattrs'; \
    mariadb-dump --version

# Keep the app stages last so the default Docker build remains Folio's runtime image.
FROM node:26.14.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm prune --omit=dev


# The opt-in backup manager shares the verified maintenance tooling, but keeps
# the HTTP control plane in a Node runtime with no Docker socket or decryption identity.
FROM node:26.14.0-bookworm-slim AS backup-manager
ENV NODE_ENV=production \
    PORT=5058
WORKDIR /app
COPY --from=build --chown=node:node /app/ /app/
# These are server modules, not backup payloads; .dockerignore keeps this source path in context.
COPY --chown=node:node src/backups/ /app/src/backups/
COPY --chown=node:node scripts/backup-manager-server.ts /app/scripts/backup-manager-server.ts
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends bash mariadb-client gzip tar coreutils util-linux findutils diffutils grep gawk sed \
    && rm -rf /var/lib/apt/lists/*
COPY --from=age-verification /out/age /usr/local/bin/age
COPY scripts/docker-db-maintenance.sh /usr/local/bin/folio-db-maintenance
COPY scripts/docker-recovery-set.sh /usr/local/bin/folio-recovery-set
RUN chmod 0555 /usr/local/bin/folio-db-maintenance /usr/local/bin/folio-recovery-set \
    && node --version \
    && mariadb-dump --version \
    && age --version | grep -F 'v1.4.0' \
    && command -v flock
USER node
EXPOSE 5058
CMD ["node", "scripts/backup-manager-server.ts"]


# The one-shot verifier receives a read-only package mount and the offline identity
# only for an explicit invocation; it has no database client or database credentials.
FROM node:26.14.0-bookworm-slim AS backup-verifier
WORKDIR /app
COPY --chown=node:node package.json /app/package.json
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends tar gzip coreutils util-linux \
    && rm -rf /var/lib/apt/lists/*
COPY --from=age-verification /out/age /usr/local/bin/age
COPY --chown=node:node src/backups/recovery-manifest.ts /app/src/backups/recovery-manifest.ts
COPY --chown=node:node src/backups/verification-evidence.ts /app/src/backups/verification-evidence.ts
COPY --chown=node:node src/backups/backup-payload-verification.ts /app/src/backups/backup-payload-verification.ts
COPY --chown=node:node scripts/backup-verifier.ts /app/scripts/backup-verifier.ts
RUN age --version | grep -F 'v1.4.0' \
    && command -v tar \
    && command -v gzip \
    && command -v flock
USER node
CMD ["node", "scripts/backup-verifier.ts"]

# Test-only target adds key generation without expanding the production verifier.
FROM backup-verifier AS backup-verifier-test
USER root
COPY --from=age-verification /out/age-keygen /usr/local/bin/age-keygen
RUN age-keygen --version | grep -F 'v1.4.0'
USER node

FROM node:26.14.0-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5057 \
    IMAGE_ROOT=/library \
    APP_DATA_DIR=/app/data
WORKDIR /app
COPY --from=build --chown=node:node /app/ /app/
# The app imports these server-side modules even when manager integration is disabled.
COPY --chown=node:node src/backups/ /app/src/backups/
RUN mkdir -p /app/data \
    && chown -R node:node /app
USER node
EXPOSE 5057
CMD ["node", "server.ts"]
