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
  connectedPeers,
  type GoalRow,
  type GoalTree,
  highlightTitle,
  neighbourRow,
  type PlanSection,
  visibleRows,
} from "../domain/goalTree.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { dependencyId } from "../domain/planTables.ts";
import type { DependencyEdge } from "../domain/types.ts";
import { stateIcon } from "../goalState.ts";
import { Icon } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import { OutlineConnectors } from "./OutlineConnectors.tsx";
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

const ARC_GAP_PX = 10;
const ARC_BEND_PX = 28;

function inputTextEnd(input: HTMLInputElement, value: string): number {
  const box = input.getBoundingClientRect();
  const style = getComputedStyle(input);
  const context = document.createElement("canvas").getContext("2d");
  if (context === null) {
    return box.right;
  }
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const text = value.length > 0 ? value : input.placeholder;
  const start = box.left + Number.parseFloat(style.paddingLeft);
  return Math.min(box.right, start + context.measureText(text).width);
}

function textEnd(row: HTMLElement, editedTitle: string): number {
  const disclosure = row.querySelector<HTMLElement>(".wt-goal-disclosure");
  if (disclosure !== null) {
    return disclosure.getBoundingClientRect().right;
  }
  const input = row.querySelector<HTMLInputElement>(".wt-goal-input");
  if (input !== null) {
    return inputTextEnd(input, editedTitle);
  }
  const title = row.querySelector<HTMLElement>(".wt-goal-title");
  return (title ?? row).getBoundingClientRect().right;
}

function useDependencyArcs(
  listRef: RefObject<HTMLDivElement | null>,
  edges: readonly DependencyEdge[],
  activeGoal: string | null,
  isOpen: boolean,
  sections: readonly PlanSection[],
  editedTitle: string,
): readonly Arc[] {
  const [arcs, setArcs] = useState<readonly Arc[]>([]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null || activeGoal === null || !isOpen) {
      setArcs([]);
      return;
    }
    const visible = new Set(visibleRows(sections).map((row) => row.goal.goal));
    const measure = () => {
      const origin = list.getBoundingClientRect();
      const nodes = new Map<string, HTMLElement>();
      for (const node of list.querySelectorAll<HTMLElement>("[data-goal]")) {
        const id = node.dataset.goal;
        if (id !== undefined && visible.has(id)) {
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
        const startX = textEnd(from, editedTitle) - origin.left + ARC_GAP_PX;
        const startY = a.top + a.height / 2 - origin.top;
        const endX = textEnd(to, editedTitle) - origin.left + ARC_GAP_PX;
        const endY = b.top + b.height / 2 - origin.top;
        const top = Math.min(a.top, b.top);
        const bottom = Math.max(a.bottom, b.bottom);
        let reach = Math.max(startX, endX);
        for (const node of nodes.values()) {
          const box = node.getBoundingClientRect();
          if (box.top > top && box.bottom < bottom) {
            reach = Math.max(reach, textEnd(node, editedTitle) - origin.left);
          }
        }
        const bend = reach + ARC_BEND_PX;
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
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [listRef, activeGoal, edges, isOpen, sections, editedTitle]);

  return arcs;
}

function isPlainKey(event: KeyboardEvent): boolean {
  return (
    !event.nativeEvent.isComposing &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey
  );
}

function arrowStep(event: KeyboardEvent): -1 | 1 | null {
  if (!isPlainKey(event) || event.shiftKey) {
    return null;
  }
  return match(event.key)
    .returnType<-1 | 1 | null>()
    .with("ArrowUp", () => -1)
    .with("ArrowDown", () => 1)
    .otherwise(() => null);
}

function outlineActionFor(event: KeyboardEvent): OutlineAction | null {
  if (!isPlainKey(event)) {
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
  readonly onDetails: () => void;
}) {
  const { available, active } = props.editor;
  const actions: readonly {
    readonly action: OutlineAction;
    readonly label: string;
    readonly icon: IconName;
    readonly enabled: boolean;
  }[] = [
    {
      action: "outdent",
      label: "Outdent",
      icon: "arrow-left",
      enabled: available.outdent,
    },
    {
      action: "indent",
      label: "Indent",
      icon: "arrow-right",
      enabled: available.indent,
    },
    {
      action: "next",
      label: "Next goal",
      icon: "plus",
      enabled: (active?.title.trim().length ?? 0) > 0,
    },
  ];
  return (
    <div className="wt-goal-bar" role="toolbar" aria-label="Goal outline">
      {actions.map(({ action, label, icon, enabled }) => (
        <button
          key={action}
          type="button"
          tabIndex={-1}
          aria-label={label}
          title={label}
          disabled={!enabled}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            props.onAction(action);
          }}
        >
          <Icon name={icon} sizePx={12} />
        </button>
      ))}
      <button
        type="button"
        tabIndex={-1}
        aria-label="Goal details"
        title="Goal details"
        disabled={(active?.title.trim().length ?? 0) === 0}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={props.onDetails}
      >
        <Icon name="edit" sizePx={12} />
      </button>
    </div>
  );
}

function Disclosure(props: {
  readonly name: string;
  readonly expanded: boolean;
  readonly disabled: boolean;
  readonly controls: string | null;
  readonly onMouseDown: (event: MouseEvent) => void;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="wt-goal-disclosure"
      aria-label={`${props.expanded ? "Collapse" : "Expand"} ${props.name}`}
      aria-expanded={props.expanded}
      aria-controls={props.controls ?? undefined}
      disabled={props.disabled}
      onMouseDown={props.onMouseDown}
      onClick={props.onToggle}
    >
      <Icon name="chevron" sizePx={10} />
    </button>
  );
}

function indentOf(depth: number) {
  return { paddingLeft: `calc(${String(depth)} * var(--wt-grid-step))` };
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
    sections,
    active?.title ?? "",
  );
  const rows = visibleRows(sections);
  const peers = connectedPeers(tree.arcs, active?.goal ?? selected);
  const accents = useAppSelector((state) => state.planAccents);
  const workspace = useWorkspaceEditor();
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

  const editRow = (row: GoalRow) => {
    props.onSelect(row.goal.goal);
    editor.begin(row);
  };

  const focusRow = (row: GoalRow) => {
    props.onSelect(row.goal.goal);
    const node = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-goal]") ?? []),
    ].find((candidate) => candidate.dataset.goal === row.goal.goal);
    node?.querySelector<HTMLButtonElement>(".wt-goal-body")?.focus();
  };

  const toggle = (id: string) => {
    editor.finish();
    props.onToggleCollapsed(id);
  };

  const openDetails = (editing: ActiveEdit) => {
    if (editing.title.trim().length === 0) {
      return;
    }
    editor.finish();
    workspace.open({ kind: "goal", plan: editing.plan, goal: editing.goal });
  };

  const onEditorKey = (event: KeyboardEvent, editing: ActiveEdit) => {
    if (event.key === "Enter" && event.altKey) {
      event.preventDefault();
      openDetails(editing);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      returnFocusRef.current = editing;
      editor.finish();
      return;
    }
    if (
      event.key === "Backspace" &&
      isPlainKey(event) &&
      editing.title.length === 0
    ) {
      event.preventDefault();
      if (event.repeat) {
        return;
      }
      const previous = neighbourRow(rows, editing.goal, -1);
      if (!editor.removeActive()) {
        return;
      }
      if (previous === null) {
        returnFocusRef.current = editing;
        props.onSelect(null);
      } else {
        editRow(previous);
      }
      return;
    }
    const step = arrowStep(event);
    if (step !== null) {
      event.preventDefault();
      const neighbour = neighbourRow(rows, editing.goal, step);
      if (neighbour !== null) {
        editRow(neighbour);
      }
      return;
    }
    const action = outlineActionFor(event);
    if (action !== null) {
      event.preventDefault();
      perform(action);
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
          data-peer={peers.has(id)}
          data-parent={row.hasChildren}
          style={indentOf(row.depth)}
        >
          {editing && active !== null ? (
            <div className="wt-goal-body">
              {glyph}
              <span
                className="wt-goal-field"
                data-value={
                  active.title.length > 0 ? active.title : "Goal title"
                }
              >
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
                    onEditorKey(event, active);
                  }}
                />
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="wt-goal-body"
              aria-current={selected === id ? "true" : undefined}
              onMouseDown={keepEditor}
              onClick={() => {
                editRow(row);
              }}
              onKeyDown={(event) => {
                const step = arrowStep(event);
                if (step === null) {
                  return;
                }
                event.preventDefault();
                const neighbour = neighbourRow(rows, id, step);
                if (neighbour !== null) {
                  focusRow(neighbour);
                }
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
          {row.hasChildren ? (
            <>
              <Disclosure
                name={row.goal.title}
                expanded={expanded}
                disabled={searching}
                controls={null}
                onMouseDown={keepEditor}
                onToggle={() => {
                  toggle(id);
                }}
              />
              <span
                className="wt-goal-rest"
                aria-hidden="true"
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  if (editing) {
                    inputRef.current?.focus();
                  } else {
                    editRow(row);
                  }
                }}
              />
            </>
          ) : null}
        </div>
        {editing ? (
          <div className="wt-goal-bar-row" style={indentOf(row.depth)}>
            <GoalMiniBar
              editor={editor}
              onAction={perform}
              onDetails={() => {
                if (active !== null) {
                  openDetails(active);
                }
              }}
            />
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
        const bodyId = `${headingId}-goals`;
        return (
          <section
            key={plan}
            className="wt-plan-section"
            data-plan-section={plan}
            aria-labelledby={headingId}
          >
            <h3
              className="wt-plan-section-header"
              data-visibility={section.visibility}
            >
              <span className="wt-plan-section-mark">
                <span
                  className="wt-plan-dot"
                  style={{ background: planAccentSolidVar(accent) }}
                />
              </span>
              <span id={headingId} className="wt-plan-section-name">
                {section.plan.name}
              </span>
              <Disclosure
                name={section.plan.name}
                expanded={section.expanded}
                disabled={searching}
                controls={section.expanded ? bodyId : null}
                onMouseDown={keepEditor}
                onToggle={() => {
                  toggle(plan);
                }}
              />
            </h3>
            {section.expanded ? (
              <div id={bodyId}>
                <div className="wt-goal-outline">
                  <ul className="wt-goal-rows">
                    {section.rows.map(renderRow)}
                  </ul>
                  <OutlineConnectors
                    rows={section.rows}
                    edited={activeGoal}
                    visibility={section.visibility}
                  />
                </div>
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
                  <span className="wt-goal-state">
                    <Icon name="plus" sizePx={12} />
                  </span>
                  New goal
                </button>
              </div>
            ) : null}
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
