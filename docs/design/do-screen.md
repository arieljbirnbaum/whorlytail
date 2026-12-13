# Do

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Do: the main execution view of one Whorlytail plan. Plan and Review are sibling surfaces
([plan-screen.md](plan-screen.md), [review-screen.md](review-screen.md)); shared chrome and how
the spatial calendar reads across modes are in [plan-modes.md](plan-modes.md).

This is a UX spec, and it is abstract: orthogonal to any particular client. It defines regions,
axes, budgets, and behaviours. Each client maps that layout onto its own screen, whether the
client is web and desktop or Android. The layout designed now is mobile and portrait, so the
screen stays simple. Desktop and landscape wait for a later iteration. A wide client maps this
portrait column. Depth, strain, and ordering are judgements the screen makes for display.
The Lean spec and the core stay structural.
Decisions of 2026-12-05; view names Plan / Do / Review on 2026-12-13.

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
one shows less. How that scaling works is tried in the experiments below, not fixed here.
What does not fit the budget collapses into a visible signpost.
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

An `inProgress` goal stays in Now when it still requires a `needsAction` or `inProgress`
goal. A `cancelled` requirement no longer stands in the way. The screen shows that
disagreement as different from an ordinary in-progress goal, and keeps the goal in the
present.

## Portrait first

This iteration is a single column. Time runs down it. There is no horizontal axis. Desktop and
landscape layouts are deferred, which is why the column stays the whole screen for now.

When landscape is revisited, Ariel's leaning is that the horizontal axis carries scale and
hierarchy, as an earlier prototype did. Also noted for that later pass: a selected goal's detail
beside the bands, the cycle, or critical-path emphasis.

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
band. The due date and the cycle decide emphasis. Which of those pulls wins the order inside
the band is an experiment, below.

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
up the band runs is an experiment, below.

**Now**, the anchor, and where the screen opens. In-progress goals, goals that can be acted on,
and overdue goals with their strain. Goals in a current cycle at full prominence. Other
actionable goals quieter, or folded into a count. A signpost in this band has the shape of
"4 more you could start".

**Next**, the first band below Now. The nearest work that cannot be acted on yet, at the most
detail any future band gets.

**Further down.** Blocked goals, deeper the further out they are. A goal with no date is placed
by dependency depth. Detail thins as the bands get further from Now. A signpost here has the
shape of "9 further downstream".

A parent requires its children. While a child is `needsAction` or `inProgress`, the parent
is drawn downstream of that child. A `cancelled` child no longer stands in the way. How a
parent looks once every child is finished or cancelled is an experiment, below.

## Experiments

The four questions below are settled by trying them, not up front. The client offers every
candidate listed here, and switches among them through an experiments panel. The panel is a
development and alpha affordance, sometimes called cheats. It stays hidden in normal use. Each
list is candidates for that panel, not a decision. None of them is a new field in the spec.

### How the detail budget scales

The budget varies with the space on screen. These are ways to spend it.

- **Row shares.** Each band is given a number of rows, and those numbers grow in proportion to
  the viewport height. Past a band's rows, the rest is that band's signpost.
- **Now first.** Now takes rows up to a cap that still leaves a glimpse of the past above and of
  Next below, because the screen opens on Now. The height that remains is split among the other
  bands, with bands further from Now getting less, and each leftover is a signpost.
- **Thinner with distance.** Now has the largest share. Each band further from Now, up or down,
  has a strictly smaller share. Viewport height scales the shares together.
- **One goal, then a signpost.** Past, Next, and the first band below Next each show one goal and
  a signpost. Now uses the height that remains.

### How far the past band runs

For these candidates a past goal takes the instant the screen already has: its due point, or else
the cycle it was scheduled in. A goal with neither is treated as among the newest. That
placement is part of the trial. The windows differ in where they cut.

- **Today.** Finished, cancelled, and missed work whose instant falls on the local day that
  contains now. Older work is one signpost.
- **This cycle so far.** The same kinds of work, from the current cycle's `startTime` up to now.
  When more than one track has a current cycle, the window starts at the earliest of those start
  times. Older work is one signpost.
- **This cycle and the previous one.** The current cycle so far, plus, on each track, the cycle
  that ended most recently, so the band crosses the boundary just passed.
- **No cutoff.** Every finished, cancelled, and missed goal is in the band. Detail thins as the
  player scrolls up, and signposts mark the stretches in between.
- **A short count.** A few of the most recently over sit nearest Now. The rest is one signpost.
  A taller screen does not reach further back; it only spends more detail inside that count.

### A parent whose children are all done

Every child is finished or cancelled, so those parent links no longer stand in the way. The
parent may still require some other goal. These candidates are for a parent that can now be
acted on.

- **Close-out.** The parent sits in Now as its own kind of row, distinct from a goal the player
  could start. The row is there to finish the parent.
- **Ordinary goal.** The parent sits in Now like any other goal that can be acted on. The row
  does not say close-out.
- **Behind the signpost.** The parent is counted in Now's signpost until the player opens it, so
  it does not take a full row ahead of work to start.
- **In Next, and signalled.** The parent stays in Next, and the row is marked as a goal that
  could already be acted on. That is a deviation from placement by when the goal can be acted on,
  so the signal is required. It tries keeping close-out out of the list of goals to start.

### Order inside a band

The band is already fixed. These orders only move goals inside it.

- **Due point.** The earliest due point toward the top. Goals with no due point follow, in a
  stable order. The current cycle changes prominence, not this order.
- **Cycle, then due point.** Goals scheduled into a current cycle come first, then the earliest
  due point, then goals with neither.
- **In progress, then due point.** In Now, `inProgress` goals come first, then the earliest due
  point, which also brings the strongest strain up with it. Other bands use the due-point order.
- **Fewest steps.** Fewer dependency steps toward the top, with the due point breaking ties. In
  Now the goals that can be acted on are already unblocked, so this order shows itself in Next
  and further down.
- **Manual.** The player orders the band. A due point and the cycle are markers on the row. The
  order does not cross a band boundary. A move that carries a goal down into a later band is
  punting.

## Open after bare function

These are real, but they wait until the whole model is on screen and playable. Do not reshape
the presentation to chase them first.

- **Open on Now.** The layout above already says the screen opens anchored on Now, with past
  reached by scrolling up. The first web paint does not yet train the viewport on the Now
  band or its signpost; past rows can sit in the opening frame. That scroll/anchor behaviour
  is required, not optional, once the bare surface is done.
- **Visual hierarchy.** With the fixtures loaded, the column reads as one mass of similar
  rows. Bands, prominence, strain, close-out, and signposts are hard to tell apart, so the
  experiment candidates cannot be judged fairly yet. Treat that as a presentation debt after
  the model is complete, not as a reason to redesign layout before the remaining structure
  is wired.
