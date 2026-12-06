#!/usr/bin/env bash
# Does this pull request need CI? Run in the checkout of GitHub's merge commit (fetch-depth: 2);
# ci.yml appends stdout to $GITHUB_OUTPUT. Prints `run=false' only when every changed path is
# under docs/ or is one of the two agreed lists in .cerebro/, none of which the build, the tests
# or the image reads; anything else, and anything it cannot tell, is `run=true'. ci.yml's
# `paths-ignore' names the same paths for a push to main.
set -euo pipefail

answer() {
  echo "ci-needed: $2" >&2
  echo "run=$1"
  exit 0
}

git rev-parse --verify --quiet 'HEAD^2' >/dev/null || answer true "HEAD is not a merge commit"

changed="$(mktemp)"
trap 'rm -f "$changed"' EXIT
# The first parent is the base branch, so this is what merging changes. Without rename detection a
# file moved to an exempt path still shows where it left.
git diff --name-only --no-renames -z 'HEAD^1' HEAD >"$changed"

count=0
while IFS= read -r -d '' path; do
  case "$path" in
    docs/* | .cerebro/requirements.md | .cerebro/test-architecture.md) ;;
    *) answer true "$path needs CI" ;;
  esac
  count=$((count + 1))
done <"$changed"

((count > 0)) || answer true "no changed paths"
answer false "none of the $count changed paths needs CI"
