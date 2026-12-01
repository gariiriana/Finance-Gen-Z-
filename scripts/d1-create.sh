#!/usr/bin/env bash
set -euo pipefail

DBS=(
  "fgzm-core"
  "fgzm-data-0"
  "fgzm-data-1"
  "fgzm-data-2"
  "fgzm-data-3"
  "fgzm-media-0"
  "fgzm-media-1"
  "fgzm-media-2"
  "fgzm-media-3"
  "fgzm-preview"
)

for db in "${DBS[@]}"; do
  echo "Creating D1 database: $db"
  pnpm --filter api exec wrangler d1 create "$db"
done

echo "Selesai. Salin setiap database_id ke apps/api/wrangler.jsonc."
