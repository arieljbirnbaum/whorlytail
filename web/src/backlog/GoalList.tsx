import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { match } from "ts-pattern";
import type { IconName } from "../../../design/src/icons.ts";
import {
  type GoalRow,
  type GoalTree,
  highlightTitle,
  type PlanSection,
} from "../domain/goalTree.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { dependencyId } from "../domain/planTables.ts";
import type { DependencyEdge, GoalState } from "../domain/types.ts";
import { Icon } from "../Icon.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import type {
  ActiveEdit,
  OutlineAction,
  OutlineEditor,
} from "./useOutlineEditor.ts";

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

function outlineActionFor(event: KeyboardEvent): OutlineAction | null {
  if (
    event.nativeEvent.isComposing ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey
  ) {
    return null;
  }
  if (event.key === "Enter" && !event.shiftKey) {
    return "next";
  }
  if (event.key === "Tab") {
    return event.shiftKey ? "outdent" : "indent";
  }
  return null;
}

function GoalMiniBar(props: {
  readonly editor: OutlineEditor;
  readonly onAction: (action: OutlineAction) => void;
}) {
  const { available, active } = props.editor;
  const actions: readonly {
    readonly action: OutlineAction;
    readonly label: string;
    readonly enabled: boolean;
  }[] = [
    { action: "outdent", label: "Outdent", enabled: available.outdent },
    { action: "indent", label: "Indent", enabled: available.indent },
    {
      action: "next",
      label: "Next",
      enabled: (active?.title.trim().length ?? 0) > 0,
    },
  ];
  return (
    <div className="wt-goal-bar" role="toolbar" aria-label="Goal outline">
      {actions.map(({ action, label, enabled }) => (
        <button
          key={action}
          type="button"
          tabIndex={-1}
          disabled={!enabled}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            props.onAction(action);
          }}
        >
          {action === "next" ? <Icon name="plus" sizePx={12} /> : null}
          {label}
        </button>
      ))}
    </div>
  );
}

function IndentGuides(props: { readonly depth: number }) {
  if (props.depth === 0) {
    return null;
  }
  return (
    <span
      className="wt-goal-guide"
      aria-hidden="true"
      style={{ width: `calc(${String(props.depth)} * var(--wt-grid-step))` }}
    />
  );
}

export function GoalList(props: {
  readonly tree: GoalTree;
  readonly sections: readonly PlanSection[];
  readonly editor: OutlineEditor;
  readonly query: string;
  readonly collapsed: ReadonlySet<string>;
  readonly selected: string | null;
  readonly focused: string | null;
  readonly isOpen: boolean;
  readonly beacon: boolean;
  readonly onFocus: (goal: string | null) => void;
  readonly onSelect: (goal: string | null) => void;
  readonly onToggleCollapsed: (goal: string) => void;
  readonly onRestructure: () => void;
  readonly onCreate: (plan: string) => void;
}) {
  const { tree, sections, editor, query, selected } = props;
  const listId = useId();
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const returnFocusRef = useRef<ActiveEdit | null>(null);
  const active = editor.active;
  const arcs = useDependencyArcs(
    listRef,
    tree.arcs,
    active?.goal ?? props.focused ?? selected,
    props.isOpen,
  );
  const accents = useAppSelector((state) => state.planAccents);
  const searching = query.trim().length > 0;

  const activeGoal = active?.goal ?? null;
  const focusedGoalRef = useRef<string | null>(null);
  const movingRef = useRef(false);
  const [, setMoveCount] = useState(0);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input !== null) {
      if (focusedGoalRef.current !== activeGoal) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      } else if (movingRef.current && document.activeElement !== input) {
        input.focus();
      }
      movingRef.current = false;
      focusedGoalRef.current = activeGoal;
      return;
    }
    focusedGoalRef.current = null;
    movingRef.current = false;
    const target = returnFocusRef.current;
    if (target !== null) {
      returnFocusRef.current = null;
      const list = listRef.current;
      const row = [
        ...(list?.querySelectorAll<HTMLElement>("[data-goal]") ?? []),
      ].find((node) => node.dataset.goal === target.goal);
      const section = [
        ...(list?.querySelectorAll<HTMLElement>("[data-plan-section]") ?? []),
      ].find((node) => node.dataset.planSection === target.plan);
      const next =
        row?.querySelector<HTMLButtonElement>(".wt-goal-body") ??
        section?.querySelector<HTMLButtonElement>(".wt-new-goal");
      next?.focus();
    }
  });

  const perform = (action: OutlineAction) => {
    const next = editor.perform(action);
    if (next === null) {
      returnFocusRef.current = active;
      return;
    }
    movingRef.current = true;
    setMoveCount((count) => count + 1);
    props.onRestructure();
    props.onSelect(next);
  };

  const keepEditor = (event: MouseEvent) => {
    if (active !== null) {
      event.preventDefault();
    }
  };

  const renderRow = (row: GoalRow) => {
    const id = row.goal.goal;
    const editing = active?.goal === id;
    const expanded = searching || !props.collapsed.has(id);
    const glyph = (
      <span className="wt-goal-state" data-state={row.goal.state}>
        <Icon name={stateIcon(row.goal.state)} sizePx={14} />
      </span>
    );
    return (
      <li
        key={id}
        className="wt-goal-item"
        data-sequence={row.followsPrevious}
        onFocus={() => {
          props.onFocus(id);
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) {
            return;
          }
          props.onFocus(null);
          if (!editing) {
            return;
          }
          if (!movingRef.current) {
            editor.finish();
          }
        }}
      >
        <div
          className="wt-goal"
          data-goal={id}
          data-plan={row.plan}
          data-depth={row.depth}
          data-visibility={row.visibility}
          data-selected={selected === id || editing}
        >
          <IndentGuides depth={row.depth} />
          {row.hasChildren ? (
            <button
              type="button"
              className="wt-goal-disclosure"
              aria-label={`${expanded ? "Collapse" : "Expand"} ${row.goal.title}`}
              aria-expanded={expanded}
              disabled={searching}
              onMouseDown={keepEditor}
              onClick={() => {
                editor.finish();
                props.onToggleCollapsed(id);
              }}
            >
              <Icon name="chevron" sizePx={10} />
            </button>
          ) : (
            <span className="wt-goal-disclosure" aria-hidden="true" />
          )}
          {editing && active !== null ? (
            <div className="wt-goal-body">
              {glyph}
              <input
                ref={inputRef}
                className="wt-goal-input"
                aria-label="Goal title"
                placeholder="Goal title"
                value={active.title}
                autoComplete="off"
                enterKeyHint="next"
                onChange={(event) => {
                  editor.setTitle(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    returnFocusRef.current = active;
                    editor.finish();
                    return;
                  }
                  const action = outlineActionFor(event);
                  if (action !== null) {
                    event.preventDefault();
                    perform(action);
                  }
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              className="wt-goal-body"
              aria-current={selected === id ? "true" : undefined}
              onMouseDown={keepEditor}
              onClick={() => {
                props.onSelect(id);
                editor.begin(row);
              }}
            >
              {glyph}
              <span className="wt-goal-title">
                {row.goal.title.length === 0
                  ? "Untitled"
                  : highlightTitle(row.goal.title, query).map((part) =>
                      part.highlighted ? (
                        <mark key={part.start}>{part.text}</mark>
                      ) : (
                        <span key={part.start}>{part.text}</span>
                      ),
                    )}
              </span>
            </button>
          )}
        </div>
        {editing ? (
          <div className="wt-goal-bar-row">
            <IndentGuides depth={row.depth} />
            <GoalMiniBar editor={editor} onAction={perform} />
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="wt-goal-list" ref={listRef}>
      {sections.map((section, index) => {
        const plan = section.plan.plan;
        const accent =
          planAccentSelectors.selectById(accents, plan)?.accent ?? "slate";
        const headingId = `${listId}-${String(index)}`;
        return (
          <section
            key={plan}
            className="wt-plan-section"
            data-plan-section={plan}
            aria-labelledby={headingId}
          >
            <h3
              id={headingId}
              className="wt-plan-section-header"
              data-visibility={section.visibility}
            >
              <span className="wt-plan-section-mark">
                <span
                  className="wt-plan-dot"
                  style={{ background: planAccentSolidVar(accent) }}
                />
              </span>
              <span className="wt-plan-section-name">{section.plan.name}</span>
            </h3>
            <ul className="wt-goal-rows">{section.rows.map(renderRow)}</ul>
            <button
              type="button"
              className={
                props.beacon && index === 0
                  ? "wt-new-goal wt-beacon"
                  : "wt-new-goal"
              }
              data-visibility={section.visibility}
              aria-label={`New goal in ${section.plan.name}`}
              onMouseDown={keepEditor}
              onClick={() => {
                props.onCreate(plan);
              }}
            >
              <span className="wt-goal-disclosure" aria-hidden="true" />
              <span className="wt-goal-state">
                <Icon name="plus" sizePx={12} />
              </span>
              New goal
            </button>
          </section>
        );
      })}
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
