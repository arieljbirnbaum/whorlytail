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
import { buildGoalTree, normalizeSearch } from "../domain/goalTree.ts";
import { Icon } from "../Icon.tsx";
import {
  useBeaconPreferences,
  usePlanPreferences,
  useTrayPreferences,
} from "../preferences/ViewPreferences.tsx";
import { dependencySelectors } from "../store/dependenciesSlice.ts";
import { goalPlanSelectors } from "../store/goalPlansSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { parentSelectors } from "../store/parentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import type { WorkspaceRepository } from "../sync/workspaceRepository.ts";
import { AddGoalMenu } from "./AddGoalMenu.tsx";
import { GoalList } from "./GoalList.tsx";
import { TrayResizeHandle } from "./TrayResizeHandle.tsx";
import "./backlog.css";

const DESKTOP = window.matchMedia("(min-width: 1200px)");

function subscribeToDesktop(onChange: () => void): () => void {
  DESKTOP.addEventListener("change", onChange);
  return () => {
    DESKTOP.removeEventListener("change", onChange);
  };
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
  const { visibilityOf, allPlansHidden } = usePlanPreferences();
  const { tray, setTray } = useTrayPreferences();
  const { beacon, dismissBeacon } = useBeaconPreferences();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDialogElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const collapseRef = useRef<HTMLButtonElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const restoreFocusRef = useRef(false);
  const collapseFocusRef = useRef(false);

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const goalPlans = useAppSelector((state) =>
    goalPlanSelectors.selectAll(state.goalPlans),
  );
  const dependencies = useAppSelector((state) =>
    dependencySelectors.selectAll(state.dependencies),
  );
  const parents = useAppSelector((state) =>
    parentSelectors.selectAll(state.parents),
  );
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);

  const graph = useMemo(
    () => ({
      plans,
      goals,
      goalPlans,
      blocks: dependencies.map((entry) => entry.edge),
      parents,
    }),
    [plans, goals, goalPlans, dependencies, parents],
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
      goalPlans.filter((entry) => visibilityOf(entry.plan) !== "hide").length,
    [goalPlans, visibilityOf],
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

  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    if (modal && drawer !== null) {
      if (!drawer.open) {
        drawer.showModal();
      }
      drawer.focus({ preventScroll: true });
      drawer.addEventListener("click", (event) => {
        const box = drawer.getBoundingClientRect();
        const outside =
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom;
        if (event.target === drawer && outside) {
          closeDrawer();
        }
      });
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      if (!desktop) {
        handleRef.current?.focus({ preventScroll: true });
      }
    }
    return () => {
      if (drawer?.open) {
        drawer.close();
      }
    };
  }, [modal, desktop, closeDrawer]);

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

  const selectedRow =
    tree.rows.find((row) => row.goal.goal === selected) ?? null;

  const toggleCollapsed = (collapsed: boolean) => {
    collapseFocusRef.current = true;
    setTray((current) => ({ ...current, collapsed }));
  };

  const searching = normalizeSearch(query).length > 0;

  const contents = (
    <>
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
        <GoalList
          tree={tree}
          plans={plans}
          query={query}
          selected={selected}
          focused={focused}
          isOpen={isOpen}
          onFocus={setFocused}
          onSelect={setSelected}
        />
      </div>
    </>
  );

  return (
    <div
      className="wt-workspace"
      ref={workspaceRef}
      data-desktop={desktop}
      data-resizing={resizing}
    >
      <div className="wt-workspace-calendar">{props.children}</div>

      {!desktop && !drawerOpen ? (
        <button
          ref={handleRef}
          type="button"
          className={
            beacon === "addGoal" ? "wt-tray-handle wt-beacon" : "wt-tray-handle"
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
      ) : null}

      {desktop && !tray.collapsed ? (
        <TrayResizeHandle
          trayId={trayId}
          workspaceRef={workspaceRef}
          trayRef={trayRef}
          resizing={resizing}
          onResizing={setResizing}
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

      {desktop ? (
        <aside
          ref={(node) => {
            trayRef.current = node;
          }}
          id={trayId}
          className="wt-tray"
          data-open={isOpen}
          aria-label="Backlog"
          inert={!isOpen}
          style={{ width: tray.width }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") {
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
          {contents}
        </aside>
      ) : drawerOpen ? (
        <dialog
          ref={drawerRef}
          id={trayId}
          className="wt-tray wt-tray-drawer"
          data-open="true"
          aria-label="Backlog"
          tabIndex={-1}
          onCancel={(event) => {
            event.preventDefault();
            closeDrawer();
          }}
          onClose={() => {
            if (drawerRef.current !== null && !drawerRef.current.open) {
              closeDrawer();
            }
          }}
        >
          {contents}
        </dialog>
      ) : null}
    </div>
  );
}
