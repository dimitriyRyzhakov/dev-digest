#!/usr/bin/env bash
# Runs vitest in a directory holding a fixture + its generated *.test.ts.
# Borrows vitest from reviewer-core/node_modules, so nothing is installed.
# Usage: run-vitest.sh <dir> [--json <report.json>]
set -eu
DIR="$(cd "$1" && pwd)"; shift
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
NM="$ROOT/reviewer-core/node_modules"
[ -d "$NM/vitest" ] || { echo "vitest not found in $NM (run npm install in reviewer-core)" >&2; exit 2; }
[ -e "$DIR/node_modules" ] || ln -s "$NM" "$DIR/node_modules"
trap 'rm -f "$DIR/node_modules"' EXIT
EXTRA=()
if [ "${1:-}" = "--json" ]; then EXTRA=(--reporter=default --reporter=json --outputFile="$2"); fi
cd "$DIR" && "$NM/.bin/vitest" run --root "$DIR" --dir "$DIR" ${EXTRA[@]+"${EXTRA[@]}"}
