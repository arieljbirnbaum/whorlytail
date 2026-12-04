# Whorlytail spec diagrams

Category-style diagrams of the Lean spec: relations are subobjects of products, laws are commutative diagrams.

| file | content (Lean) |
|---|---|
| `src/01-instant-order.tex` | `≤ ↪ Instant × Instant` and the laws of that linear order (`Instant.lean`) |
| `src/03-backlog-relations.tex` | `Requires`, `parentKey?`, `IsChildOf`/`Comprises` on `backlog.keys` (`Backlog/Basic.lean`) |

Conventions: hooked arrow = mono (dashed = derived mono), dashed harpoon = partial map, red = a Lean law, `⌟` = pullback.

Build: `./build.sh [name ...]` writes `rendered/<name>.{svg,png}` (needs `tectonic` and poppler-utils: tectonic → pdftocairo -svg → pdftoppm -r 200).
Quiver links: `python3 quiver/make_quiver.py` writes `quiver/links.md` and `quiver/links.json` (one link per panel).
