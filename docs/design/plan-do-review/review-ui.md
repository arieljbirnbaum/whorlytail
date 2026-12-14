# Review UI (desktop locks)

Desktop mapping for Review. Abstract UX: [review.md](review.md). Modes: [00-modes.md](00-modes.md).
Plan desktop locks: [plan-ui.md](plan-ui.md). Wire today: [tracks-cycles-api.md](../tracks-cycles-api.md).
Outcome persistence is **not** on the wire yet; this doc specifies the UI. Backend and DB for
outcome notes land with the Review implementation (same effort), not as a separate product
surface.

Decisions of 2026-12-13 (reframed the same day: single-cycle Review).
Visual-structure amendments of 2026-12-14 (Review as HUD dialog; catch-up edits; prominent
Unfinished punt; explicit Finish cycle with settle feedback):
[web-client-visual-structure.md](../web-client-visual-structure.md).

## Unit of Review

Review is **reviewing one cycle** — not a multi-track collage of “last ended per track,” and not
a generic “Review mode board.” The star is **this cycle**: what was planned into it, what
finished or not, what we log, what we punt into the next plan.

Parent/child goals and including/included cycles are **context** around that star. They must
not compete with it for primary layout.

## Entry and Unfinished Business

- Review is a **view of / action on a cycle**, not a peer Plan/Do tab ([modes-ui.md](modes-ui.md)).
- **Primary entry:** from Plan (Focus closed) on an ended cycle, or from the Focus **Unfinished
  Business band**. Chrome names **which cycle** is under review (interval + track cues).
- A cycle **due for review** is **Unfinished Business**: ended, and not yet **finished** (below).
  On Plan: highlight + quest markers. On Focus: UB band.
- **Cycle finished (clears Unfinished Business):** resolved `endTime` ≤ now, **and** a cycle
  outcome note is saved, **and** every goal scheduled into that cycle is **finished**
  (`completed` or `cancelled`). Until all three hold, the ended cycle stays Unfinished Business.
- There is **no** Review landing without a cycle (no empty “pick a cycle” Review mode).

## Layout (desktop)

- One cycle’s retro is the main column.
- **Context** (optional, quieter): parent/child goals of occupants; neighboring / including
  cycles as jump targets back to Plan — not co-equal bucket columns per track.
- Narrow width: stack context under or behind a disclosure; do not force multi-track side-by-side
  retros.

## Buckets

Domain reading: **finished** means `completed` **or** `cancelled`. Two buckets only:

| Bucket | Contents (order) |
| --- | --- |
| **Finished** | `completed`, then `cancelled` |
| **Unfinished** | `inProgress`, then `needsAction` |

Membership: goals **scheduled into this cycle**. Empty buckets omit or collapse.

**Unfinished** is residue: close the loop by **punt** (forward goal + fossilize unmet in this
cycle), same composition as elsewhere — not `setSchedule`-only carry out of the ended cycle.

Still-open rows are visually a step stronger than Finished rows. Overall quieter than Do’s Now.

## Outcome notes (free text)

Alpha shape: **free-text notes** only (no scores, templates, or media).

| Note | Attached to | Role |
| --- | --- | --- |
| Cycle outcome | The cycle under review | Close-out free text: what we learn / adjust for the next plan |
| Goal outcome | A goal | Free text; also editable on **Do** when the player finishes the goal |
| Cycle remarks | The cycle | **Timestamped log entries** written during Do (and shown on Review as context). **Not** the cycle outcome |

- Cycle **outcome** is the main “between buckets” close-out field on Review. It must not be the
  same store as cycle **remarks**, or Review would look prematurely finished and remarks would
  lose their anchor.
- Goal outcomes are per row, optional for punt; writable on Do as soon as the goal is done.
- Clearing Unfinished Business requires the cycle **outcome** saved **and** every scheduled goal
  finished (punt or complete/cancel). Remarks alone never clear UB. A finished cycle may still
  be re-opened from Plan for history.

Backend: persist cycle outcome text, goal outcome text, and an append-only **cycle remark log**
(timestamped entries). Spec/Lean may stay agnostic; wire + DB ship with implementation.

## Acts (desktop)

| Act | Effect |
| --- | --- |
| Open cycle review | From Plan markers / quest or Focus UB band |
| Read buckets | No write |
| Edit cycle outcome | Free text; persists when BE exists |
| Edit goal outcome | Free text on a row; persists when BE exists |
| Punt unfinished | Same bulk composition as Do |
| Jump to Plan | Focus calendar on this cycle (and optional context cycles) |

No evidence/photos. No chart chrome. Heavy structure edits stay on Plan; finishing work stays on
Do unless shared chrome already exposes it.

## Experiments

Same hidden experiments panel pattern.

### Off-cycle finishes in the window

Goals that became `completed` while this cycle’s interval passed, but were never scheduled into
it.

- **Omit.** Retro is schedule-defined only.
- **Include under Finished** with a quiet off-cycle mark.
- **Separate group** under Finished.

## Locked

- Star = **one cycle**; entry from Plan or Focus UB band; not a peer mode tab.
- Buckets = **Finished** (completed, then cancelled) and **Unfinished** (inProgress, then
  needsAction).
- Outcomes = free-text **cycle outcome** and **goal outcome**; cycle **remarks** are a
  separate timestamped log; BE+DB with implementation.
- Residue on Unfinished = **punt**, not schedule-only carry (prominent on Unfinished rows).
- Unfinished Business = ended cycle that is not yet **finished**: missing cycle outcome note
  and/or any scheduled goal still unfinished.
- Chrome: cycle-named HUD over the scene; catch-up edits; explicit **Finish cycle** with
  settle feedback ([web-client-visual-structure.md](../web-client-visual-structure.md)).

## Out of this lock set

- Multi-track default retro window (superseded).
- Separate Cancelled bucket (superseded by Finished ordering).
- Mobile Review mapping.
- Structured outcome schemas, attachments, scores.
