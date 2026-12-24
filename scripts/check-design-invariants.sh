#!/usr/bin/env bash
# Static CI guardrail for Whorlytail design invariants.
# Usage: ./scripts/check-design-invariants.sh <web-src-dir>
set -euo pipefail

TARGET="${1:-web/src}"
FAILED=0

echo "Checking Whorlytail design invariants in: $TARGET"

# 1. Ban raw Unicode dropdown triangles/carets in UI source
if rg -n '[▾▼▸►⌄]' "$TARGET" --glob '!**/tokens.*' --glob '!**/*.test.*'; then
  echo "ERROR: Raw Unicode caret/chevron found. Import the SVG chevron from the icon registry instead."
  FAILED=1
fi

# 2. Ban hardcoded hex colors outside tokens.css / tokens.ts / test fixtures
if rg -n '#[0-9a-fA-F]{3,8}\b' "$TARGET" --glob '*.css' --glob '*.tsx' --glob '!**/tokens.*' --glob '!**/icons.*' --glob '!**/*.test.*'; then
  echo "ERROR: Hardcoded hex color found outside tokens.css/tokens.ts. Use var(--wt-*) tokens."
  FAILED=1
fi

# 3. Ban known modal explainer bloat strings
if rg -ni 'changes save automatically|autosaves · undo reverts' "$TARGET" --glob '!**/*.test.*'; then
  echo "ERROR: Forbidden modal explainer copy found."
  FAILED=1
fi

if [ "$FAILED" -ne 0 ]; then
  exit 1
fi
echo "All static design invariants passed."
