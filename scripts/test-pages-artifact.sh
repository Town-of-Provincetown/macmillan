#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export STAGE=development GITHUB_REPOSITORY=test/macmillan GITHUB_RUN_ID=123 tmp
gh() {
  [[ "$*" == 'api repos/test/macmillan/actions/runs/123/artifacts' ]] || return 1
  if [[ ! -e "$tmp/listed" ]]; then
    touch "$tmp/listed"
    echo '{"artifacts":[]}'
  else
    echo '{"artifacts":[{"name":"pages-development","expired":false},{"name":"pages-staging","expired":true}]}'
  fi
}
sleep() { echo waiting >> "$tmp/waits"; }
export -f gh sleep
bash scripts/wait-pages-artifact.sh
test "$(cat "$tmp/waits")" = waiting
for stage in staging production; do
  if STAGE=$stage bash scripts/wait-pages-artifact.sh; then exit 1; fi
done
echo 'Delayed artifact accepted. Expired and missing artifacts refused.'
