#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"
cd "$repo_root"

exec docker compose \
  --file compose.yaml \
  --file compose.backup-management.yaml \
  --file compose.recovery.yaml \
  --profile backup-management \
  --profile backup-verification \
  run --rm backup-verifier --pending
