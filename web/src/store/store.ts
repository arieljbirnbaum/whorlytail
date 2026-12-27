import { configureStore } from "@reduxjs/toolkit";
import {
  cycleMembershipsHydrated,
  cycleMembershipsSlice,
} from "./cycleMembershipsSlice.ts";
import { cyclesHydrated, cyclesSlice } from "./cyclesSlice.ts";
import {
  dependenciesHydrated,
  dependenciesSlice,
  dependencyId,
} from "./dependenciesSlice.ts";
import { goalsHydrated, goalsSlice } from "./goalsSlice.ts";
import { planAccentsHydrated, planAccentsSlice } from "./planAccentsSlice.ts";
import { plansHydrated, plansSlice } from "./plansSlice.ts";
import { scheduleHydrated, scheduleSlice } from "./scheduleSlice.ts";
import { tracksHydrated, tracksSlice } from "./tracksSlice.ts";
import type { WorkspaceRepository } from "./workspaceRepository.ts";

export function createWorkspaceStore(repository: WorkspaceRepository) {
  const store = configureStore({
    reducer: {
      plans: plansSlice.reducer,
      planAccents: planAccentsSlice.reducer,
      tracks: tracksSlice.reducer,
      cycles: cyclesSlice.reducer,
      cycleMemberships: cycleMembershipsSlice.reducer,
      goals: goalsSlice.reducer,
      schedule: scheduleSlice.reducer,
      dependencies: dependenciesSlice.reducer,
    },
  });
  const snapshot = repository.read();
  store.dispatch(plansHydrated(snapshot.plans));
  store.dispatch(planAccentsHydrated(snapshot.planAccents));
  store.dispatch(tracksHydrated(snapshot.tracks));
  store.dispatch(cyclesHydrated(snapshot.cycles));
  store.dispatch(cycleMembershipsHydrated(snapshot.cycleMemberships));
  store.dispatch(goalsHydrated(snapshot.goals));
  store.dispatch(scheduleHydrated(snapshot.schedule));
  store.dispatch(
    dependenciesHydrated(
      snapshot.blocks.map((edge) => ({
        id: dependencyId(edge),
        edge,
      })),
    ),
  );
  return store;
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;
export type RootState = ReturnType<WorkspaceStore["getState"]>;
export type AppDispatch = WorkspaceStore["dispatch"];
