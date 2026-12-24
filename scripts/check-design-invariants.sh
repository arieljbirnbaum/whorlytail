#!/usr/bin/env bash
# Static CI guardrail for Whorlytail design invariants.
# Usage: ./scripts/check-design-invariants.sh <web-src-dir>
set -euo pipefail

TARGET="${1:-web/src}"
FAILED=0

if [ ! -d "$TARGET" ]; then
  echo "ERROR: Design invariant target directory does not exist: $TARGET" >&2
  exit 1
fi

if command -v rg >/dev/null 2>&1; then
  SEARCH_TOOL="rg"
elif command -v grep >/dev/null 2>&1 && command -v find >/dev/null 2>&1; then
  SEARCH_TOOL="grep"
else
  echo "ERROR: Design invariant scan requires ripgrep (rg) or grep+find." >&2
  exit 1
fi

echo "Checking Whorlytail design invariants in: $TARGET"
echo "Search tool: $SEARCH_TOOL"

list_files() {
  find "$TARGET" -type f "$@" | sort
}

ALL_FILES=()
while IFS= read -r file; do
  ALL_FILES+=("$file")
done < <(list_files ! -name 'tokens.*' ! -name '*.test.*')

COLOR_FILES=()
while IFS= read -r file; do
  COLOR_FILES+=("$file")
done < <(list_files \( -name '*.css' -o -name '*.vue' -o -name '*.ts' -o -name '*.tsx' \) \
  ! -name 'tokens.*' ! -name 'icons.*' ! -name '*.test.*' \
  ! -path '*/src/ui/*' ! -path '*/src/shell/*')

echo "Scanning ${#ALL_FILES[@]} UI files and ${#COLOR_FILES[@]} color-scanned files."

if [ "${#ALL_FILES[@]}" -eq 0 ]; then
  echo "ERROR: Design invariant scan found no UI files in $TARGET." >&2
  exit 1
fi

# Search files. Print matches and return 0 when any match exists.
# Return 1 when there are no matches. Any other status fails closed.
search_files() {
  local ignore_case="$1"
  local pattern="$2"
  shift 2
  if [ "$#" -eq 0 ]; then
    return 1
  fi

  local output status
  set +e
  if [ "$SEARCH_TOOL" = "rg" ]; then
    if [ "$ignore_case" = "1" ]; then
      output="$(rg -n -i -- "$pattern" "$@")"
    else
      output="$(rg -n -- "$pattern" "$@")"
    fi
    status=$?
  else
    if [ "$ignore_case" = "1" ]; then
      output="$(grep -nEi -- "$pattern" "$@")"
    else
      output="$(grep -nE -- "$pattern" "$@")"
    fi
    status=$?
  fi
  set -e

  if [ "$status" -eq 0 ]; then
    printf '%s\n' "$output"
    return 0
  fi
  if [ "$status" -eq 1 ]; then
    return 1
  fi
  echo "ERROR: Design invariant search failed with status ${status}." >&2
  if [ -n "${output}" ]; then
    printf '%s\n' "$output" >&2
  fi
  exit 1
}

# 1. Ban raw Unicode dropdown triangles/carets in UI source
if search_files 0 '[▾▼▸►⌄]' "${ALL_FILES[@]}"; then
  echo "ERROR: Raw Unicode caret/chevron found. Import the SVG chevron from the icon registry instead."
  FAILED=1
fi

# 2. Ban hardcoded hex / rgb / hsl colors outside tokens and the icon registry.
# Production Vue/Pixi app sources stay out of this design-token scan.
if [ "${#COLOR_FILES[@]}" -gt 0 ]; then
  if search_files 0 '#[0-9a-fA-F]{3,8}\b' "${COLOR_FILES[@]}"; then
    echo "ERROR: Hardcoded hex color found outside tokens.css/tokens.ts. Use var(--wt-*) tokens."
    FAILED=1
  fi

  if search_files 0 'rgb\(|hsl\(' "${COLOR_FILES[@]}"; then
    echo "ERROR: Hardcoded rgb()/hsl() color found outside tokens. Use var(--wt-*) tokens."
    FAILED=1
  fi
fi

# 3. Ban known modal explainer bloat strings
if search_files 1 'changes save automatically|autosaves · undo reverts' "${ALL_FILES[@]}"; then
  echo "ERROR: Forbidden modal explainer copy found."
  FAILED=1
fi

if [ "$FAILED" -ne 0 ]; then
  exit 1
fi
echo "All static design invariants passed."
