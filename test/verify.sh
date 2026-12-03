#!/bin/bash
# Regenerates every engine-made fixture and story, then runs every headless check. usage: pnpm verify
# The regenerated fixtures are committed: `git diff stories/fixtures` after a run shows exactly what output changed
# (CI fails when they differ from the commit).
set -euo pipefail
cd "$(dirname "$0")/.."
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
npx tsc --noEmit -p tsconfig.json
npx tsc --noEmit -p tsconfig.scripts.json
npx vpx test/fixtures/gen-e2e-fixtures.ts > "$logs/e2e.log" || { tail -20 "$logs/e2e.log"; exit 1; }
tail -1 "$logs/e2e.log"
node stories/scripts/gen-e2e-stories.mjs > /dev/null
npx vpx test/fixtures/gen-real-fixtures.ts > "$logs/real.log" || { tail -20 "$logs/real.log"; exit 1; }
npx vpx stories/scripts/gen-real-stories.ts > /dev/null
npx vpx test/checks/check.ts > "$logs/check.log" || { tail -30 "$logs/check.log"; exit 1; }
tail -1 "$logs/check.log"
npx vpx test/checks/check-lines.ts > "$logs/lines.log" || { tail -20 "$logs/lines.log"; exit 1; }
tail -2 "$logs/lines.log"
npx tsc --noEmit -p tsconfig.stories.json
npx vpx test/e2e/check-e2e.ts "$@"
