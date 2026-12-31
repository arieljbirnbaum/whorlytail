import { createContext, type ReactNode, useContext, useMemo } from "react";
import type { TrackLayout } from "../domain/types.ts";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { usePlanPreferences } from "../preferences/ViewPreferences.tsx";
import { useSurface } from "../shell/surface.tsx";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";
import {
  assembleFocusInputs,
  buildFocusBoard,
  type FocusBoard,
  type FocusCycleInput,
  unfinishedCycleIds,
} from "./focusLanes.ts";

export function useVisibleTracks(): readonly TrackLayout[] {
  const allTracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const { visibilityOf } = usePlanPreferences();
  return useMemo(
    () => allTracks.filter((track) => visibilityOf(track.plan) !== "hide"),
    [allTracks, visibilityOf],
  );
}

export type FocusModel = {
  readonly inputs: readonly FocusCycleInput[];
  readonly board: FocusBoard;
  readonly unfinished: ReadonlySet<string>;
  readonly tracks: readonly TrackLayout[];
};

export function useFocusModel(nowMs: number): FocusModel {
  const editor = useWorkspaceEditor();
  const tracks = useVisibleTracks();
  const cycles = useAppSelector((state) =>
    cycleSelectors.selectAll(state.cycles),
  );
  const memberships = useAppSelector((state) =>
    cycleMembershipSelectors.selectAll(state.cycleMemberships),
  );
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const schedule = useAppSelector((state) =>
    scheduleSelectors.selectAll(state.schedule),
  );
  return useMemo(() => {
    const inputs = assembleFocusInputs(
      cycles,
      memberships,
      tracks,
      editor.contents,
    );
    const goalsById = new Map(goals.map((goal) => [goal.goal, goal]));
    return {
      inputs,
      board: buildFocusBoard(inputs, goalsById, schedule, nowMs),
      unfinished: unfinishedCycleIds(inputs, goalsById, schedule, nowMs),
      tracks,
    };
  }, [cycles, memberships, tracks, goals, schedule, editor.contents, nowMs]);
}

const FocusModelContext = createContext<FocusModel | null>(null);

export function FocusModelProvider(props: { readonly children: ReactNode }) {
  const { nowMs } = useSurface();
  const model = useFocusModel(nowMs);
  return (
    <FocusModelContext.Provider value={model}>
      {props.children}
    </FocusModelContext.Provider>
  );
}

export function useSharedFocusModel(): FocusModel {
  const value = useContext(FocusModelContext);
  if (value === null) {
    throw new Error("useSharedFocusModel needs a FocusModelProvider");
  }
  return value;
}
