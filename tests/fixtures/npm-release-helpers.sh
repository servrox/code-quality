#!/usr/bin/env bash
set -euo pipefail
source scripts/release/finalize-npm-release.sh

scenario=$1
state=${RELEASE_HELPER_STATE:?}
version=0.6.1
GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
RELEASE_PULL_NUMBER=13
export GH_TOKEN=fixture-read-token
export RELEASE_TOKEN=fixture-release-token
touch "$state/calls"

gh() {
  [[ "$1" == api && "$2" == "repos/$repo/"* ]]
  local endpoint=${2#repos/$repo/} operation=read
  case "$endpoint" in
    git/refs|releases|releases/7) operation=write ;;
    issues/*) if [[ "${3:-}" == --method ]]; then operation=issue-write; fi ;;
  esac
  printf '%s\t%s\t%s\n' "$operation" "$GH_TOKEN" "$endpoint" >> "$state/calls"
  if [[ "$operation" == write ]]; then
    [[ "$GH_TOKEN" == fixture-release-token ]] || { printf 'Wrong write credential\n' >&2; return 1; }
  else
    [[ "$GH_TOKEN" == fixture-read-token ]] || { printf 'Wrong Actions credential\n' >&2; return 1; }
  fi
  case "$endpoint" in
    branches/main) printf '{"protected":true,"commit":{"sha":"%s"}}\n' "$GITHUB_SHA" ;;
    releases/latest)
      if [[ "$scenario" == promote ]]; then
        printf '{"tag_name":"%s"}\n' "$(cat "$state/latest")"
      else
        printf '{"tag_name":"v%s"}\n' "$version"
      fi
      ;;
    "releases/tags/v$version") printf '{"id":7,"draft":false,"prerelease":false}\n' ;;
    "git/ref/tags/v$version")
      case "$scenario" in
        ref-error) printf 'gh: Service Unavailable (HTTP 503)\n' >&2; return 1 ;;
        annotated-error|annotated-malformed)
          printf '{"object":{"type":"tag","sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}\n'
          ;;
        complete) printf '{"object":{"type":"commit","sha":"%s"}}\n' "$GITHUB_SHA" ;;
        *)
          if [[ -f "$state/tag" ]]; then
            printf '{"object":{"type":"commit","sha":"%s"}}\n' "$GITHUB_SHA"
          else
            printf 'gh: Not Found (HTTP 404)\n' >&2
            return 1
          fi
          ;;
      esac
      ;;
    git/tags/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb)
      if [[ "$scenario" == annotated-error ]]; then
        printf 'gh: Service Unavailable (HTTP 503)\n' >&2
        return 1
      fi
      printf '{"object":\n'
      ;;
    'issues?state=open&per_page=100')
      if [[ -f "$state/issue" ]]; then
        jq -cn --arg marker "$(marker "$version" "$GITHUB_SHA")" \
          '[[{number:14,user:{login:"github-actions[bot]"},body:$marker}]]'
      else
        printf '[[]]\n'
      fi
      ;;
    issues/13/labels)
      if [[ "$operation" == issue-write ]]; then
        jq -e '.labels == ["autorelease: tagged"]' >/dev/null
        printf '[]\n'
      elif [[ -f "$state/pending" ]]; then
        printf '[[{"name":"autorelease: pending"}]]\n'
      else
        printf '[[{"name":"autorelease: tagged"}]]\n'
      fi
      ;;
    issues/13/labels/autorelease%3A%20pending) rm "$state/pending"; printf '[]\n' ;;
    issues/14) rm "$state/issue"; printf '{"state":"closed"}\n' ;;
    releases/7)
      [[ " $* " == *' PATCH '* && " $* " == *' make_latest=true '* &&
        " $* " == *" target_commitish=$GITHUB_SHA "* ]]
      printf 'v%s' "$version" > "$state/latest"
      printf '{"id":7}\n'
      ;;
    git/refs|releases)
      if [[ "$endpoint" == git/refs ]]; then touch "$state/tag"; fi
      printf '{"id":7}\n'
      ;;
    *) printf 'Unexpected request: %s\n' "$endpoint" >&2; return 1 ;;
  esac
}

case "$scenario" in
  promote)
    touch "$state/tag" "$state/pending" "$state/issue"
    printf 'v0.6.0' > "$state/latest"
    outcome="$state/outcome"
    registry_version() { printf '%s\n' "$version"; }
    release_candidate() { printf '%s 28 1 13\n' "$GITHUB_SHA"; }
    assert_current_candidate() { :; }
    assert_staging_success() { :; }
    staged_hash() { printf '%064d\n' 0; }
    published_hash() { printf '%064d\n' 0; }
    reconcile "$version" "$version"
    [[ "$GH_TOKEN" == fixture-read-token && ! -f "$state/pending" && ! -f "$state/issue" ]]
    cat "$outcome"
    ;;
  create|missing-token)
    if [[ "$scenario" == missing-token ]]; then unset RELEASE_TOKEN; fi
    create_release "v$version" "$GITHUB_SHA" 'Release notes'
    [[ "$GH_TOKEN" == fixture-read-token ]]
    printf 'created\n'
    ;;
  *)
    if completed; then printf '0\n'; else printf '%s\n' "$?"; fi
    ;;
esac
