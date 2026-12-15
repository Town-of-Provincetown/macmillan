#!/usr/bin/env bash
set -euo pipefail
if [[ ${1:-development} != development ]]; then
  echo 'Push Alpha work to development. The pipeline promotes successful deployments.' >&2
  exit 2
fi
sha=$(git rev-parse --verify --end-of-options "${2:-HEAD}^{commit}")
git push origin "$sha:refs/heads/development"
