#!/usr/bin/env bash
set -euo pipefail
stage=$1 candidate=$2 base=$3
case "$stage" in development|staging) prefix=$stage/ ;; production) prefix='' ;; *) exit 2 ;; esac
url="https://town-of-provincetown.github.io/macmillan/$prefix"
for attempt in {1..20}; do
  actual=$(curl -fsSL --max-time 10 "${url}revision.txt?check=$GITHUB_RUN_ID-$attempt" || true)
  if [[ $actual == "$candidate" ]]; then break; fi
  sleep 4
done
test "$actual" = "$candidate"
curl -fsSL --max-time 15 "$url" -o /dev/null
if [[ $stage != development ]]; then
  git fetch origin "$stage"
  test "$(git rev-parse "origin/$stage")" = "$base"
  git merge-base --is-ancestor "$base" "$candidate"
  bash scripts/request.sh "$stage" "$candidate" "$candidate" "$base"
fi
