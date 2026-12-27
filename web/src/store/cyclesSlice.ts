import { createEntityAdapter } from "@reduxjs/toolkit";
import type { CycleRow } from "../domain/types.ts";
import { hydratedReducer } from "./hydration.ts";

const cyclesAdapter = createEntityAdapter<CycleRow, string>({
  selectId: (cycle) => cycle.cycle,
});

export const cyclesReducer = hydratedReducer(
  cyclesAdapter,
  (workspace) => workspace.cycles,
);

export const cycleSelectors = cyclesAdapter.getSelectors();
