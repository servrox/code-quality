#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

repo=servrox/code-quality
registry=https://registry.npmjs.org
package_path=@servrox%2fcode-quality
staging_workflow=.github/workflows/publish-release.yml
stable_version='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

fail() {
  printf '%s\n' "$*" >&2
  return 1
}

api() { gh api "repos/$repo/$1" "${@:2}"; }
release_api() { GH_TOKEN="${RELEASE_TOKEN:?Set the release App token}" api "$@"; }

optional_api() {
  local response
  if response=$(api "$@" 2>&1); then
    printf '%s\n' "$response"
  elif [[ "$response" != *'(HTTP 404)'* ]]; then
    fail "$response"
  fi
}

npm_get() { curl --fail --silent --show-error --max-time 30 "$registry/$1"; }
registry_version() { npm_get "$package_path/latest" | jq -er .version; }
github_latest() { optional_api releases/latest | jq -r .tag_name; }
release_json() { optional_api "releases/tags/$1"; }

tag_commit() {
  local object type sha
  object=$(optional_api "git/ref/tags/$1") || return 1
  while [[ -n "$object" ]]; do
    read -r type sha < <(jq -er '.object | [.type, .sha] | @tsv' <<< "$object") || return 1
    case "$type" in
      commit) printf '%s\n' "$sha"; return ;;
      tag) object=$(api "git/tags/$sha") || return 1 ;;
      *) fail "Tag $1 does not resolve to a commit."; return 1 ;;
    esac
  done
}

release_candidate() {
  local version=$1 locator commit run attempt pull attempt_path
  locator=$(npm_get "-/npm/v1/attestations/$package_path@$version" |
    jq -er --arg repo "$repo" --arg version "$version" --arg workflow "$staging_workflow" -f scripts/release/npm-provenance.jq)
  read -r commit run attempt <<< "$locator"
  attempt_path="actions/runs/$run/attempts/$attempt"
  api "$attempt_path" | jq -e --arg sha "$commit" --arg repo "$repo" --arg workflow "$staging_workflow" '
    .event == "push" and .head_branch == "main" and .head_sha == $sha
    and .head_repository.full_name == $repo and .path == $workflow' >/dev/null ||
    { fail "npm provenance does not match the protected-main staging run."; return 1; }
  git merge-base --is-ancestor "$commit" "$GITHUB_SHA" ||
    { fail "The staged commit is not in main history."; return 1; }
  pull=$(api "commits/$commit/pulls" --paginate --slurp |
    jq -er --arg sha "$commit" --arg repo "$repo" --arg app "${RELEASE_APP:?Set the Release Please App slug}" \
      -f scripts/release/merged-release-pr.jq | jq -er .number)
  printf '%s %s %s %s\n' "$commit" "$run" "$attempt" "$pull"
}

assert_staging_success() {
  api "actions/runs/$1/attempts/$2/jobs" |
    jq -e 'any(.jobs[]; .name == "trusted-stage" and .conclusion == "success")' >/dev/null ||
    { fail "The trusted staging job did not succeed."; return 1; }
}

assert_current_candidate() {
  local commit=$1 version=$2 staged_transition current_transition
  staged_transition=$(git log --first-parent -1 --format=%H "$commit" -- .release-please-manifest.json)
  current_transition=$(git log --first-parent -1 --format=%H "$GITHUB_SHA" -- .release-please-manifest.json)
  [[ -n "$staged_transition" && "$staged_transition" == "$current_transition" ]] ||
    { fail "The staging run belongs to a different candidate for $version."; return 1; }
}

staged_hash() (
  local run=$1 attempt=$2 version=$3 commit=$4 directory
  directory=$(mktemp -d)
  trap 'rm -rf -- "$directory"' EXIT
  gh run download "$run" --repo "$repo" --name "npm-staging-receipt-$attempt" --dir "$directory" ||
    { fail "Could not download staging receipt for run $run, attempt $attempt."; return 1; }
  jq -er --arg version "$version" --arg commit "$commit" '
    select(.version == $version and .commit == $commit) | .sha256 | select(test("^[a-f0-9]{64}$"))
  ' "$directory/receipt.json" || fail "Staging receipt has the wrong version, commit or SHA-256."
)

published_hash() { npm_get "$package_path/-/code-quality-$1.tgz" | sha256sum | cut -d ' ' -f 1; }

assert_current_main() {
  api branches/main | jq -e --arg sha "$GITHUB_SHA" '.protected and .commit.sha == $sha' >/dev/null ||
    fail "This run no longer represents current protected main."
}

release_notes() {
  local version=$1 commit=$2 notes
  notes=$(api "contents/CHANGELOG.md?ref=$commit" -H 'Accept: application/vnd.github.raw+json' |
    awk -v version="$version" '/^## / { if (section) exit; section = index($0, "## [" version "]") == 1; next }
      section {print}')
  [[ -n "$notes" ]] || { fail "No changelog notes for $version at $commit."; return 1; }
  printf '%s\n' "$notes"
}

create_release() {
  local tag=$1 commit=$2 notes=$3 target
  assert_current_main
  target=$(tag_commit "$tag")
  if [[ -z "$target" ]]; then
    release_api git/refs -f ref="refs/tags/$tag" -f sha="$commit" >/dev/null
  fi
  [[ "$(tag_commit "$tag")" == "$commit" ]] || { fail "Tag $tag changed before publication."; return 1; }
  release_api releases -f tag_name="$tag" -f target_commitish="$commit" -f name="$tag" -f body="$notes" \
    -f make_latest=true >/dev/null
}

pull_tagged() {
  local labels
  labels=$(api "issues/$1/labels" --paginate --slurp) || return 2
  jq -e '[.[][] | .name] | index("autorelease: tagged") != null and index("autorelease: pending") == null' \
    <<< "$labels" >/dev/null
}

mark_tagged() {
  printf '%s\n' '{"labels":["autorelease: tagged"]}' |
    api "issues/$1/labels" --method POST --input - >/dev/null
  optional_api "issues/$1/labels/autorelease%3A%20pending" --method DELETE >/dev/null
}

marker() { printf '<!-- npm-release:%s:%s -->' "$1" "$2"; }

issue_number() {
  api "issues?state=$3&per_page=100" --paginate --slurp |
    jq -er --arg marker "$(marker "$1" "$2")" '
      [.[][] | select(.pull_request == null and .user.login == "github-actions[bot]"
        and ((.body // "" | split("\n")) | index($marker) != null)) | .number]
      | if length > 1 then error("Multiple handoff issues for the same staged candidate") else .[0] // "" end'
}

close_issue() { api "issues/$1" --method PATCH -f state=closed -f state_reason=completed >/dev/null; }

check_latest() {
  local npm_version=$1 version=$2
  [[ "$npm_version" =~ $stable_version ]] ||
    { fail "Invalid npm Latest version: $npm_version"; return 1; }
  if [[ "$npm_version" == "$version" ]]; then
    return 0
  fi
  if [[ "$(printf '%s\n' "$npm_version" "$version" | sort -V | tail -1)" == "$npm_version" ]]; then
    fail "npm Latest $npm_version is newer than the main candidate $version."
    return 1
  fi
  printf 'pending\n' > "$outcome"
}

reconcile() {
  local version=$1 expected=$2 npm_version tag latest candidate commit run attempt pull target release issue
  local tagged=false tagged_status expected_hash actual_hash notes release_id
  [[ "$version" =~ $stable_version && "$expected" == "$version" ]] ||
    { fail "The requested version must match the stable version in the release manifest."; return 1; }
  npm_version=$(registry_version)
  check_latest "$npm_version" "$version"
  [[ "$npm_version" == "$version" ]] || return 0

  tag=v$version
  latest=$(github_latest)
  if [[ -n "$latest" && "$latest" != "$tag" ]]; then
    [[ "$latest" == v* && "${latest#v}" =~ $stable_version ]] ||
      { fail "Unexpected GitHub Latest tag: $latest"; return 1; }
    [[ "$(printf '%s\n' "$latest" "$tag" | sort -V | tail -1)" == "$tag" ]] ||
      { fail "GitHub Latest $latest is newer than $tag."; return 1; }
  fi

  candidate=$(release_candidate "$version")
  read -r commit run attempt pull <<< "$candidate"
  target=$(tag_commit "$tag")
  [[ -z "$target" || "$target" == "$commit" ]] ||
    { fail "Tag $tag points to a different commit."; return 1; }
  release=$(release_json "$tag")
  if [[ -n "$release" ]]; then
    if [[ -z "$target" ]] || ! jq -e '.draft == false and .prerelease == false' <<< "$release" >/dev/null; then
      fail "GitHub release $tag has an unexpected tag or publication state."
      return 1
    fi
  fi
  issue=$(issue_number "$version" "$commit" open)
  if pull_tagged "$pull"; then
    tagged=true
  else
    tagged_status=$?
    [[ "$tagged_status" == 1 ]] || { fail "Could not read the release PR labels."; return 1; }
  fi
  if [[ "$latest" == "$tag" && -n "$release" && "$tagged" == true && -z "$issue" ]]; then
    printf 'ready\n' > "$outcome"
    return
  fi

  assert_current_candidate "$commit" "$version"
  assert_staging_success "$run" "$attempt"
  expected_hash=$(staged_hash "$run" "$attempt" "$version" "$commit")
  actual_hash=$(published_hash "$version")
  [[ "$expected_hash" == "$actual_hash" && "$expected_hash" =~ ^[a-f0-9]{64}$ ]] ||
    { fail "The published $tag archive does not match the staging receipt (SHA-256)."; return 1; }
  assert_current_main
  [[ "$(registry_version)" == "$version" && "$(github_latest)" == "$latest" ]] ||
    { fail "The latest release changed during verification. Run the workflow again."; return 1; }

  if [[ -z "$release" ]]; then
    notes=$(release_notes "$version" "$commit")
    create_release "$tag" "$commit" "$notes"
  elif [[ "$latest" != "$tag" ]]; then
    release_id=$(jq -er .id <<< "$release")
    release_api "releases/$release_id" --method PATCH -f target_commitish="$commit" -f make_latest=true >/dev/null
  fi
  [[ "$(tag_commit "$tag")" == "$commit" && "$(github_latest)" == "$tag" ]] ||
    { fail "GitHub did not report $tag as Latest on the verified commit."; return 1; }
  if [[ "$tagged" == false ]]; then
    mark_tagged "$pull"
  fi
  issue=$(issue_number "$version" "$commit" open)
  if [[ -n "$issue" ]]; then
    close_issue "$issue"
  fi
  printf 'ready\n' > "$outcome"
}

completed() {
  local latest target
  latest=$(github_latest) || return 2
  target=$(tag_commit "v$version") || return 2
  [[ "$latest" == "v$version" && "$target" == "$GITHUB_SHA" ]] && pull_tagged "$RELEASE_PULL_NUMBER"
}

notify() {
  local issue body status
  [[ "$RELEASE_VERSION" =~ $stable_version && "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ &&
      "$GITHUB_RUN_ID" =~ ^[0-9]+$ && "$RELEASE_STAGE_ID" =~ ^[[:alnum:]_-]+$ &&
      "$RELEASE_PULL_NUMBER" =~ ^[0-9]+$ ]] || { fail "Invalid release handoff data."; return 1; }
  version=$RELEASE_VERSION
  if completed; then return; else status=$?; fi
  [[ "$status" == 1 ]] || { fail "Could not check the release state."; return 1; }
  issue=$(issue_number "$version" "$GITHUB_SHA" all)
  [[ -z "$issue" ]] || return 0
  body=$(cat <<BODY
Approve \`@servrox/code-quality@$version\` in npm with 2FA (stage ID \`$RELEASE_STAGE_ID\`).

[Staging run](https://github.com/$repo/actions/runs/$GITHUB_RUN_ID) for commit \`$GITHUB_SHA\`.

After npm shows this version as Latest, open [Prepare release PR](https://github.com/$repo/actions/workflows/release-please.yml), select **Run workflow** on **main**, and enter \`$version\`.

$(marker "$version" "$GITHUB_SHA")
BODY
)
  issue=$(jq -n --arg title "Release v$version on GitHub after npm approval" --arg body "$body" \
    '{title: $title, body: $body, assignees: ["servrox"]}' |
    api issues --method POST --input - | jq -er .number)
  if completed; then
    close_issue "$issue"
  else
    status=$?
    [[ "$status" == 1 ]] || { fail "Could not check the release state after creating the handoff issue."; return 1; }
  fi
}

main() {
  local expected version
  [[ "$GITHUB_REPOSITORY" == "$repo" && "$GITHUB_REF" == refs/heads/main ]] ||
    { fail "Release automation requires $repo on main."; return 1; }
  if [[ "${1:-}" == notify ]]; then
    notify
    return
  fi
  version=$(jq -er 'select(.name == "@servrox/code-quality") | .version' package.json)
  [[ "$version" == "$(jq -er '.["."]' .release-please-manifest.json)" ]] ||
    { fail "The package version does not match the release manifest."; return 1; }
  expected=$version
  if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
    expected=$EXPECTED_VERSION
  fi
  outcome=$(mktemp)
  trap 'rm -f -- "$outcome"' EXIT
  reconcile "$version" "$expected"
  if [[ "$(cat "$outcome")" == ready ]]; then
    printf 'ready=true\n' >> "$GITHUB_OUTPUT"
    printf 'npm and GitHub Latest agree on %s.\n' "$version" | tee -a "$GITHUB_STEP_SUMMARY"
  else
    printf 'npm Latest has not reached %s. Approve the staged package or wait for npm visibility, then run this workflow again.\n' \
      "$version" | tee -a "$GITHUB_STEP_SUMMARY"
  fi
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
