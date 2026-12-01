#!/usr/bin/env bash
set -euo pipefail

MODE="${1:---local}"

if [[ "$MODE" != "--local" && "$MODE" != "--remote" ]]; then
  echo "Usage: $0 [--local|--remote]"
  exit 1
fi

apply_migration() {
  local binding="$1"
  echo "Applying migrations for $binding ($MODE)..."
  pnpm --filter api exec wrangler d1 migrations apply "$binding" "$MODE" --force
}

apply_migration "CORE"

for i in 0 1 2 3; do
  apply_migration "DATA_${i}"
  apply_migration "MEDIA_${i}"
done

echo "All D1 migrations applied ($MODE)."
