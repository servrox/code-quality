#!/usr/bin/env bash
set -euo pipefail

scenario=$1
source "${2:-scripts/release/finalize-npm-release.sh}"

fixture_version=0.6.1
fixture_commit=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
GITHUB_SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
RELEASE_APP=release-app
state=$(mktemp -d)
trap 'rm -rf -- "$state"' EXIT
outcome="$state/outcome"
calls=${RELEASE_TEST_CALLS:-$state/calls}
touch "$calls"

jq -n --arg version "$fixture_version" --arg commit "$fixture_commit" '
  {
    attestations: [{
      predicateType: "https://slsa.dev/provenance/v1",
      bundle: {dsseEnvelope: {payload: ({
        subject: [{name: ("pkg:npm/%40servrox/code-quality@" + $version)}],
        predicate: {
          buildDefinition: {
            externalParameters: {workflow: {
              repository: "https://github.com/servrox/code-quality",
              path: ".github/workflows/publish-release.yml",
              ref: "refs/heads/main"
            }},
            internalParameters: {github: {event_name: "push"}},
            resolvedDependencies: [{
              uri: "git+https://github.com/servrox/code-quality@refs/heads/main",
              digest: {gitCommit: $commit}
            }]
          },
          runDetails: {metadata: {
            invocationId: "https://github.com/servrox/code-quality/actions/runs/28/attempts/1"
          }}
        }
      } | tojson | @base64)}}
    }]
  }
' > "$state/attestations.json"

# Only external commands are replaced: the real jq filters, identity checks,
# optional API handling, label checks, and reconciliation all execute below.
curl() {
  printf 'curl %s\n' "$*" >> "$calls"
  [[ "$#" -eq 6 && "$1" == --fail && "$2" == --silent && "$3" == --show-error &&
    "$4" == --max-time && "$5" == 30 ]] || { fail "Unexpected curl arguments: $*"; return 1; }
  case "$6" in
    "$registry/$package_path/latest") jq -n --arg version "$fixture_version" '{version: $version}' ;;
    "$registry/-/npm/v1/attestations/$package_path@$fixture_version") cat "$state/attestations.json" ;;
    *) fail "Unexpected registry request: $6" ;;
  esac
}

git() {
  printf 'git %s\n' "$*" >> "$calls"
  case "$*" in
    "merge-base --is-ancestor $fixture_commit $GITHUB_SHA") return 0 ;;
    "log --first-parent -1 --format=%H $fixture_commit -- .release-please-manifest.json"|\
    "log --first-parent -1 --format=%H $GITHUB_SHA -- .release-please-manifest.json") printf '%s\n' "$fixture_commit" ;;
    *) fail "Unexpected git request: $*" ;;
  esac
}

gh() {
  local argument sha=$fixture_commit app=$RELEASE_APP stage_conclusion=success
  printf 'gh %s\n' "$*" >> "$calls"
  for argument in "$@"; do
    case "$argument" in
      --method|-X|-f|--field|-F|--raw-field|--input)
        printf 'write %s\n' "$*" >> "$calls"
        fail "Unexpected external mutation: $*"
        return 1
        ;;
    esac
  done
  if [[ "$1" == run && "$2" == download ]]; then
    fail 'The staging receipt is unavailable.'
    return 1
  fi
  [[ "$1" == api && "$#" -ge 2 ]] || { fail "Unexpected gh command: $*"; return 1; }
  case "$2" in
    "repos/$repo/releases/latest")
      if [[ "$scenario" == unfinished ]]; then
        printf '{"tag_name":"v0.6.0"}\n'
      else
        jq -n --arg tag "v$fixture_version" '{tag_name: $tag}'
      fi
      ;;
    "repos/$repo/actions/runs/28/attempts/1")
      if [[ "$scenario" == wrong-run ]]; then sha=$GITHUB_SHA; fi
      jq -n --arg sha "$sha" --arg repo "$repo" --arg workflow "$staging_workflow" '
        {event: "push", head_branch: "main", head_sha: $sha,
          head_repository: {full_name: $repo}, path: $workflow}'
      ;;
    "repos/$repo/actions/runs/28/attempts/1/jobs")
      if [[ "$scenario" == completed || "$scenario" == unfinished ]]; then stage_conclusion=failure; fi
      jq -n --arg conclusion "$stage_conclusion" '
        {jobs: [{name: "trusted-stage", conclusion: $conclusion, steps: [
          {name: "Stage with npm Trusted Publishing", conclusion: "success"},
          {name: "Upload staging receipt", conclusion: $conclusion}
        ]}]}'
      ;;
    "repos/$repo/commits/$fixture_commit/pulls")
      if [[ "$scenario" == wrong-pr ]]; then app=another-app; fi
      jq -n --arg sha "$fixture_commit" --arg repo "$repo" --arg app "$app" '
        [[{number: 13, merged_at: "2026-12-03T00:00:00Z", merge_commit_sha: $sha,
          base: {ref: "main", repo: {full_name: $repo}},
          head: {ref: "release-please--branches--main", repo: {full_name: $repo}},
          user: {type: "Bot", login: ($app + "[bot]")}}]]'
      ;;
    "repos/$repo/git/ref/tags/v$fixture_version")
      if [[ "$scenario" == unfinished ]]; then fail 'Not Found (HTTP 404)'; return 1; fi
      jq -n --arg sha "$fixture_commit" '{object: {type: "commit", sha: $sha}}'
      ;;
    "repos/$repo/releases/tags/v$fixture_version")
      if [[ "$scenario" == unfinished ]]; then fail 'Not Found (HTTP 404)'; return 1; fi
      printf '{"id":7,"draft":false,"prerelease":false}\n'
      ;;
    "repos/$repo/issues?state=open&per_page=100") printf '[[]]\n' ;;
    "repos/$repo/issues/13/labels")
      if [[ "$scenario" == unfinished ]]; then
        printf '[[{"name":"autorelease: pending"}]]\n'
      else
        printf '[[{"name":"autorelease: tagged"}]]\n'
      fi
      ;;
    *) fail "Unexpected GitHub request: $*" ;;
  esac
}

reconcile "$fixture_version" "$fixture_version"
cat "$outcome"
