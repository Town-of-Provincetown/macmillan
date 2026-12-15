#!/usr/bin/env bash
# Build and push the same commit. Leave existing Git hooks enabled.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  development|staging|production) branch=$1 ;;
  *) echo "Usage: scripts/push-alpha.sh development|staging|production [commit]" >&2; exit 2 ;;
esac
sha=$(git rev-parse --verify --end-of-options "${2:-HEAD}^{commit}")
if [[ $branch == production ]]; then
  scripts/build-alpha.sh "$sha"
fi
git push origin "$sha:refs/heads/$branch"
