#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1 GITHUB_OUTPUT="$tmp/output"
export BASE=$(git rev-parse HEAD) CANDIDATE=$(git rev-parse HEAD)
export remote="$tmp/remote" live=123-1-staging
git init --bare -q "$remote"
git push -q "$remote" HEAD:production HEAD:development HEAD:staging
git() {
  if [[ $1 == ls-remote || $1 == push ]]; then
    local args=()
    for arg in "$@"; do args+=("${arg/origin/$remote}"); done
    command git "${args[@]}"
  else command git "$@"; fi
}
curl() {
  case "$*" in
    *api/health*) echo '{"ok":true}' ;;
    *publication.txt*) echo "$live" ;;
    *bid-manager/revision.txt*) git rev-parse "$BASE:bid-manager" ;;
    *lex-lean/revision.txt*) git rev-parse "$BASE:lex-lean" ;;
    *revision.txt*) echo "$BASE" ;;
    *index.html*) local path="${!#}"; path="${path#*macmillan/}"; git show "$BASE:${path%%\?*}" ;;
    *) return 0 ;;
  esac
}
sleep() { :; }
export GITHUB_REPOSITORY=Town-of-Provincetown/macmillan
export GITHUB_SERVER_URL=https://github.com RUNNER_TEMP="$tmp"
gh() {
  case "$*" in
    */dispatches*)
      local restored
      restored=$(git ls-remote origin "refs/heads/recovery-pending/$GITHUB_RUN_ID" | cut -f1)
      [[ $* == *"ref=town-promotion"* && $* == *"inputs[target]=recover"* &&
         $* == *"inputs[candidate]=$CANDIDATE"* && $* == *"inputs[revision]=$restored"* &&
         $* == *"inputs[base]=$CANDIDATE"* ]] || return 1
      test "$(git rev-parse "$restored^")" = "$CANDIDATE" || return 1
      git push -q origin "$restored:refs/heads/production" || return 1
      echo 456 ;;
    */actions/runs/456*) echo success ;;
    *statuses*) echo '[{"state":"success","creator":{"login":"railway-app[bot]"}}]' ;;
    *) echo '[{"id":1,"sha":"'"$BASE"'","creator":{"login":"railway-app[bot]"}}]' ;;
  esac
}
export -f git curl sleep gh
run() { bash scripts/pages-recovery.sh "$1"; }
reject() { if run "$1" 2>/dev/null; then echo "unexpected success: $1"; exit 1; fi; }
run open
live=unknown
reject prepare
live=123-1-staging
run prepare
reject open
run failed
test ! -s "$GITHUB_OUTPUT"
live=other-release
reject failed
test ! -s "$GITHUB_OUTPUT"
live=123-1-production
run failed
grep -qx 'restore=true' "$GITHUB_OUTPUT"
live=123-1-staging
run restored
live=123-1-production
mkdir "$tmp/site"
git show "$BASE:index.html" > "$tmp/site/index.html"
export GIT_DIR=$(git rev-parse --absolute-git-dir)
export GIT_WORK_TREE=$PWD
check_live() { (cd "$tmp" && bash "$GIT_WORK_TREE/scripts/pages-recovery.sh" "$1"); }
check_live published
echo stale > "$tmp/site/index.html"
if check_live published; then exit 1; fi
git show "$BASE:index.html" > "$tmp/site/index.html"
check_live success
unset GIT_DIR GIT_WORK_TREE
run open
echo "Verified recovery eligibility, stale release refusal, hold and restoration."
CANDIDATE=$(git commit-tree "$BASE^{tree}" -p "$BASE" -m candidate)
git push -q origin "$CANDIDATE:refs/heads/production"
bash scripts/relay-recovery.sh recover
restored=$(cat "$RUNNER_TEMP/restored-branch")
test "$(git ls-remote origin refs/heads/production | cut -f1)" = "$restored"
test "$(git rev-parse "$restored^{tree}")" = "$(git rev-parse "$BASE^{tree}")"
test -z "$(git ls-remote origin "refs/heads/recovery-pending/$GITHUB_RUN_ID")"
echo "Verified the pending recovery commit, controller request and cleanup."
export GIT_INDEX_FILE="$tmp/relay-test"
git read-tree "$BASE"
blob=$(echo incompatible | git hash-object -w --stdin)
git update-index --cacheinfo 100644 "$blob" relay/store.mjs
CANDIDATE=$(git commit-tree "$(git write-tree)" -p "$BASE" -m test)
if bash scripts/relay-recovery.sh compatible; then exit 1; fi
echo "Incompatible telemetry writer refused."
