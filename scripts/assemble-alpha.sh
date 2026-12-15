#!/usr/bin/env bash
set -euo pipefail
stage=$1 candidate=$2 bundles=$3 out=$4
case "$stage" in development|staging|production) ;; *) exit 2 ;; esac
git merge-base --is-ancestor "origin/$stage" "$candidate"
for env in production staging development; do
  dest=$out
  if [[ $env != production ]]; then dest=$out/$env; fi
  sha=$(git rev-parse "origin/$env")
  if [[ $stage == production || $env == development || $stage == "$env" ]]; then sha=$candidate; fi
  test "$(cat "$bundles/$sha/revision.txt")" = "$sha"
  test -s "$bundles/$sha/index.html"
  test ! -e "$dest"
  cp -R "$bundles/$sha" "$dest"
done
