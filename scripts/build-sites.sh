#!/usr/bin/env bash
# Reconstruct an earlier site only on a cold cache. Reuse one build across all stages.
set -euo pipefail
mkdir -p builds
for ref in HEAD origin/production origin/staging; do
  sha=$(git rev-parse "$ref")
  if [[ -s builds/$sha/index.html && $(cat "builds/$sha/revision.txt") == "$sha" ]]; then continue; fi
  work=$(mktemp -d)
  git archive "$sha" | tar -xf - -C "$work"
  (
    cd "$work"
    npm ci --no-audit --no-fund
    node --check relay/server.mjs
    npm run build
    test -s dist/index.html
    echo "$sha" > dist/revision.txt
  )
  mv "$work/dist" "builds/$sha"
done
