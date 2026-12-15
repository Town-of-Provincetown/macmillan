#!/usr/bin/env bash
# Never execute preview code in the publishing job.
set -euo pipefail
repo=${GITHUB_REPOSITORY:?}
mkdir site
for branch in production staging development; do
  run=$(gh api "repos/$repo/actions/workflows/alpha-build.yml/runs?branch=$branch&status=success&per_page=20" \
    --jq "[.workflow_runs[] | select(.head_repository.full_name == \"$repo\" and (.event == \"push\" or .event == \"workflow_dispatch\"))] | max_by(.run_number) | [.id,.head_sha] | @tsv")
  read -r id sha <<< "$run"
  if [[ ! $id =~ ^[0-9]+$ || ! $sha =~ ^[0-9a-f]{40}$ ]]; then
    echo "::error::No passing build for $branch. Run Alpha build on that branch."
    exit 1
  fi
  dest=site/$branch
  if [[ $branch == production ]]; then dest=site; else mkdir "$dest"; fi
  gh run download "$id" -R "$repo" -n "site-$branch" -D "$dest"
  test -s "$dest/index.html"
  test "$(cat "$dest/revision.txt")" = "$sha"
  echo "$branch: $sha" >> "$GITHUB_STEP_SUMMARY"
done
