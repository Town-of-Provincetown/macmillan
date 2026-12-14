#!/usr/bin/env bash
# Offline checks of the checked-in public datasets and local simulation.
set -euo pipefail
cd "$(dirname "$0")/.."
for suite in scripts/verify_*.mjs; do
  echo "Checking $suite"
  node --experimental-strip-types "$suite"
done
for suite in terrain buildings_roads flood marine infra; do
  python3 "scripts/verify_${suite}.py"
done
python3 pilot/qr/generate_qr_sheet.py --verify
