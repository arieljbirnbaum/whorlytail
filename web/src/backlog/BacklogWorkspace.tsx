import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { match } from "ts-pattern";
import type { IconName } from "../../../design/src/icons.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { dependencyId } from "../domain/planTables.ts";
import { Icon } from "../Icon.tsx";
import {
  clampTrayWidth,
  TRAY_MAX_WIDTH,
  TRAY_MIN_WIDTH,
  useViewPreferences,
} from "../preferences/ViewPreferences.tsx";
import { dependencySelectors } from "../store/dependenciesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { parentSelectors } from "../store/parentsSlice.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";
import { AddGoalMenu } from "./AddGoalMenu.tsx";
import {
  buildGoalTree,
  highlightTitle,
  normalizeSearch,
  planOfGoal,
} from "./goalTree.ts";
import "./backlog.css";

const DESKTOP = window.matchMedia("(min-width: 1200px)");

function subscribeToDesktop(onChange: () => void): () => void {
  DESKTOP.addEventListener("change", onChange);
  return () => {
    DESKTOP.removeEventListener("change", onChange);
  };
}

type Arc = {
  readonly id: string;
  readonly path: string;
  readonly endX: number;
  readonly endY: number;
};

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

function stateIcon(
  state: "needsAction" | "inProgress" | "completed" | "cancelled",
): IconName {
  return match(state)
    .returnType<IconName>()
    .with("needsAction", () => "state-todo")
    .with("inProgress", () => "state-active")
    .with("completed", () => "state-done")
    .with("cancelled", () => "state-dropped")
    .exhaustive();
}

export function BacklogWorkspace(props: {
  readonly repository: WorkspaceRepository;
  readonly children: ReactNode;
}) {
  const trayId = useId();
  const desktop = useSyncExternalStore(
    subscribeToDesktop,
    () => DESKTOP.matches,
  );
  const {
    visibilityOf,
    allPlansHidden,
    tray,
    setTray,
    previewTray,
    beacon,
    dismissBeacon,
  } = useViewPreferences();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [arcs, setArcs] = useState<readonly Arc[]>([]);
  const [resizing, setResizing] = useState(false);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDialogElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const collapseRef = useRef<HTMLButtonElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    readonly pointer: number;
    readonly startX: number;
    readonly startWidth: number;
    width: number;
  } | null>(null);
  const restoreFocusRef = useRef(false);
  const collapseFocusRef = useRef(false);

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const dependencies = useAppSelector((state) =>
    dependencySelectors.selectAll(state.dependencies),
  );
  const parents = useAppSelector((state) =>
    parentSelectors.selectAll(state.parents),
  );
  const accents = useAppSelector((state) => state.planAccents);
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);

  const graph = useMemo(
    () => ({
      plans,
      goals,
      blocks: dependencies.map((entry) => entry.edge),
      parents,
    }),
    [plans, goals, dependencies, parents],
  );
  const tree = useMemo(
    () => buildGoalTree(graph, visibilityOf, query),
    [graph, visibilityOf, query],
  );
  const visiblePlans = useMemo(
    () => plans.filter((plan) => visibilityOf(plan.plan) !== "hide"),
    [plans, visibilityOf],
  );
  const visibleGoalCount = useMemo(
    () =>
      goals.filter((goal) => visibilityOf(planOfGoal(goal.goal)) !== "hide")
        .length,
    [goals, visibilityOf],
  );

  const isOpen = desktop ? !tray.collapsed : drawerOpen;
  const modal = !desktop && drawerOpen;

  if (desktop && drawerOpen) {
    setDrawerOpen(false);
  }

  const closeDrawer = useCallback(() => {
    restoreFocusRef.current = true;
    setDrawerOpen(false);
  }, []);

  useEffect(() => {
    if (modal) {
      trayRef.current?.focus({ preventScroll: true });
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      if (!desktop) {
        handleRef.current?.focus({ preventScroll: true });
      }
    }
  }, [modal, desktop]);

  useEffect(() => {
    if (collapseFocusRef.current) {
      collapseFocusRef.current = false;
      if (tray.collapsed) {
        expandRef.current?.focus();
      } else {
        collapseRef.current?.focus();
      }
    }
  }, [tray.collapsed]);

  useEffect(() => {
    if (!modal) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const panel = trayRef.current;
      if (panel === null) {
        return;
      }
      const openPopover = document.querySelector(":popover-open");
      if (event.key === "Escape") {
        if (openPopover !== null) {
          return;
        }
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (event.key === "Tab") {
        const scope =
          openPopover instanceof HTMLElement && panel.contains(openPopover)
            ? openPopover
            : panel;
        const focusable = [
          ...scope.querySelectorAll<HTMLElement>(FOCUSABLE),
        ].filter(
          (element) =>
            element.checkVisibility() &&
            (scope !== panel || element.closest("[popover]") === null),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (first === undefined || last === undefined) {
          event.preventDefault();
          panel.focus();
          return;
        }
        const active = document.activeElement;
        if (
          event.shiftKey &&
          (active === first || active === panel || !scope.contains(active))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (active === last || !scope.contains(active))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modal, closeDrawer]);

  const activeGoal = focused ?? selected;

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
      for (const edge of tree.arcs) {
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
  }, [activeGoal, tree, isOpen]);

  const selectedRow =
    tree.rows.find((row) => row.goal.goal === selected) ?? null;

  const finishResize = (pointer: number) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointer !== pointer) {
      return;
    }
    dragRef.current = null;
    setResizing(false);
    setTray((current) => ({ ...current, width: drag.width }));
  };

  const toggleCollapsed = (collapsed: boolean) => {
    collapseFocusRef.current = true;
    setTray((current) => ({ ...current, collapsed }));
  };

  const searching = normalizeSearch(query).length > 0;
  const planNames = new Map(plans.map((plan) => [plan.plan, plan.name]));

  return (
    <div
      className="wt-workspace"
      ref={workspaceRef}
      data-desktop={desktop}
      data-resizing={resizing}
    >
      <div className="wt-workspace-calendar" inert={modal}>
        {props.children}
      </div>

      {!desktop ? (
        drawerOpen ? (
          <div
            className="wt-tray-backdrop"
            aria-hidden="true"
            onClick={closeDrawer}
          />
        ) : (
          <button
            ref={handleRef}
            type="button"
            className={
              beacon === "addGoal"
                ? "wt-tray-handle wt-beacon"
                : "wt-tray-handle"
            }
            aria-label="Open Backlog"
            aria-expanded={false}
            aria-controls={trayId}
            onClick={() => {
              setDrawerOpen(true);
            }}
          >
            <span className="wt-tray-handle-pill">
              <span className="wt-turn-left">
                <Icon name="chevron" sizePx={12} />
              </span>
              <span className="wt-tray-count">{visibleGoalCount}</span>
            </span>
          </button>
        )
      ) : null}

      {desktop && !tray.collapsed ? (
        // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the accessible pattern for a resizable divider.
        <div
          className="wt-tray-divider"
          data-resizing={resizing}
          role="separator"
          aria-label="Resize Backlog"
          aria-orientation="vertical"
          aria-controls={trayId}
          aria-valuemin={TRAY_MIN_WIDTH}
          aria-valuemax={TRAY_MAX_WIDTH}
          aria-valuenow={tray.width}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return;
            }
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            const width =
              trayRef.current?.getBoundingClientRect().width ?? tray.width;
            dragRef.current = {
              pointer: event.pointerId,
              startX: event.clientX,
              startWidth: width,
              width: tray.width,
            };
            setResizing(true);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (drag === null || drag.pointer !== event.pointerId) {
              return;
            }
            const available =
              (workspaceRef.current?.clientWidth ?? window.innerWidth) - 320;
            const width = clampTrayWidth(
              Math.min(
                available,
                drag.startWidth + drag.startX - event.clientX,
              ),
            );
            drag.width = width;
            previewTray((current) => ({ ...current, width }));
          }}
          onPointerUp={(event) => {
            finishResize(event.pointerId);
          }}
          onPointerCancel={(event) => {
            finishResize(event.pointerId);
          }}
          onLostPointerCapture={(event) => {
            finishResize(event.pointerId);
          }}
          onKeyDown={(event) => {
            const available =
              (workspaceRef.current?.clientWidth ?? window.innerWidth) - 320;
            let width: number | null = null;
            if (event.key === "ArrowLeft") {
              width = tray.width + 16;
            } else if (event.key === "ArrowRight") {
              width = tray.width - 16;
            } else if (event.key === "Home") {
              width = TRAY_MIN_WIDTH;
            } else if (event.key === "End") {
              width = TRAY_MAX_WIDTH;
            }
            if (width !== null) {
              event.preventDefault();
              const next = clampTrayWidth(Math.min(available, width));
              setTray((current) => ({ ...current, width: next }));
            }
          }}
        />
      ) : null}

      {desktop && tray.collapsed ? (
        <div className="wt-tray-collapsed">
          <button
            ref={expandRef}
            type="button"
            className={
              beacon === "addGoal" ? "wt-tray-icon wt-beacon" : "wt-tray-icon"
            }
            aria-label="Expand Backlog"
            title="Expand Backlog"
            aria-expanded={false}
            aria-controls={trayId}
            onClick={() => {
              toggleCollapsed(false);
            }}
          >
            <span className="wt-turn-left">
              <Icon name="chevron" sizePx={12} />
            </span>
          </button>
        </div>
      ) : null}

      <dialog
        open
        ref={trayRef}
        id={trayId}
        className="wt-tray"
        data-open={isOpen}
        aria-label="Backlog"
        role={desktop ? "complementary" : "dialog"}
        aria-modal={modal ? true : undefined}
        tabIndex={-1}
        inert={!isOpen}
        style={desktop ? { width: tray.width } : undefined}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !desktop) {
            return;
          }
          if (event.target === searchRef.current && query.length > 0) {
            event.stopPropagation();
            setQuery("");
          } else {
            setSelected(null);
            setFocused(null);
          }
        }}
      >
        <header className="wt-tray-header">
          <h2>Backlog</h2>
          <div className="wt-tray-search">
            <button
              type="button"
              className="wt-search-icon"
              aria-label="Search goals"
              onClick={() => {
                searchRef.current?.focus();
              }}
            >
              <Icon name="search" sizePx={15} />
            </button>
            <input
              ref={searchRef}
              type="search"
              aria-label="Search Backlog"
              placeholder="Search"
              value={query}
              autoComplete="off"
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
            {searching ? (
              <>
                <span
                  className="wt-search-count"
                  role="status"
                  aria-label={`${String(tree.matchCount)} ${tree.matchCount === 1 ? "match" : "matches"}`}
                >
                  {tree.matchCount}
                </span>
                <button
                  type="button"
                  className="wt-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                >
                  <Icon name="close" sizePx={12} />
                </button>
              </>
            ) : null}
          </div>
          <AddGoalMenu
            repository={props.repository}
            graph={graph}
            plans={visiblePlans}
            anchor={selectedRow}
            beacon={beacon === "addGoal" && isOpen}
            onActivate={() => {
              dismissBeacon("addGoal");
            }}
            onCreated={(goal) => {
              setQuery("");
              setSelected(goal);
            }}
          />
          <button
            ref={collapseRef}
            type="button"
            className="wt-tray-icon"
            aria-label={desktop ? "Collapse Backlog" : "Close Backlog"}
            title={desktop ? "Collapse Backlog" : "Close Backlog"}
            aria-expanded={isOpen}
            aria-controls={trayId}
            onClick={() => {
              if (desktop) {
                toggleCollapsed(true);
              } else {
                closeDrawer();
              }
            }}
          >
            <span className="wt-turn-right">
              <Icon name="chevron" sizePx={12} />
            </span>
          </button>
        </header>

        <div className="wt-tray-scroll">
          {allPlansHidden ? (
            <p className="wt-tray-empty">All plans hidden</p>
          ) : visibleGoalCount === 0 && isKnown ? (
            <p className="wt-tray-empty">No goals yet</p>
          ) : searching && tree.matchCount === 0 ? (
            <p className="wt-tray-empty">No matching goals</p>
          ) : null}
          <div className="wt-goal-list" ref={listRef}>
            <ul>
              {tree.rows.map((row, index) => {
                const id = row.goal.goal;
                const accent =
                  planAccentSelectors.selectById(accents, row.plan)?.accent ??
                  "slate";
                const previous = tree.rows[index - 1];
                const startsPlan =
                  plans.length > 1 && previous?.plan !== row.plan;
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
                      <span
                        className="wt-goal-state"
                        data-state={row.goal.state}
                      >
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
        </div>
      </dialog>
    </div>
  );
}
