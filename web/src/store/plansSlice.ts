import { createEntityAdapter } from "@reduxjs/toolkit";
import type { PlanListing } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const plansAdapter = createEntityAdapter<PlanListing, string>({
  selectId: (plan) => plan.plan,
});

export const plansReducer = hydratedReducer(
  plansAdapter,
  (workspace) => workspace.plans,
);

export const planSelectors = plansAdapter.getSelectors();
