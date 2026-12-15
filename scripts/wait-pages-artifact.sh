#!/usr/bin/env bash
# An upload can finish before the run's artifact list includes it. Wait before
# asking Pages to publish, and before taking the production hold.
set -euo pipefail
name="pages-${STAGE:?}"
endpoint="repos/${GITHUB_REPOSITORY:?}/actions/runs/${GITHUB_RUN_ID:?}/artifacts"
for attempt in {1..10}; do
  if gh api "$endpoint" | jq -e --arg name "$name" '
    [.artifacts[] | select(.name == $name and .expired == false)] | length == 1
  ' > /dev/null; then
    echo "Found $name in run $GITHUB_RUN_ID"
    exit 0
  fi
  if [[ $attempt != 10 ]]; then sleep 3; fi
done
echo "Expected one current $name artifact in run $GITHUB_RUN_ID" >&2
exit 1
