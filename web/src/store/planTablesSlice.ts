import { createEntityAdapter } from "@reduxjs/toolkit";
import type { StoredPlanTables } from "../domain/workspace.ts";
import { hydratedReducer } from "./hydration.ts";

const planTablesAdapter = createEntityAdapter<StoredPlanTables, string>({
  selectId: (row) => row.plan,
});

export const planTablesReducer = hydratedReducer(
  planTablesAdapter,
  (workspace) => workspace.planTables,
);

export const planTablesSelectors = planTablesAdapter.getSelectors();
