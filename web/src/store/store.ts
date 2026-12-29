import { configureStore } from "@reduxjs/toolkit";
import { cycleMembershipsReducer } from "./cycleMembershipsSlice.ts";
import { cyclesReducer } from "./cyclesSlice.ts";
import { dependenciesReducer } from "./dependenciesSlice.ts";
import { goalPlansReducer } from "./goalPlansSlice.ts";
import { goalsReducer } from "./goalsSlice.ts";
import { parentsReducer } from "./parentsSlice.ts";
import { planAccentsReducer } from "./planAccentsSlice.ts";
import { plansReducer } from "./plansSlice.ts";
import { planTablesReducer } from "./planTablesSlice.ts";
import { scheduleReducer } from "./scheduleSlice.ts";
import { syncSlice } from "./syncSlice.ts";
import { tracksReducer } from "./tracksSlice.ts";

export function createWorkspaceStore() {
  return configureStore({
    reducer: {
      plans: plansReducer,
      planAccents: planAccentsReducer,
      tracks: tracksReducer,
      cycles: cyclesReducer,
      cycleMemberships: cycleMembershipsReducer,
      goals: goalsReducer,
      goalPlans: goalPlansReducer,
      schedule: scheduleReducer,
      dependencies: dependenciesReducer,
      parents: parentsReducer,
      planTables: planTablesReducer,
      sync: syncSlice.reducer,
    },
  });
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;
export type RootState = ReturnType<WorkspaceStore["getState"]>;
