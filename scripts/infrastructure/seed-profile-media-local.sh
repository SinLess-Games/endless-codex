#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
for folder in pictures frames banners; do
  for file in "assets/profile-cosmetics/$folder/"*.png; do
    pnpm exec wrangler r2 object put "endless-codex-assets-dev/profiles/catalog/v1/$folder/${file##*/}" \
      --file "$file" --content-type image/png --local --env dev
  done
done
