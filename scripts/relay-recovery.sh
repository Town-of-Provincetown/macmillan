#!/usr/bin/env bash
set -euo pipefail
inputs=(relay Dockerfile public/data/pier/infra_points.geojson public/data/pier/infra_lines.geojson)
api="repos/$GITHUB_REPOSITORY/deployments"
events() {
  gh api "$api?environment=digital-twin%20%2F%20production&per_page=20" |
    jq -er '.[] | select(.creator.login=="railway-app[bot]") | [.id,.sha] | @tsv'
}
status() {
  gh api "$api/$1/statuses?per_page=1" |
    jq -er '.[0] | select(.creator.login=="railway-app[bot]") | .state'
}
healthy() {
  curl --retry 3 --retry-all-errors -fsS --max-time 15 https://macmillan-production.up.railway.app/api/health |
    jq -e '.ok == true' >/dev/null
}
previous() {
  local records id sha state
  records=$(events)
  while read -r id sha; do
    state=$(status "$id")
    if [[ $state == inactive ]]; then continue; fi
    test "$state" = success
    git diff --quiet "$sha" "$BASE" -- "${inputs[@]}"
    healthy
    echo "Verified production telemetry $sha"
    return 0
  done <<< "$records"
  return 1
}
wait_relay() {
  local records id sha state
  for attempt in {1..72}; do
    records=$(events)
    read -r id sha <<< "$records"
    if [[ $sha == "$1" ]]; then
      state=$(status "$id")
      case "$state" in
        success) healthy; return 0 ;;
        failure|error|inactive) return 1 ;;
      esac
    fi
    sleep 10
  done
  return 1
}
compatible() {
  # The persisted JSON includes records keyed by the asset registry.
  # A changed writer, runtime or registry requires manual compatibility review.
  git diff --quiet "$BASE" "$CANDIDATE" -- "${inputs[@]}" ':!relay/README.md' ':!relay/cloudflare/**'
}
case "$1" in
  prepare) previous ;;
  verify)
    if git diff --quiet "$BASE" "$CANDIDATE" -- "${inputs[@]}"; then
      previous
    else
      wait_relay "$CANDIDATE"
    fi ;;
  recover)
    compatible || { echo "::error::Unknown telemetry data compatibility. Production held."; exit 1; }
    changed=false
    if ! git diff --quiet "$BASE" "$CANDIDATE" -- "${inputs[@]}"; then
      changed=true
      records=$(events)
      read -r id sha <<< "$records"
      test "$sha" = "$CANDIDATE"
    fi
    restored=$(git -c user.name=github-actions[bot] -c user.email=41898282+github-actions[bot]@users.noreply.github.com commit-tree "$BASE^{tree}" -p "$CANDIDATE" -m "Recover verified $BASE after $CANDIDATE")
    pending="refs/heads/recovery-pending/$GITHUB_RUN_ID"
    git push origin "$restored:$pending"
    bash scripts/request.sh recover "$CANDIDATE" "$restored" "$CANDIDATE"
    git push --force-with-lease="$pending:$restored" origin ":$pending"
    echo "$restored" > "$RUNNER_TEMP/restored-branch"
    if $changed; then wait_relay "$restored"; else previous; fi ;;
  compatible) compatible ;;
  *) exit 2 ;;
esac
