import { useLayoutEffect, useMemo, useRef } from "react";
import { match } from "ts-pattern";
import { instantMs } from "../domain/time.ts";
import type { Goal } from "../domain/types.ts";
import { planChange } from "../domain/undo.ts";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { tablesOf } from "../replica/optimistic.ts";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";
import {
  buildFocusBoard,
  type FocusLane,
  type FocusLaneGroup,
} from "./focusLanes.ts";
import { GoalStateGlyph } from "./GoalStateGlyph.tsx";

function laneTitle(lane: FocusLane): string {
  return match(lane)
    .with("finished", () => "Finished")
    .with("unfinished", () => "Unfinished")
    .with("now", () => "Now")
    .with("next", () => "Next")
    .with("later", () => "Later")
    .exhaustive();
}

function cycleCaption(group: FocusLaneGroup): string {
  const start = new Date(instantMs(group.cycle.interval.startTime));
  return start.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function FocusStream(props: { readonly nowMs: number }) {
  const editor = useWorkspaceEditor();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const cycles = useAppSelector((state) =>
    cycleSelectors.selectAll(state.cycles),
  );
  const memberships = useAppSelector((state) =>
    cycleMembershipSelectors.selectAll(state.cycleMemberships),
  );
  const tracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const schedule = useAppSelector((state) =>
    scheduleSelectors.selectAll(state.schedule),
  );
  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));

  const board = useMemo(() => {
    const tracksById = new Map(tracks.map((track) => [track.track, track]));
    const membershipsByCycle = new Map(
      memberships.map((entry) => [entry.cycle, entry]),
    );
    const goalsById = new Map(goals.map((goal) => [goal.goal, goal]));
    const inputs = cycles.flatMap((cycle) => {
      const membership = membershipsByCycle.get(cycle.cycle);
      const track =
        membership === undefined ? undefined : tracksById.get(membership.track);
      if (track === undefined) {
        return [];
      }
      return [
        {
          cycle,
          plan: track.plan,
          track: track.track,
          review: tablesOf(editor.contents, track.plan).cycleReviews[
            cycle.cycle
          ],
        },
      ];
    });
    return buildFocusBoard(inputs, goalsById, schedule, props.nowMs);
  }, [
    cycles,
    memberships,
    tracks,
    goals,
    schedule,
    editor.contents,
    props.nowMs,
  ]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller === null || board.anchor === null) {
      return;
    }
    const target = scroller.querySelector(`[data-lane="${board.anchor}"]`);
    if (target instanceof HTMLElement) {
      scroller.scrollTop +=
        target.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top;
    }
  }, [board.anchor]);

  const planName = (plan: string): string =>
    plans.find((entry) => entry.plan === plan)?.name ?? plan;

  const setState = (goal: Goal, plan: string, state: Goal["state"]) => {
    editor.edit([
      planChange(plan, [{ command: "setState", goal: goal.goal, state }]),
    ]);
  };

  return (
    <section className="wt-focus-stream" aria-label="Focus">
      {board.empty ? (
        <div className="wt-focus-empty">
          <p>Nothing scheduled right now</p>
        </div>
      ) : (
        <div className="wt-focus-scroll" ref={scrollerRef}>
          {board.groups.map((group) => (
            <section
              key={`${group.lane}:${group.cycle.cycle}`}
              className="wt-focus-band"
              data-lane={group.lane}
            >
              <header className="wt-focus-band-label">
                <span>{laneTitle(group.lane)}</span>
                <button
                  type="button"
                  className="wt-focus-cycle"
                  onClick={() => {
                    editor.open({
                      kind: "cycle",
                      plan: group.plan,
                      cycle: group.cycle.cycle,
                    });
                  }}
                >
                  {planName(group.plan)} · {cycleCaption(group)}
                </button>
              </header>
              <ul className="wt-focus-items">
                {group.items.map((item) => (
                  <li key={item.goal.goal} className="wt-focus-row">
                    <GoalStateGlyph
                      goal={item.goal}
                      onChange={(state) => {
                        setState(item.goal, item.plan, state);
                      }}
                    />
                    <button
                      type="button"
                      className="wt-focus-goal"
                      onClick={() => {
                        editor.open({
                          kind: "goal",
                          plan: item.plan,
                          goal: item.goal.goal,
                        });
                      }}
                    >
                      {item.goal.title.length === 0
                        ? "Untitled"
                        : item.goal.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
