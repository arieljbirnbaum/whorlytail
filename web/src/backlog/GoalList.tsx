import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { match } from "ts-pattern";
import type { IconName } from "../../../design/src/icons.ts";
import type { GoalTree } from "../domain/goalTree.ts";
import { highlightTitle } from "../domain/goalTree.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { dependencyId } from "../domain/planTables.ts";
import type {
  DependencyEdge,
  GoalState,
  PlanListing,
} from "../domain/types.ts";
import { Icon } from "../Icon.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";

type Arc = {
  readonly id: string;
  readonly path: string;
  readonly endX: number;
  readonly endY: number;
};

function stateIcon(state: GoalState): IconName {
  return match(state)
    .returnType<IconName>()
    .with("needsAction", () => "state-todo")
    .with("inProgress", () => "state-active")
    .with("completed", () => "state-done")
    .with("cancelled", () => "state-dropped")
    .exhaustive();
}

function useDependencyArcs(
  listRef: RefObject<HTMLDivElement | null>,
  edges: readonly DependencyEdge[],
  activeGoal: string | null,
  isOpen: boolean,
): readonly Arc[] {
  const [arcs, setArcs] = useState<readonly Arc[]>([]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || activeGoal === null || !isOpen) {
      setArcs([]);
      return;
    }
    const measure = () => {
      const origin = list.getBoundingClientRect();
      const nodes = new Map<string, HTMLElement>();
      for (const node of list.querySelectorAll<HTMLElement>("[data-goal]")) {
        const id = node.dataset.goal;
        if (id !== undefined) {
          nodes.set(id, node);
        }
      }
      const next: Arc[] = [];
      for (const edge of edges) {
        if (edge.blocker !== activeGoal && edge.blocked !== activeGoal) {
          continue;
        }
        const from = nodes.get(edge.blocker);
        const to = nodes.get(edge.blocked);
        if (from === undefined || to === undefined) {
          continue;
        }
        const a = from.getBoundingClientRect();
        const b = to.getBoundingClientRect();
        const startX = a.right - origin.left;
        const startY = a.top + a.height / 2 - origin.top;
        const endX = b.right - origin.left;
        const endY = b.top + b.height / 2 - origin.top;
        const bend = Math.max(startX, endX) + 22;
        next.push({
          id: dependencyId(edge),
          path: `M ${String(startX)} ${String(startY)} C ${String(bend)} ${String(startY)}, ${String(bend)} ${String(endY)}, ${String(endX)} ${String(endY)}`,
          endX,
          endY,
        });
      }
      setArcs(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => {
      observer.disconnect();
    };
  }, [listRef, activeGoal, edges, isOpen]);

  return arcs;
}

export function GoalList(props: {
  readonly tree: GoalTree;
  readonly plans: readonly PlanListing[];
  readonly query: string;
  readonly selected: string | null;
  readonly focused: string | null;
  readonly isOpen: boolean;
  readonly onFocus: (goal: string | null) => void;
  readonly onSelect: (goal: string | null) => void;
}) {
  const { tree, plans, query, selected } = props;
  const listRef = useRef<HTMLDivElement | null>(null);
  const arcs = useDependencyArcs(
    listRef,
    tree.arcs,
    props.focused ?? selected,
    props.isOpen,
  );
  const accents = useAppSelector((state) => state.planAccents);
  const planNames = new Map(plans.map((plan) => [plan.plan, plan.name]));
  const setFocused = props.onFocus;
  const setSelected = props.onSelect;

  return (
    <div className="wt-goal-list" ref={listRef}>
      <ul>
        {tree.rows.map((row, index) => {
          const id = row.goal.goal;
          const accent =
            planAccentSelectors.selectById(accents, row.plan)?.accent ??
            "slate";
          const previous = tree.rows[index - 1];
          const startsPlan = plans.length > 1 && previous?.plan !== row.plan;
          return (
            <li
              key={id}
              className="wt-goal-item"
              data-sequence={row.followsPrevious}
              data-plan-start={startsPlan}
              style={{ paddingLeft: Math.min(row.depth, 6) * 16 }}
            >
              <button
                type="button"
                className="wt-goal"
                data-goal={id}
                data-plan={row.plan}
                data-depth={row.depth}
                data-visibility={row.visibility}
                aria-pressed={selected === id}
                aria-description={planNames.get(row.plan)}
                onFocus={() => {
                  setFocused(id);
                }}
                onBlur={() => {
                  setFocused(null);
                }}
                onClick={() => {
                  setSelected(selected === id ? null : id);
                  setFocused(selected === id ? null : id);
                }}
              >
                <span
                  className="wt-goal-accent"
                  style={{ background: planAccentSolidVar(accent) }}
                />
                <span className="wt-goal-state" data-state={row.goal.state}>
                  <Icon name={stateIcon(row.goal.state)} sizePx={14} />
                </span>
                <span className="wt-goal-title">
                  {highlightTitle(row.goal.title, query).map((part) =>
                    part.highlighted ? (
                      <mark key={part.start}>{part.text}</mark>
                    ) : (
                      <span key={part.start}>{part.text}</span>
                    ),
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <svg className="wt-goal-arcs" aria-hidden="true">
        {arcs.map((arc) => (
          <g key={arc.id} data-block-arc={arc.id}>
            <path d={arc.path} />
            <circle cx={arc.endX} cy={arc.endY} r={2.5} />
          </g>
        ))}
      </svg>
    </div>
  );
}
