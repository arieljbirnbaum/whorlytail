import { createEntityAdapter } from "@reduxjs/toolkit";
import type { GoalPlan } from "../domain/ids.ts";
import { hydratedReducer } from "./hydration.ts";

const goalPlansAdapter = createEntityAdapter<GoalPlan, string>({
  selectId: (entry) => entry.goal,
});

export const goalPlansReducer = hydratedReducer(
  goalPlansAdapter,
  (workspace) => workspace.goalPlans,
);

export const goalPlanSelectors = goalPlansAdapter.getSelectors();
