#!/usr/bin/env bash
set -euo pipefail
source scripts/release/finalize-npm-release.sh

fixture_version=0.6.1
tag=v$fixture_version
fixture_commit=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
fixture_hash=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
state=$(mktemp -d)
trap 'rm -rf -- "$state"' EXIT
npm=$fixture_version
expected=$fixture_version
printf 'v0.6.0' > "$state/latest"
touch "$state/pending" "$state/issue"

registry_version() { printf '%s\n' "$npm"; }
github_latest() { cat "$state/latest"; }
tag_commit() { cat "$state/tag" 2>/dev/null || true; }
release_json() { cat "$state/release" 2>/dev/null || true; }
release_candidate() { printf '%s 28 1 13\n' "$fixture_commit"; }
pull_tagged() { [[ ! -f "$state/pending" ]]; }
issue_number() { if [[ -f "$state/issue" ]]; then printf '14\n'; fi; }
staged_hash() {
  if [[ "$1" == 28 && "$2" == 1 && "$3" == "$fixture_version" && "$4" == "$fixture_commit" ]]; then
    printf '%s\n' "$fixture_hash"
  fi
}
published_hash() { printf '%s\n' "$fixture_hash"; }
assert_current_main() { :; }
assert_current_candidate() { :; }
assert_staging_success() { :; }
release_notes() { printf 'Release notes\n'; }
create_release() {
  printf 'create\n'
  printf '%s' "$2" > "$state/tag"
  printf '%s' "$1" > "$state/latest"
  printf '{"id":7,"draft":false,"prerelease":false}' > "$state/release"
}
mark_tagged() { printf 'tagged\n'; rm "$state/pending"; }
close_issue() { printf 'close\n'; rm "$state/issue"; }

case "$1" in
  notify | notify-completed)
    fixture_scenario=$1
    rm "$state/issue"
    RELEASE_VERSION=$fixture_version
    GITHUB_SHA=$fixture_commit
    GITHUB_RUN_ID=28
    RELEASE_STAGE_ID=stage-1
    RELEASE_PULL_NUMBER=13
    api() {
      [[ "$1" == issues && "$2" == --method && "$3" == POST ]]
      jq -e --arg marker "$(marker "$fixture_version" "$fixture_commit")" '
        .assignees == ["servrox"] and (.body | contains($marker) and contains("stage-1")
          and contains("actions/runs/28") and contains("actions/workflows/release-please.yml"))
      ' >/dev/null
      printf 'issue created\n' >> "$state/issue"
      if [[ "$fixture_scenario" == notify-completed ]]; then
        printf '%s' "$fixture_commit" > "$state/tag"
        printf '%s' "$tag" > "$state/latest"
        rm "$state/pending"
      fi
      printf '{"number":14}\n'
    }
    notify
    notify
    if [[ "$fixture_scenario" == notify-completed ]]; then
      [[ ! -f "$state/issue" ]]
    else
      cat "$state/issue"
    fi
    exit
    ;;
  pending) npm=0.6.0 ;;
  wrong-version) expected=0.6.0 ;;
  bad-hash) published_hash() { printf 'wrong hash\n'; } ;;
  bad-tag) printf '%s' dddddddddddddddddddddddddddddddddddddddd > "$state/tag" ;;
  late-issue)
    rm "$state/issue"
    staged_hash() {
      touch "$state/issue"
      printf '%s\n' "$fixture_hash"
    }
    ;;
  partial)
    printf '%s' "$tag" > "$state/latest"
    printf '%s' "$fixture_commit" > "$state/tag"
    printf '{"id":7,"draft":false,"prerelease":false}' > "$state/release"
    ;;
  newer) printf '%s' v0.7.0 > "$state/latest" ;;
  wrong-candidate) assert_current_candidate() { fail "different candidate"; } ;;
  failed-receipt) staged_hash() { fail "missing staging evidence"; } ;;
esac
outcome="$state/outcome"
reconcile "$fixture_version" "$expected"
cat "$outcome"
if [[ "$1" == partial ]]; then
  reconcile "$fixture_version" "$expected"
  cat "$outcome"
fi
