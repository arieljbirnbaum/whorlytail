import {
  type KeyboardEvent,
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
import {
  buildGoalTree,
  normalizeSearch,
  planSections,
  withoutAncestors,
} from "../domain/goalTree.ts";
import { useSurface } from "../focus/surface.tsx";
import { Icon } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import {
  useBeaconPreferences,
  usePlanPreferences,
  useTrayPreferences,
} from "../preferences/ViewPreferences.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { GoalList } from "./GoalList.tsx";
import { TrayResizeHandle } from "./TrayResizeHandle.tsx";
import { TrayTab } from "./TrayTab.tsx";
import { useOutlineEditor } from "./useOutlineEditor.ts";
import "./backlog.css";

const DESKTOP = window.matchMedia("(min-width: 1200px)");

function subscribeToDesktop(onChange: () => void): () => void {
  DESKTOP.addEventListener("change", onChange);
  return () => {
    DESKTOP.removeEventListener("change", onChange);
  };
}

export function BacklogWorkspace(props: { readonly children: ReactNode }) {
  const trayId = useId();
  const desktop = useSyncExternalStore(
    subscribeToDesktop,
    () => DESKTOP.matches,
  );
  const { surface } = useSurface();
  const trayAllowed = surface === "calendar";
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
  const drawerRef = useRef<HTMLElement | null>(null);
  const tabRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const restoreFocusRef = useRef(false);

  const editor = useOutlineEditor(useWorkspaceEditor().record);
  const { graph, finish } = editor;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);

  const tree = useMemo(
    () => buildGoalTree(graph, visibilityOf, query),
    [graph, visibilityOf, query],
  );
  const activeGoal = editor.active?.goal ?? null;
  const activePlan = editor.active?.plan ?? null;
  const folded = useMemo(
    () =>
      withoutAncestors(
        collapsed,
        graph.parents,
        activeGoal === null || activePlan === null
          ? null
          : { goal: activeGoal, plan: activePlan },
      ),
    [collapsed, graph.parents, activeGoal, activePlan],
  );
  if (folded.size !== collapsed.size) {
    setCollapsed(folded);
  }
  const sections = useMemo(
    () => planSections(graph.plans, tree, visibilityOf, query, folded),
    [graph.plans, tree, visibilityOf, query, folded],
  );
  const visibleGoalCount = useMemo(
    () =>
      graph.goalPlans.filter((entry) => visibilityOf(entry.plan) !== "hide")
        .length,
    [graph.goalPlans, visibilityOf],
  );

  const isOpen = trayAllowed && (desktop ? !tray.collapsed : drawerOpen);

  if (desktop && drawerOpen) {
    setDrawerOpen(false);
  }

  const closeDrawer = useCallback(() => {
    restoreFocusRef.current = true;
    setDrawerOpen(false);
  }, []);

  useLayoutEffect(() => {
    if (drawerOpen) {
      drawerRef.current?.focus({ preventScroll: true });
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      if (!desktop) {
        tabRef.current?.focus({ preventScroll: true });
      }
    }
  }, [drawerOpen, desktop]);

  const activeShown = sections.some((section) =>
    section.rows.some((row) => row.goal.goal === activeGoal),
  );
  useEffect(() => {
    if (activeGoal !== null && (!isOpen || !activeShown)) {
      finish();
    }
  }, [activeGoal, activeShown, isOpen, finish]);

  const closeOnEscape = (event: KeyboardEvent) => {
    if (drawerOpen && event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
    }
  };

  const toggleTray = () => {
    if (desktop) {
      setTray((current) => ({ ...current, collapsed: !current.collapsed }));
    } else if (drawerOpen) {
      closeDrawer();
    } else {
      setDrawerOpen(true);
    }
  };
  const tabLabel = desktop
    ? `${isOpen ? "Collapse" : "Expand"} Backlog`
    : `${isOpen ? "Close" : "Open"} Backlog`;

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
          sections={sections}
          editor={editor}
          query={query}
          collapsed={folded}
          selected={selected}
          focused={focused}
          isOpen={isOpen}
          beacon={beacon === "addGoal" && isOpen}
          onFocus={setFocused}
          onSelect={setSelected}
          onToggleCollapsed={(goal) => {
            setCollapsed((current) => {
              const next = new Set(current);
              if (!next.delete(goal)) {
                next.add(goal);
              }
              return next;
            });
          }}
          onRestructure={() => {
            setQuery("");
          }}
          onCreate={(plan) => {
            dismissBeacon("addGoal");
            setQuery("");
            setSelected(editor.createIn(plan));
          }}
        />
      </div>
    </>
  );

  if (!trayAllowed) {
    return (
      <div
        className="wt-workspace"
        data-desktop={desktop}
        data-resizing={false}
      >
        <div className="wt-workspace-calendar">{props.children}</div>
      </div>
    );
  }

  return (
    <div
      className="wt-workspace"
      ref={workspaceRef}
      data-desktop={desktop}
      data-resizing={resizing}
    >
      <div className="wt-workspace-calendar" inert={drawerOpen}>
        {props.children}
      </div>

      {drawerOpen ? (
        <div
          className="wt-tray-scrim"
          aria-hidden="true"
          onClick={closeDrawer}
        />
      ) : null}

      <div
        key={desktop ? "desktop" : "drawer"}
        className="wt-tray-dock"
        data-open={isOpen}
        style={desktop ? { width: isOpen ? tray.width : 0 } : undefined}
      >
        <TrayTab
          ref={tabRef}
          trayId={trayId}
          label={tabLabel}
          isOpen={isOpen}
          beacon={beacon === "addGoal" && !isOpen}
          onToggle={toggleTray}
          onKeyDown={closeOnEscape}
        />

        {desktop && isOpen ? (
          <TrayResizeHandle
            trayId={trayId}
            workspaceRef={workspaceRef}
            trayRef={trayRef}
            resizing={resizing}
            onResizing={setResizing}
          />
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
        ) : (
          <aside
            ref={drawerRef}
            id={trayId}
            className="wt-tray wt-tray-drawer"
            data-open={isOpen}
            inert={!isOpen}
            aria-label="Backlog"
            tabIndex={-1}
            onKeyDown={closeOnEscape}
          >
            {contents}
          </aside>
        )}
      </div>
    </div>
  );
}
