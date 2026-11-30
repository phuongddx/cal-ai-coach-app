#!/usr/bin/env bash
# Live smoke of the grounding tiers against the real FoodData Central and Open Food Facts APIs.
#
#   op run --env-file=apps/api/.env.op -- bash scripts/rn/smoke-grounding.sh
#
# apps/api/.env.op is a git-ignored copy of apps/api/.env.op.example (docs/engineering/infrastructure.md).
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
