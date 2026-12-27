import { createEntityAdapter } from "@reduxjs/toolkit";
import type { SchedulePlacement } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const scheduleAdapter = createEntityAdapter<SchedulePlacement, string>({
  selectId: (entry) => entry.goal,
});

export const scheduleReducer = hydratedReducer(
  scheduleAdapter,
  (workspace) => workspace.schedule,
);

export const scheduleSelectors = scheduleAdapter.getSelectors();
