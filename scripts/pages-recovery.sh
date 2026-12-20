#!/usr/bin/env bash
# Every Pages publication includes production. Only reuse this run's verified
# staging archive, which still contains the prior production release.
set -euo pipefail
hold=refs/tags/production-hold
run="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
url="https://town-of-provincetown.github.io/macmillan"
tip() { git ls-remote --exit-code origin "$1" | cut -f1; }
marker() { curl --max-time 10 -fsS "$url/publication.txt?fresh=$run-$RANDOM"; }

verify_previous() {
  local expected actual
  for attempt in {1..12}; do
    if [[ $(marker) == "$run-staging" ]]; then break; fi
    sleep 4
  done
  test "$(marker)" = "$run-staging"
  actual=$(curl --max-time 12 -fsS "$url/revision.txt?check=$run-$RANDOM")
  test "$actual" = "$BASE"
  curl --max-time 15 -fsSL "$url/" -o /dev/null
  echo "Verified production $BASE in pages-staging ($run)"
}

confirm_live() {
  local pass
  for pass in {1..12}; do
    if [[ $(marker) == "$run-production" ]] &&
       [[ $(curl -fsS --max-time 12 "$url/revision.txt?check=$run-$RANDOM") == "$CANDIDATE" ]] &&
       curl -fsS --max-time 15 "$url/index.html?check=$run-$RANDOM" | cmp -s - site/index.html &&
       [[ $(marker) == "$run-production" ]]; then return 0; fi
    sleep 4
  done
  return 1
}

case "$1" in
  open)
    existing=$(git ls-remote origin "$hold")
    if [[ -n $existing ]]; then echo "::error::Production held after a release failure"; exit 1; fi ;;
  prepare)
    test "$(tip refs/heads/production)" = "$BASE"
    verify_previous
    bash scripts/relay-recovery.sh prepare
    git push origin "$CANDIDATE:$hold" ;;
  published|success)
    confirm_live
    test "$(tip "$hold")" = "$CANDIDATE"
    for branch in development staging; do test "$(tip "refs/heads/$branch")" = "$CANDIDATE"; done
    if [[ $1 == published ]]; then
      test "$(tip refs/heads/production)" = "$BASE"
      exit 0
    fi
    test "$(tip refs/heads/production)" = "$CANDIDATE"
    git push --force-with-lease="$hold:$CANDIDATE" origin ":$hold" ;;
  failed)
    echo "::error::Production failed. Releases paused pending review."
    test "$(tip "$hold")" = "$CANDIDATE"
    if [[ $(tip refs/heads/production) == "$CANDIDATE" && $BASE != "$CANDIDATE" ]]; then
      test "$(marker)" = "$run-production"
      bash scripts/relay-recovery.sh recover
      RESTORED_BRANCH=$(cat "$RUNNER_TEMP/restored-branch")
    fi
    test "$(tip refs/heads/production)" = "${RESTORED_BRANCH:-$BASE}"
    case "$(marker)" in
      "$run-staging") verify_previous ;;
      "$run-production") echo 'restore=true' >> "$GITHUB_OUTPUT" ;;
      *) echo "::error::Unknown or newer publication. Refusing replacement."; exit 1 ;;
    esac ;;
  restored) verify_previous ;;
  *) exit 2 ;;
esac
