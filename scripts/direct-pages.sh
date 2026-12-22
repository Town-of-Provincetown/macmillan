#!/usr/bin/env bash
set -euo pipefail
url=https://town-of-provincetown.github.io/macmillan
hold=refs/tags/production-hold
tip() { git ls-remote origin "$1" | cut -f1; }
marker() { curl --max-time 12 -fsS "$url/publication.txt?check=$GITHUB_RUN_ID-$RANDOM"; }
current() { test "$(tip refs/heads/production)" = "$CANDIDATE"; }
verify() {
  local dir=$1 sha=$2 expected
  expected=$(cat "$dir/publication.txt")
  for attempt in {1..18}; do
    if [[ "$(marker)" == "$expected" ]]; then break; fi
    sleep 4
  done
  test "$(marker)" = "$expected"
  for attempt in {1..12}; do
    if [[ $(curl -fsS --max-time 12 "$url/revision.txt?check=$RANDOM") == "$sha" ]] &&
        curl -fsS --max-time 15 "$url/index.html?check=$RANDOM" | cmp -s - "$dir/index.html"; then break; fi
    if [[ $attempt == 12 ]]; then return 1; fi
    sleep 4
  done
  test "$(marker)" = "$expected"
}
case "$1" in
  guard)
    current
    test -z "$(tip "$hold")"
    verify prior "$BASE"
    current
    git push origin "$CANDIDATE:$hold"
    current ;;
  verify)
    verify site "$CANDIDATE"
    bash scripts/relay-recovery.sh verify
    current
    git push --force-with-lease="$hold:$CANDIDATE" origin ":$hold" ;;
  recover)
    current
    test "$(tip "$hold")" = "$CANDIDATE"
    test "$(marker)" = "$(cat site/publication.txt)"
    echo restore=true >> "$GITHUB_OUTPUT" ;;
  restored) verify prior "$BASE" ;;
  *) exit 2 ;;
esac
