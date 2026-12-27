import { createEntityAdapter } from "@reduxjs/toolkit";
import type { PlanAccentAssignment } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const planAccentsAdapter = createEntityAdapter<PlanAccentAssignment, string>({
  selectId: (entry) => entry.plan,
});

export const planAccentsReducer = hydratedReducer(
  planAccentsAdapter,
  (workspace) => workspace.planAccents,
);

export const planAccentSelectors = planAccentsAdapter.getSelectors();
