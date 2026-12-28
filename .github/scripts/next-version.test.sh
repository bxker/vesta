#!/bin/sh
# Tests next-version.sh in a throwaway repository.
set -eu
script=$(cd "$(dirname "$0")" && pwd)/next-version.sh
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
cd "$dir"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
git init -q
commit() { git commit -q --allow-empty -m "$@"; }
failed=0

# want <version, empty for none, or "error"> <options> <commit subject>...
want() {
  expected=$1 options=$2
  shift 2
  git reset -q --hard base
  for m; do commit "$m"; done
  got=$(sh "$script" $options 2>/dev/null) || got=error
  [ "$got" = "$expected" ] || { echo "FAIL: '$got', want '$expected' for: $*"; failed=1; }
}

commit first
git tag base
want error "" "feat: x" # the first release's commit isn't in this history
FIRST_RELEASE=base && export FIRST_RELEASE
want 1.1.0 "" "feat: x" # no tags yet
git reset -q --hard base
git tag v1.2.3
git tag v1.2.3-rc1
git tag v1.10.4 # higher than v1.2.3 only as a number
want "" ""
want 1.11.0 "" "feat: x" "fix: y" "docs: z"
want 1.10.5 "" "fix(push): x" "fix: y"
want 1.10.5 "" "chore(deps): x"
want 1.10.5 "" "docs: x" "No type at all"
want "" "" "docs: x" "ci: y" "test: z" "chore: w"
want 2.0.0 "" "feat!: x" "fix: y"
want 2.0.0 "" "fix(api)!: x"
want 2.0.0 "" "fix: x

BREAKING CHANGE: y"
want error --strict "No type at all"
want error --strict "feature: x"
want 1.11.0 --strict "feat: x"
PR_TITLE="Add x" && export PR_TITLE
want error --strict "feat: x"
PR_TITLE="feat: x"
want error --strict "test: add coverage" "Missing type" # a valid PR title cannot fix a commit
want 1.11.0 --strict "feat: x"
[ $failed = 0 ] && echo "next-version: ok"
