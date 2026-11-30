#!/usr/bin/env bash
# Live smoke of the grounding tiers against the real FoodData Central and Open Food Facts APIs.
#
#   op run --env-file=apps/api/.env.op -- bash scripts/rn/smoke-grounding.sh
#
# Runs apps/api/src/grounding/live-smoke.test.ts with GROUNDING_LIVE=1. The key comes from the
# environment: `op run` fills it from the 1Password reference in apps/api/.env.op (a copy of
# apps/api/.env.op.example). Without a key the script stops before any request. Jest prints one
# line per case and its exit code is the script's. The key travels in the requests only: no case
# reads or prints a URL.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [ -z "${USDA_FDC_API_KEY:-}" ]; then
  echo "FAIL setup: USDA_FDC_API_KEY is empty. Run: op run --env-file=apps/api/.env.op -- bash scripts/rn/smoke-grounding.sh"
  exit 1
fi

# --reporters=default: in an agent shell Jest 30 swaps in its compact agent reporter, which drops
# the per-case lines whatever --verbose says.
GROUNDING_LIVE=1 npm run test --workspace @coachcal/api -- src/grounding/live-smoke.test.ts --verbose --reporters=default "$@"
