#!/usr/bin/env bash
# Build committed files only, with no changes to the working tree or relay data.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
sha=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive "$sha" | tar -xf - -C "$tmp"
(
  cd "$tmp"
  npm ci --no-audit --no-fund
  node --check relay/server.mjs
  npm run build
  test -s dist/index.html
)
echo "Alpha build passed for $sha"
