import { configureStore } from "@reduxjs/toolkit";
import { cyclesHydrated, cyclesSlice } from "./cyclesSlice.ts";
import {
  dependenciesHydrated,
  dependenciesSlice,
} from "./dependenciesSlice.ts";
import { itemsHydrated, itemsSlice } from "./itemsSlice.ts";
import { plansHydrated, plansSlice } from "./plansSlice.ts";
import { tracksHydrated, tracksSlice } from "./tracksSlice.ts";
import type { WorkspaceRepository } from "./workspaceRepository.ts";

export function createWorkspaceStore(repository: WorkspaceRepository) {
  const store = configureStore({
    reducer: {
      plans: plansSlice.reducer,
      tracks: tracksSlice.reducer,
      cycles: cyclesSlice.reducer,
      items: itemsSlice.reducer,
      dependencies: dependenciesSlice.reducer,
    },
  });
  const snapshot = repository.read();
  store.dispatch(plansHydrated(snapshot.plans));
  store.dispatch(tracksHydrated(snapshot.tracks));
  store.dispatch(cyclesHydrated(snapshot.cycles));
  store.dispatch(itemsHydrated(snapshot.items));
  store.dispatch(dependenciesHydrated(snapshot.dependencies));
  return store;
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;
export type RootState = ReturnType<WorkspaceStore["getState"]>;
export type AppDispatch = WorkspaceStore["dispatch"];
