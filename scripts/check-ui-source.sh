#!/usr/bin/env bash
# Fail when the legacy Pixi board, Plans picker, or duplicate Storybook
# or shell surfaces reappear. Storybook and production must import the
# same Vue components from web/src/design/.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
web=$root/web
failed=0

fail() {
  echo "ERROR: $1" >&2
  failed=1
}

if grep -q '"pixi.js"' "$web/package.json"; then
  fail "pixi.js is listed in web/package.json"
fi

if grep -q 'node_modules/pixi.js' "$web/package-lock.json"; then
  fail "pixi.js is present in web/package-lock.json"
fi

if [ -d "$web/src/scene" ]; then
  fail "web/src/scene/ reappeared"
fi

if [ -f "$web/src/shell/PlanBoardLeaf.vue" ]; then
  fail "web/src/shell/PlanBoardLeaf.vue reappeared"
fi

if [ -f "$web/src/shell/PlanSetup.vue" ]; then
  fail "web/src/shell/PlanSetup.vue reappeared"
fi

if command -v rg >/dev/null 2>&1; then
  pixi_hits=$(rg -n --glob '!**/node_modules/**' --glob '!**/dist/**' --glob '!**/storybook-static/**' --glob '!**/package-lock.json' 'from ["'\'']pixi\.js["'\'']|import\(["'\'']pixi\.js["'\'']\)' "$root" || true)
else
  pixi_hits=$(grep -R -nE --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=storybook-static --exclude=package-lock.json 'from ["'\'']pixi\.js["'\'']|import\(["'\'']pixi\.js["'\'']\)' "$root" || true)
fi

if [ -n "$pixi_hits" ]; then
  printf '%s\n' "$pixi_hits" >&2
  fail "pixi.js import found"
fi

surface_names='CalendarSurface.vue FocusSurface.vue ReviewSurface.vue BacklogTray.vue ChronographRail.vue CycleLogRail.vue GoalDetailModal.vue CycleEditorModal.vue PlanEditorModal.vue ConfirmDeleteModal.vue SettingsModal.vue'

for name in $surface_names; do
  if [ ! -f "$web/src/design/surfaces/$name" ]; then
    fail "missing design surface web/src/design/surfaces/$name"
  fi
done

scan_duplicate_surfaces() {
  local dir=$1
  local label=$2
  if [ ! -d "$dir" ]; then
    return
  fi
  while IFS= read -r file; do
    base=$(basename "$file")
    for name in $surface_names; do
      if [ "$base" = "$name" ]; then
        fail "$label defines duplicate surface $file instead of importing from web/src/design/"
      fi
    done
  done < <(find "$dir" -type f -name '*.vue' | sort)
}

scan_duplicate_surfaces "$web/stories" "web/stories"
scan_duplicate_surfaces "$web/src/shell" "web/src/shell"

if [ "$failed" -ne 0 ]; then
  exit 1
fi

echo "UI source-of-truth checks passed."
