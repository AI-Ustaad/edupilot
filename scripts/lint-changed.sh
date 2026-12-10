#!/bin/sh
# lint-changed.sh — T12: fail when a changed non-test source file contains an
# explicit `as any` cast. (`@typescript-eslint/no-explicit-any` is `warn` in
# .eslintrc.json; this script is the hard gate for casts on changed files
# until the pre-existing `: any` annotation backlog is cleared — see README.)
#
# Usage: sh scripts/lint-changed.sh [base-ref]
#   base-ref defaults to `main`; the diff is base...HEAD.
#   Exits 0 when no changed file contains a cast, 1 otherwise.
set -eu

BASE="${1:-main}"
FILES=$(git diff --name-only --diff-filter=ACMR "$BASE"...HEAD -- '*.ts' '*.tsx' 2>/dev/null | grep -v -E '__tests__/|\.test\.tsx?$' || true)

if [ -z "$FILES" ]; then
  echo "lint:changed: no changed non-test source files vs $BASE"
  exit 0
fi

# Word-boundary match for `as any` (so a comment like "has any" is not flagged).
HITS=$(echo "$FILES" | xargs grep -nE '(^|[^A-Za-z])as any([^A-Za-z]|$)' 2>/dev/null || true)

if [ -n "$HITS" ]; then
  echo "lint:changed: explicit 'as any' casts found in changed files:"
  echo "$HITS"
  exit 1
fi

echo "lint:changed: no 'as any' casts in changed files vs $BASE"
exit 0
