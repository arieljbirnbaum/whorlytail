import { useLayoutEffect, useRef } from "react";
import { match } from "ts-pattern";
import { goalTitle } from "../domain/goalTitle.ts";
import { instantMs } from "../domain/time.ts";
import type { Goal } from "../domain/types.ts";
import { planChange } from "../domain/undo.ts";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { planSelectors } from "../store/plansSlice.ts";
import type { FocusBoard, FocusLane, FocusLaneGroup } from "./focusLanes.ts";
import { GoalStateGlyph } from "./GoalStateGlyph.tsx";

const LANES: readonly FocusLane[] = [
  "finished",
  "unfinished",
  "now",
  "next",
  "later",
];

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

export function FocusStream(props: { readonly board: FocusBoard }) {
  const editor = useWorkspaceEditor();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const board = props.board;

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
          {LANES.map((lane) => {
            const groups = board.groups.filter((group) => group.lane === lane);
            if (groups.length === 0) {
              return null;
            }
            return (
              <section key={lane} className="wt-focus-lane" data-lane={lane}>
                <h2 className="wt-focus-lane-title">{laneTitle(lane)}</h2>
                {groups.map((group) => (
                  <section
                    key={`${group.lane}:${group.cycle.cycle}`}
                    className="wt-focus-band"
                    data-lane-group={group.lane}
                  >
                    <header className="wt-focus-band-label">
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
                            {goalTitle(item.goal)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
