import { createEntityAdapter } from "@reduxjs/toolkit";
import type { Goal } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const goalsAdapter = createEntityAdapter<Goal, string>({
  selectId: (goal) => goal.goal,
});

export const goalsReducer = hydratedReducer(
  goalsAdapter,
  (workspace) => workspace.goals,
);

export const goalSelectors = goalsAdapter.getSelectors();
