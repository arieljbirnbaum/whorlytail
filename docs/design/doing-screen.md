# Doing

The Doing screen is the main execution view of one Whorlytail plan. This is a UX spec, and it
is abstract: orthogonal to any particular client. It defines regions, axes, budgets, and
behaviours. Each client maps that layout onto its own screen, whether the client is web and
desktop or Android. Depth, strain, and ordering are judgements the screen makes for display.
The Lean spec and the core stay structural. Decisions of 2026-12-05.

## What the screen reads

A plan holds tracks, a backlog, and a partial schedule of goals into cycles. The backlog is the
goals, an acyclic dependency relation, and parent links. A goal stores one status: `needsAction`,
`inProgress`, `completed`, or `cancelled`. A new goal is `needsAction`. The screen speaks of
finished work for `completed` and of cancelled work for `cancelled`. `inProgress` is the
in-progress state.

`a requires b` means `a` depends on `b`. The core stores that edge as `b` blocks `a`. A parent
link runs from child to parent and carries a dependency edge, so the parent requires the child.
A goal has at most one parent. `parent comprises child` and `child isChildOf parent` are the two
readings of that link.

A cycle is the half-open interval `[startTime, endTime)` on a track. Cycles on one track do not
overlap, so at most one cycle on that track contains a given instant. A goal is scheduled into at
most one cycle, and only into a cycle that exists. Cycle bounds are instants. Dates and zones are
described in [time-zones.md](time-zones.md). When the player has set a due point, it is an
instant on that same order, and the screen uses it for placement and for strain. The spec goal
is its status.

From that structure the screen draws a few things the model does not store:

- which goals can be acted on now;
- dependency depth, for a goal with no date: how many steps from being unblocked, counted along
  the dependency relation;
- the strain on an overdue goal;
- the band a goal is drawn in, and where it sits inside that band;
- how much of a region is open, and the signpost for the rest.

Missed work, described with the past band, is another of these display readings.

The person using the screen is the player.

## Nothing is filtered out, only compressed

Every goal on the plan is on this screen. The player can reach any of it by looking closely
enough. The limit is how much can be shown at once without overwhelming, and how clearly the
screen says where to look when there is more.

Each region has a detail budget. The budget is not a fixed count of goals. It varies with the
real estate of the device: a larger screen shows more before the rest collapses, and a smaller
one shows less. What does not fit the budget collapses into a visible signpost.
The signpost stays in the region and names the kind of thing behind it and how much of it there
is, for example "4 more you could start" or "9 further downstream". Following a signpost
reveals more inside that region, on this screen.

## Time is space, top to bottom

The past is above the present, and the future is below. The screen opens anchored on Now. The
past is a scroll upward. The future is a scroll downward.

```
        ▲
        │  past
        │  finished, cancelled, missed
        │  less detail further up
        │
   ═════╪═════  Now     the screen opens here
        │  in progress, actionable, overdue
        │
        │  Next          the first band below Now
        │
        │  further future
        │  blocked goals, deeper the further out
        │  less detail further down
        ▼
```

Next is the first band below Now, and only that. Bands further down show progressively less
detail.

A goal is placed by when it can be acted on.

Finished, cancelled, and missed work sits above Now. That work is over. A goal the player can
act on sits in Now, and so does every goal in the in-progress state. A goal that is still blocked
sits below Now, deeper the further out it is. A goal with no date takes its distance from
dependency depth: how many steps from being unblocked.

An `inProgress` goal stays in Now when it still requires a goal that is not finished. The screen
shows that disagreement as different from an ordinary in-progress goal, and keeps the goal in the
present.

## A second axis

Web and desktop screens have more room across than down. That spare width is a second dimension
of the layout.

A proposal, awaiting Ariel's decision: time stays on the vertical axis on every client, so what
the player learns on one client transfers to the others.

What the horizontal axis carries, when the screen has room for it, is open.

## The current cycle adds weight, not walls

On a track, the current cycle is the cycle that contains the present instant, if there is one. A
plan can have several tracks, and each such cycle counts. A goal scheduled into a current cycle
is drawn at full prominence, in the band where it can be acted on. An unblocked goal outside
those cycles, including a goal with no schedule, still appears in the Now band when it can be
acted on. It is quieter there, or folded into a count in that same band. Being out of cycle
leaves the goal on the screen.

## Punting

Punting belongs on this screen more than anywhere else. Punting moves a goal down, into the
future: the player has decided to act on it later. The gesture can be that move, a drag or a
swipe downward. The goal leaves the place it had and is drawn further down.

A punted goal may be one the player could already have acted on. It then sits lower than "when
it can be acted on" would have put it. The screen shows that placement as the player's, different
from a goal that sits lower because it is still blocked.

Punting is an act on this screen. The goal keeps the status it had.

## Reward skill, not activity

The screen pays off good planning, in the spirit of a game that rewards the player for learning
the skills the game teaches. The skills here are breaking work down, stating dependencies
honestly, and punting on purpose. The payoff is a view that is clearer and richer. Honest
dependencies separate what can be done now from what is only downstream, so the next real step
and what it unlocks are both visible. A list with no dependencies stays flat. The screen keeps
the shape the plan actually has.

The payoff is the view. Checking a box earns no points. Finishing moves the goal from Now into
the past, and the present is clearer for that.

## Rules, and when a goal breaks them

Bands stay strictly ordered in time, top to bottom. Inside a band, a due date or the current
cycle may pull a goal up, and only inside that band. When the goal can be acted on decides the
band. The due date and the cycle decide emphasis and order inside it.

The rules guide the layout. They do not outrank the mission of the tool. The player is a
flexible agent dealing with messy realities, and the screen has to show a situation the rule did
not expect. A deviation is rare, it is chosen consciously, and it is always visibly signalled as
different from the ordinary case. The player can tell a goal the rule placed from a goal an
exception placed.

## Overdue

An overdue goal can still be acted on, and the instant it was due is already in the past. It is
placed by when it can be acted on, so it lives in Now. The past band is work that is over.
Overdue work is still present work, under strain.

The goal is drawn tethered toward the past point where it was due. The lateness reads as a pull
upward from the place the goal actually occupies. The strain is there so the player will want to
release it. Finishing releases it, and the goal joins the past band. Re-dating releases it, by
moving the point the tether aims at. Punting releases it, by moving the goal down into the future
and letting the tether go.

Strain is a drawing of this screen.

## The bands

**Past**, above Now. Finished, cancelled, and missed work, with less detail further up. Missed
work is work whose moment has passed and that is no longer being acted on. It shares this band
with finished and cancelled work. An overdue goal is still actionable, so it is in Now. How far
up the band runs is open.

**Now**, the anchor, and where the screen opens. In-progress goals, goals that can be acted on,
and overdue goals with their strain. Goals in a current cycle at full prominence. Other
actionable goals quieter, or folded into a count. A signpost in this band has the shape of
"4 more you could start".

**Next**, the first band below Now. The nearest work that cannot be acted on yet, at the most
detail any future band gets.

**Further down.** Blocked goals, deeper the further out they are. A goal with no date is placed
by dependency depth. Detail thins as the bands get further from Now. A signpost here has the
shape of "9 further downstream".

A parent requires its children. While a child is unfinished, the parent is drawn downstream of
that child. How a parent looks once every child is done is open.

## Open questions

- How does each band's detail budget scale with the real estate of the device: how much is shown
  in full, how much is compressed, and what a signpost has to say before the player follows it?
- What does the horizontal axis carry when a screen has room for one? Candidates: a selected
  goal's detail beside the bands, parents or subtrees as columns, the cycle, or critical-path
  emphasis.
- A proposal, awaiting Ariel's decision: time stays on the vertical axis on every client, so
  what the player learns transfers between clients.
- How is the past band bounded? How far up does history go, and does that bound move?
- How does a parent appear when every child is done? A proposal on the table: it sits in Now as
  a distinct close-out item, separate from a goal the player could start.
- What orders the goals inside a band, after the band has been fixed and a due date or the
  current cycle has been allowed to pull a goal up within it?
